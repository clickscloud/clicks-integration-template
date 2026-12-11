import { createHash } from 'node:crypto';

/**
 * JSON with object keys sorted and `undefined` dropped, so equal values always serialise the same.
 * @param value - Any JSON-like value.
 * @returns The canonical JSON.
 */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * SHA-256 of the canonical JSON: equal requests get equal fingerprints.
 * @param value - The request attributes that define identity.
 * @returns Hex digest.
 */
export function fingerprint(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}
