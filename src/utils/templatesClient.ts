import {
  deleteJsonFromBackendEndpoints,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
} from './telemetrySync';
import { loadOperatorProfile } from './operatorProfile';
import type { CustomColumn } from './reportLogic';
import type { ExcelTableStyleConfig } from './excelStyleConfig';
import type { AnalyticsPanelConfigItem } from './analyticsConfig';

export type SharedTemplateCategory =
  | 'complaints'
  | 'pumping'
  | 'levels'
  | 'excel_style'
  | 'custom';

export interface CodeTemplateDefinition {
  name: string;
  description?: string;
  columns: Array<{
    id: string;
    name: string;
    type: 'text' | 'number' | 'date' | 'time' | 'image';
    required?: boolean;
  }>;
  rows: string[];
  indicators: Array<{
    column: string;
    kind: 'sum' | 'average' | 'max' | 'min' | 'count' | 'completion';
    label?: string;
  }>;
  /** Full-page declarative layout: indicators, charts, tables and text together. */
  page?: {
    title?: string;
    subtitle?: string;
    theme?: 'navy' | 'emerald' | 'violet' | 'slate';
    density?: 'comfortable' | 'compact';
    sections: Array<{
      id: string;
      type: 'indicators' | 'chart' | 'table' | 'text';
      title?: string;
      span?: 1 | 2;
      text?: string;
      chart?: { kind: 'bar' | 'line' | 'pie'; column: string; label?: string };
    }>;
  };
}

export interface PublicSharedTemplate {
  id: string;
  kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
  codeDefinition?: CodeTemplateDefinition;
  name: string;
  description: string;
  category: SharedTemplateCategory;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: Array<{
    id: string;
    name: string;
    type: 'text' | 'number' | 'date' | 'time' | 'image';
  }>;
  hiddenColumns?: string[];
  excelStyle?: Partial<ExcelTableStyleConfig>;
  analyticsLayout?: {
    panels?: AnalyticsPanelConfigItem[];
  };
  sampleRows?: Array<Record<string, unknown>>;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  trialsCount: number;
}

export interface OwnerManagedTemplate extends PublicSharedTemplate {
  createdByPhone: string;
  createdByDeviceId: string;
  triedBy: Array<{
    deviceId: string;
    operatorName: string;
    operatorPhone: string;
    triedAt: string;
  }>;
}

function buildCallerHeaders(): Record<string, string> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  return {
    'X-Device-Id': deviceId,
    ...(profile.phone ? { 'X-Operator-Phone': profile.phone } : {}),
  };
}

export async function fetchPublicTemplates(): Promise<{
  ok: boolean;
  templates: PublicSharedTemplate[];
  /** Owner permanently deleted these ids — hide them everywhere in the gallery. */
  deletedTemplateIds: string[];
  error?: string;
}> {
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    templates?: PublicSharedTemplate[];
    deletedTemplateIds?: string[];
  }>('/api/templates', { headers: buildCallerHeaders() });
  const deletedTemplateIds = Array.isArray(outcome.data?.deletedTemplateIds)
    ? outcome.data.deletedTemplateIds.filter((id) => typeof id === 'string')
    : [];
  const deleted = new Set(deletedTemplateIds);
  return {
    ok: outcome.ok,
    templates: (outcome.data?.templates || []).filter((t) => !deleted.has(t.id)),
    deletedTemplateIds,
    error: outcome.error,
  };
}

/**
 * Publishes strictly UI/program/Excel/analytics schema as a shared system template.
 * Never attaches operational reports, bios, avatars, posts, or chat messages.
 */
export async function publishUiTemplate(params: {
  name: string;
  description?: string;
  category: SharedTemplateCategory;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: CustomColumn[];
  hiddenColumns?: string[];
  excelStyle?: ExcelTableStyleConfig;
  analyticsLayout?: { panels: AnalyticsPanelConfigItem[] };
}): Promise<{ ok: boolean; template?: PublicSharedTemplate; error?: string }> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();

  const cleanSchemaCols = (params.customColumns || []).map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type || 'text',
  }));

  const payload = {
    name: params.name,
    description: params.description || '',
    category: params.category,
    programName: params.programName,
    columnTitles: { ...(params.columnTitles || {}) },
    customColumns: cleanSchemaCols,
    ...(Array.isArray(params.hiddenColumns) && params.hiddenColumns.length > 0
      ? { hiddenColumns: params.hiddenColumns }
      : {}),
    ...(params.excelStyle ? { excelStyle: { ...params.excelStyle } } : {}),
    ...(params.analyticsLayout ? { analyticsLayout: params.analyticsLayout } : {}),
    createdByName: profile.name || 'مستخدم_عام',
    createdByPhone: profile.phone || '',
    createdByDeviceId: deviceId,
  };

  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    template?: PublicSharedTemplate;
  }>('/api/templates', payload, { headers: buildCallerHeaders() });

  return {
    ok: outcome.ok,
    template: outcome.data?.template,
    error: outcome.error,
  };
}

export async function recordTemplateTrial(
  templateId: string
): Promise<{ ok: boolean; template?: PublicSharedTemplate; error?: string }> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    template?: PublicSharedTemplate;
  }>(
    `/api/templates/${encodeURIComponent(templateId)}/try`,
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
    },
    { headers: buildCallerHeaders() }
  );
  return {
    ok: outcome.ok,
    template: outcome.data?.template,
    error: outcome.error,
  };
}

export async function fetchOwnerDashboardTemplates(
  ownerHeaders: Record<string, string>
): Promise<{
  ok: boolean;
  statusCode?: number;
  templates: OwnerManagedTemplate[];
  deletedTemplateIds: string[];
  error?: string;
}> {
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    templates?: OwnerManagedTemplate[];
    deletedTemplateIds?: string[];
  }>('/api/dashboard/templates', { headers: ownerHeaders });
  const deletedTemplateIds = Array.isArray(outcome.data?.deletedTemplateIds)
    ? outcome.data.deletedTemplateIds.filter((id) => typeof id === 'string')
    : [];
  const deleted = new Set(deletedTemplateIds);
  return {
    ok: outcome.ok,
    statusCode: outcome.statusCode,
    templates: (outcome.data?.templates || []).filter((t) => !deleted.has(t.id)),
    deletedTemplateIds,
    error: outcome.error,
  };
}

export async function updateOwnerDashboardTemplate(
  templateId: string,
  patch: Partial<{
    name: string;
    description: string;
    category: SharedTemplateCategory;
    programName: string;
    columnTitles: Record<string, string>;
    isActive: boolean;
  }>,
  ownerHeaders: Record<string, string>
): Promise<{ ok: boolean; template?: OwnerManagedTemplate; error?: string }> {
  const outcome = await patchJsonToBackendEndpoints<{
    ok: boolean;
    template?: OwnerManagedTemplate;
  }>(`/api/dashboard/templates/${encodeURIComponent(templateId)}`, patch, {
    headers: ownerHeaders,
  });
  return {
    ok: outcome.ok,
    template: outcome.data?.template,
    error: outcome.error,
  };
}

export async function deleteOwnerDashboardTemplate(
  templateId: string,
  ownerHeaders: Record<string, string>
): Promise<{ ok: boolean; error?: string }> {
  const outcome = await deleteJsonFromBackendEndpoints(
    `/api/dashboard/templates/${encodeURIComponent(templateId)}`,
    { headers: ownerHeaders }
  );
  return {
    ok: outcome.ok,
    error: outcome.error,
  };
}

// Explicit owner add from the dashboard. The new template is always created
// inactive: it never force-activates in anyone's app. Each user must choose
// it themselves in the gallery («كل قالب على روحه»).
export async function createOwnerDashboardTemplate(
  params: {
    name: string;
    description?: string;
    category: SharedTemplateCategory;
    programName: string;
    columnTitles?: Record<string, string>;
    customColumns?: Array<{ id: string; name: string; type?: string }>;
    kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
    codeDefinition?: CodeTemplateDefinition;
    /** Owner-created code templates may be published to the program gallery immediately. */
    isActive?: boolean;
  },
  ownerHeaders: Record<string, string>
): Promise<{ ok: boolean; template?: OwnerManagedTemplate; error?: string }> {
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    template?: OwnerManagedTemplate;
  }>('/api/dashboard/templates', { ...params, isActive: params.isActive === true }, { headers: ownerHeaders });
  return {
    ok: outcome.ok,
    template: outcome.data?.template,
    error: outcome.error,
  };
}
