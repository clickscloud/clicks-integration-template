import { createHash } from 'node:crypto';

/**
 * Orders object entries by key, by UTF-16 code unit.
 * @param leftEntry - One object entry.
 * @param rightEntry - The entry to compare it with.
 * @returns A sort comparator result.
 */
function compareKeys(leftEntry: [string, unknown], rightEntry: [string, unknown]): number {
  const [left] = leftEntry;
  const [right] = rightEntry;
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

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
      .sort(compareKeys);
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
