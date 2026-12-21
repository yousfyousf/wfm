import type { NextFunction, Request, Response } from 'express';

type RouteMetric = {
  requests: number;
  requestBytes: number;
  responseBytes: number;
  unmeasuredRequestBytes: number;
  unmeasuredResponseBytes: number;
  statuses: Record<string, number>;
};

const BODYLESS_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_ROUTE_BUCKETS = 300;

function contentLength(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function routeLabel(req: Request): string {
  const routePath = req.route?.path;
  if (typeof routePath === 'string') {
    const path = `${req.baseUrl || ''}${routePath}`;
    return `${req.method.toUpperCase()} ${path}`.slice(0, 220);
  }
  if (Array.isArray(routePath)) {
    return `${req.method.toUpperCase()} ${routePath.map(String).join('|')}`.slice(0, 220);
  }
  // Do not retain arbitrary path parameters from unmatched requests.
  return `${req.method.toUpperCase()} <unmatched-api-route>`;
}

export function createHttpTransferMetrics() {
  const routes = new Map<string, RouteMetric>();
  const startedAt = new Date().toISOString();

  const record = (req: Request, res: Response) => {
    const key = routeLabel(req);
    let metric = routes.get(key);
    if (!metric) {
      if (routes.size >= MAX_ROUTE_BUCKETS) {
        const overflowKey = '<route-metrics-overflow>';
        metric = routes.get(overflowKey);
        if (!metric) {
          metric = { requests: 0, requestBytes: 0, responseBytes: 0, unmeasuredRequestBytes: 0, unmeasuredResponseBytes: 0, statuses: {} };
          routes.set(overflowKey, metric);
        }
      } else {
        metric = { requests: 0, requestBytes: 0, responseBytes: 0, unmeasuredRequestBytes: 0, unmeasuredResponseBytes: 0, statuses: {} };
        routes.set(key, metric);
      }
    }
    metric.requests += 1;
    const requestSize = contentLength(req.headers['content-length']);
    if (requestSize === null && !BODYLESS_METHODS.has(req.method.toUpperCase())) metric.unmeasuredRequestBytes += 1;
    else metric.requestBytes += requestSize ?? 0;

    const responseSize = contentLength(res.getHeader('content-length'));
    if (responseSize === null && res.statusCode !== 204 && req.method.toUpperCase() !== 'HEAD') {
      metric.unmeasuredResponseBytes += 1;
    } else {
      metric.responseBytes += responseSize ?? 0;
    }
    const status = String(res.statusCode);
    metric.statuses[status] = (metric.statuses[status] || 0) + 1;
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (!(req.path === '/api' || req.path.startsWith('/api/'))) {
      next();
      return;
    }
    res.once('finish', () => record(req, res));
    next();
  };

  const snapshot = () => {
    const byRoute = Object.fromEntries(
      [...routes.entries()].sort((a, b) =>
        (b[1].requestBytes + b[1].responseBytes) - (a[1].requestBytes + a[1].responseBytes)
      ).map(([route, metric]) => [route, { ...metric, statuses: { ...metric.statuses } }])
    );
    const totals = Object.values(byRoute).reduce((sum, metric) => ({
      requests: sum.requests + metric.requests,
      requestBytes: sum.requestBytes + metric.requestBytes,
      responseBytes: sum.responseBytes + metric.responseBytes,
      unmeasuredRequestBytes: sum.unmeasuredRequestBytes + metric.unmeasuredRequestBytes,
      unmeasuredResponseBytes: sum.unmeasuredResponseBytes + metric.unmeasuredResponseBytes,
    }), { requests: 0, requestBytes: 0, responseBytes: 0, unmeasuredRequestBytes: 0, unmeasuredResponseBytes: 0 });
    return {
      scope: 'single server process; since process start; API payload bytes only; not fleet-wide or Neon account usage',
      startedAt,
      totals,
      byRoute,
    };
  };

  return { middleware, snapshot };
}
