import { FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';
import {
  CURATED_COMPOSIO_TOOLS,
  resolveTrustedComposioAiToolSlugs,
  type ComposioExecuteResponse,
} from './composioClient.js';

export interface CompactFieldReportInput {
  id?: string;
  workOrder?: string;
  contractor?: string;
  reportType?: string;
  location?: string;
  operationDate?: string;
  assignmentDelayMinutes?: number;
  reportIssue?: string;
  assignmentIssue?: string;
  monthYear?: string;
}

export interface NaturalLanguageQueryInput {
  query: string;
  userId?: string;
  selectedMonth?: string;
  thresholdMinutes?: number;
  trustedEnabledToolSlugs?: string[];
  reports?: CompactFieldReportInput[];
}

export interface ExecutedToolTrace {
  toolName: string;
  ok: boolean;
  details: string;
}

export interface ReportQueryStats {
  total: number;
  delayed: number;
  onTime: number;
  avgDelayMinutes: number;
  maxDelayMinutes: number;
  contractorFilter?: string;
  monthYearFilter?: string;
  topLocations: Array<{ location: string; count: number; delayed: number }>;
  sampleWorkOrders: Array<{
    workOrder: string;
    contractor: string;
    location: string;
    operationDate: string;
    delayMinutes: number;
    assignmentIssue?: string;
  }>;
}

export interface NaturalLanguageQueryResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  error?: string;
  answer?: string;
  model?: string;
  stats?: ReportQueryStats;
  executedTools: ExecutedToolTrace[];
}

export interface ComposioExecutor {
  executeTool: (params: {
    toolSlug: string;
    userId?: string;
    argumentsPayload?: Record<string, unknown>;
  }) => Promise<ComposioExecuteResponse>;
}
interface AgentGenerateContentRequest {
  model: string;
  contents: Array<Record<string, unknown>>;
  config: {
    systemInstruction: string;
    tools: Array<{ functionDeclarations: FunctionDeclaration[] }>;
  };
}
interface AgentGenerateContentResponse {
  functionCalls?: Array<{
    id?: string;
    name?: string;
    args?: Record<string, unknown>;
  }>;
  candidates?: Array<{ content?: Record<string, unknown> }>;
  text?: string;
}
type AgentGenerateContent = (
  request: AgentGenerateContentRequest
) => Promise<AgentGenerateContentResponse>;
const DEFAULT_MODEL = 'gemini-4-hydrogen';

export function computeFilteredReportStats(
  reports: CompactFieldReportInput[],
  filters: {
    contractor?: string;
    monthYear?: string;
    location?: string;
    reportType?: string;
    onlyDelayed?: boolean;
  },
  thresholdMinutes: number = 15
): ReportQueryStats {
  const cleanContractor = String(filters.contractor || '').trim().toLowerCase();
  const cleanMonth = String(filters.monthYear || '').trim();
  const cleanLocation = String(filters.location || '').trim().toLowerCase();
  const cleanType = String(filters.reportType || '').trim().toLowerCase();

  const filtered = reports.filter((r) => {
    if (cleanContractor && !String(r.contractor || '').toLowerCase().includes(cleanContractor)) {
      return false;
    }
    if (cleanMonth && cleanMonth !== 'ALL' && String(r.monthYear || '').trim() !== cleanMonth) {
      return false;
    }
    if (cleanLocation && !String(r.location || '').toLowerCase().includes(cleanLocation)) {
      return false;
    }
    if (cleanType && !String(r.reportType || '').toLowerCase().includes(cleanType)) {
      return false;
    }
    const delay = Number(r.assignmentDelayMinutes) || 0;
    if (filters.onlyDelayed && delay <= thresholdMinutes) {
      return false;
    }
    return true;
  });

  const total = filtered.length;
  let delayed = 0;
  let sumDelay = 0;
  let maxDelayMinutes = 0;
  const locMap = new Map<string, { count: number; delayed: number }>();

  for (const r of filtered) {
    const delay = Number(r.assignmentDelayMinutes) || 0;
    sumDelay += delay;
    if (delay > maxDelayMinutes) maxDelayMinutes = delay;
    const isDelayed = delay > thresholdMinutes;
    if (isDelayed) delayed += 1;

    const loc = String(r.location || 'غير محدد').trim() || 'غير محدد';
    const cur = locMap.get(loc) || { count: 0, delayed: 0 };
    cur.count += 1;
    if (isDelayed) cur.delayed += 1;
    locMap.set(loc, cur);
  }

  const topLocations = Array.from(locMap.entries())
    .map(([location, v]) => ({ location, count: v.count, delayed: v.delayed }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const sampleWorkOrders = filtered
    .slice(-10)
    .reverse()
    .map((r) => ({
      workOrder: String(r.workOrder || r.id || '—'),
      contractor: String(r.contractor || '—'),
      location: String(r.location || '—'),
      operationDate: String(r.operationDate || '—'),
      delayMinutes: Number(r.assignmentDelayMinutes) || 0,
      assignmentIssue: r.assignmentIssue ? String(r.assignmentIssue) : undefined,
    }));

  return {
    total,
    delayed,
    onTime: total - delayed,
    avgDelayMinutes: total > 0 ? Math.round((sumDelay / total) * 10) / 10 : 0,
    maxDelayMinutes,
    contractorFilter: filters.contractor || undefined,
    monthYearFilter: filters.monthYear || undefined,
    topLocations,
    sampleWorkOrders,
  };
}

export function createComposioAiAgent(deps: {
  composioClient: ComposioExecutor;
  getGeminiKey?: () => string;
  generateContent?: AgentGenerateContent;
}) {
  const getGeminiKey =
    deps.getGeminiKey ?? (() => (process.env.GEMINI_API_KEY || '').trim());

  const queryReportsDeclaration: FunctionDeclaration = {
    name: 'query_and_summarize_field_reports',
    description:
      'Filter and aggregate field operations reports by contractor, monthYear (MM-YYYY), location, reportType, or delayed status (> thresholdMinutes). Always use this when the user asks to summarize, count, or analyze field reports.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        contractor: {
          type: Type.STRING,
          description: 'Optional contractor name in Arabic, e.g. الخريف',
        },
        monthYear: {
          type: Type.STRING,
          description: 'Optional month-year string in MM-YYYY format, or ALL for all months',
        },
        location: {
          type: Type.STRING,
          description: 'Optional location/city filter in Arabic, e.g. حائل',
        },
        reportType: {
          type: Type.STRING,
          description: 'Optional report type filter, e.g. تسرب عداد',
        },
        onlyDelayed: {
          type: Type.BOOLEAN,
          description: 'If true, include only reports exceeding the delay threshold',
        },
      },
    },
  };

  const executeComposioDeclaration: FunctionDeclaration = {
    name: 'execute_composio_automation_tool',
    description:
      'Execute an available non-Google Composio integration tool (such as SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL, NOTION_CREATE_NOTION_PAGE, or GITHUB_GET_THE_AUTHENTICATED_USER) when the user explicitly requests an external action.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        toolSlug: {
          type: Type.STRING,
          description: 'Exact uppercase Composio tool slug from the enabled non-Google integrations',
        },
        argumentsJson: {
          type: Type.STRING,
          description: 'Valid JSON string of tool arguments matching the Composio tool parameters',
        },
      },
      required: ['toolSlug', 'argumentsJson'],
    },
  };

  const runNaturalLanguageQuery = async (
    input: NaturalLanguageQueryInput
  ): Promise<NaturalLanguageQueryResult> => {
    const query = String(input.query || '').trim();
    if (!query) {
      return {
        ok: false,
        statusCode: 400,
        error: 'يرجى كتابة الطلب أو الاستعلام أولاً.',
        executedTools: [],
      };
    }

    const apiKey = getGeminiKey();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'MISSING_GEMINI_API_KEY',
        error:
          'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في لوحة Settings > Secrets لتشغيل المساعد الذكي.',
        executedTools: [],
      };
    }

    const reports = Array.isArray(input.reports) ? input.reports.slice(0, 500) : [];
    const thresholdMinutes = Math.max(1, Number(input.thresholdMinutes) || 15);
    const defaultMonth = String(input.selectedMonth || '').trim();
    const enabledTools = resolveTrustedComposioAiToolSlugs(
      input.trustedEnabledToolSlugs,
      input.trustedEnabledToolSlugs
    );
    const enabledToolSet = new Set(
      enabledTools
        .map((slug) => String(slug || '').trim().toUpperCase())
        .filter(Boolean)
    );
    const ai = deps.generateContent
      ? undefined
      : new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });
    const generateContent: AgentGenerateContent =
      deps.generateContent ??
      (async (request) => {
        const response = await ai!.models.generateContent({
          ...request,
          contents: request.contents as never,
        });
        return response as unknown as AgentGenerateContentResponse;
      });

    const systemInstruction = `أنت مساعد ذكي لنظام المتابعة الميدانية المتصل بمنصة Composio.
- الشهر المحدد حالياً في الواجهة: "${defaultMonth || 'غير محدد'}".
- عتبة تأخير الإسناد المعتمدة: ${thresholdMinutes} دقيقة (ما يزيد عن ${thresholdMinutes} دقيقة يعتبر متأخراً ويتطلب إفادة).
- الأدوات المفعّلة لدى المستخدم في Composio حالياً: ${enabledTools.length > 0 ? enabledTools.join(', ') : 'لا توجد أدوات مفعّلة بعد'}.
- عند طلب تلخيص أو تحليل بلاغات (مثل "تلخيص بلاغات مقاول الخريف لهذا الشهر")، استخدم الدالة query_and_summarize_field_reports أولاً للحصول على الأرقام الدقيقة ثم قدّم ملخصاً واضحاً ومنظماً باللغة العربية.
- إذا طلب المستخدم صراحة تنفيذ إجراء خارجي (إرسال بريد، إنشاء موعد تقويم، رفع ملف Drive، إرسال رسالة Slack)، استخدم execute_composio_automation_tool بالأداة المناسبة.`;

    const contents: Array<Record<string, unknown>> = [
      { role: 'user', parts: [{ text: query }] },
    ];

    const executedTools: ExecutedToolTrace[] = [];
    let lastStats: ReportQueryStats | undefined;

    try {
      for (let round = 0; round < 4; round += 1) {
        const response = await generateContent({
          model: DEFAULT_MODEL,
          contents,
          config: {
            systemInstruction,
            tools: [
              {
                functionDeclarations: [
                  queryReportsDeclaration,
                  executeComposioDeclaration,
                ],
              },
            ],
          },
        });

        const functionCalls = response.functionCalls;
        const previousContent = response.candidates?.[0]?.content;

        if (!functionCalls || functionCalls.length === 0) {
          return {
            ok: true,
            statusCode: 200,
            answer: (response.text || '').trim() || 'تم تنفيذ الطلب بنجاح.',
            model: DEFAULT_MODEL,
            stats: lastStats,
            executedTools,
          };
        }

        if (previousContent) {
          contents.push(previousContent as Record<string, unknown>);
        }

        const responseParts: Array<Record<string, unknown>> = [];

        for (const call of functionCalls) {
          const callName = call.name || '';
          const args = (call.args || {}) as Record<string, unknown>;

          if (callName === 'query_and_summarize_field_reports') {
            const monthArg =
              typeof args.monthYear === 'string' && args.monthYear.trim()
                ? args.monthYear.trim()
                : query.includes('الشهر') || query.includes('هذا الشهر')
                ? defaultMonth
                : undefined;

            const stats = computeFilteredReportStats(
              reports,
              {
                contractor: typeof args.contractor === 'string' ? args.contractor : undefined,
                monthYear: monthArg,
                location: typeof args.location === 'string' ? args.location : undefined,
                reportType: typeof args.reportType === 'string' ? args.reportType : undefined,
                onlyDelayed: Boolean(args.onlyDelayed),
              },
              thresholdMinutes
            );
            lastStats = stats;
            executedTools.push({
              toolName: 'query_and_summarize_field_reports',
              ok: true,
              details: `تم تحليل ${stats.total} بلاغ (${stats.delayed} متأخر عن ${thresholdMinutes} د)`,
            });
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: { stats },
              },
            });
          } else if (callName === 'execute_composio_automation_tool') {
            const toolSlug = String(args.toolSlug || '').trim().toUpperCase();
            if (!enabledToolSet.has(toolSlug)) {
              const rejection = {
                ok: false,
                errorCode: 'TOOL_NOT_ENABLED',
                error: `تم رفض تنفيذ الأداة ${toolSlug || '(فارغ)'} لأنها غير مفعّلة لهذا المستخدم.`,
              };
              executedTools.push({
                toolName: toolSlug || 'execute_composio_automation_tool',
                ok: false,
                details: rejection.error,
              });
              responseParts.push({
                functionResponse: {
                  id: call.id,
                  name: callName,
                  response: rejection,
                },
              });
              continue;
            }
            let parsedPayload: Record<string, unknown> = {};
            try {
              const rawJson = String(args.argumentsJson || '{}');
              const parsed = JSON.parse(rawJson);
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                parsedPayload = parsed as Record<string, unknown>;
              }
            } catch {
              parsedPayload = {};
            }

            const execOutcome = await deps.composioClient.executeTool({
              toolSlug,
              userId: input.userId,
              argumentsPayload: parsedPayload,
            });
            executedTools.push({
              toolName: toolSlug,
              ok: execOutcome.ok,
              details: execOutcome.ok
                ? `تم تنفيذ الأداة ${toolSlug} عبر Composio بنجاح`
                : execOutcome.error || `تعذر تنفيذ ${toolSlug}`,
            });
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: execOutcome,
              },
            });
          } else {
            responseParts.push({
              functionResponse: {
                id: call.id,
                name: callName,
                response: { error: `Unknown tool ${callName}` },
              },
            });
          }
        }

        contents.push({ role: 'user', parts: responseParts });
      }

      return {
        ok: true,
        statusCode: 200,
        answer: 'تم تحليل البيانات وتنفيذ الأدوات المطلوبة.',
        model: DEFAULT_MODEL,
        stats: lastStats,
        executedTools,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini request failed';
      const isAuthErr =
        msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403');
      return {
        ok: false,
        statusCode: isAuthErr ? 403 : 502,
        error: isAuthErr
          ? 'مفتاح GEMINI_API_KEY غير صالح أو يفتقد الصلاحيات — تحقق منه في Settings > Secrets.'
          : `تعذر معالجة الطلب الذكي: ${msg}`,
        stats: lastStats,
        executedTools,
      };
    }
  };

  return {
    runNaturalLanguageQuery,
  };
}
