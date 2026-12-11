/** What a handler answers; the server writes it. */
export interface Reply {
  status: number;
  json?: unknown;
  html?: string;
  headers?: Record<string, string>;
}

/** OSB error body: `{"error","description","instance_usable","update_repeatable"}`. */
export function osbError(
  status: number,
  error: string,
  description?: string,
  extra: { instance_usable?: boolean; update_repeatable?: boolean } = {},
): Reply {
  return {
    status,
    json: { error, ...(description ? { description } : {}), ...extra },
  };
}

export const ok = (json: unknown = {}, status = 200): Reply => ({ status, json });
