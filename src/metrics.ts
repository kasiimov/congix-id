const SEPARATOR = '\u0000';
const startedAt = Date.now();

interface Bucket {
  count: number;
  durationMs: number;
}

const counters = new Map<string, Bucket>();

export function recordRequest(
  method: string,
  route: string,
  status: number,
  durationMs: number,
): void {
  const key = [method, route, String(status)].join(SEPARATOR);
  const bucket = counters.get(key) ?? { count: 0, durationMs: 0 };
  bucket.count += 1;
  bucket.durationMs += durationMs;
  counters.set(key, bucket);
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function labels(key: string): string {
  const [method = '', route = '', status = ''] = key.split(SEPARATOR);
  return `method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"`;
}

export function renderMetrics(): string {
  const lines = [
    '# HELP congix_up 1 while the API process is serving',
    '# TYPE congix_up gauge',
    'congix_up 1',
    '# HELP congix_uptime_seconds Process uptime in seconds',
    '# TYPE congix_uptime_seconds gauge',
    `congix_uptime_seconds ${Math.round((Date.now() - startedAt) / 1000)}`,
    '# HELP congix_http_requests_total HTTP requests by method, route and status',
    '# TYPE congix_http_requests_total counter',
  ];

  for (const [key, bucket] of counters) {
    lines.push(`congix_http_requests_total{${labels(key)}} ${bucket.count}`);
  }

  lines.push(
    '# HELP congix_http_request_duration_ms_sum Total request time per method, route and status',
    '# TYPE congix_http_request_duration_ms_sum counter',
  );
  for (const [key, bucket] of counters) {
    lines.push(`congix_http_request_duration_ms_sum{${labels(key)}} ${Math.round(bucket.durationMs)}`);
  }

  return `${lines.join('\n')}\n`;
}
