import { describe, expect, it } from 'vitest';
import { fingerprint, stableStringify } from './fingerprint';

describe('fingerprint', () => {
  it('ignores key order and undefined', () => {
    expect(stableStringify({ beta: 1, alpha: [1, { delta: undefined, gamma: null }] })).toBe(
      '{"alpha":[1,{"gamma":null}],"beta":1}',
    );
    expect(fingerprint({ left: 1, right: 2 })).toBe(fingerprint({ right: 2, left: 1 }));
    expect(fingerprint({ left: 1 })).not.toBe(fingerprint({ left: 2 }));
  });
});
