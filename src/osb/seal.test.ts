import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from './seal';

describe('seal', () => {
  const key = randomBytes(32);

  it('round-trips and binds to the row', () => {
    const sealed = seal('secret', key, 'i/b');
    expect(open(sealed, key, 'i/b')).toBe('secret');
    expect(() => open(sealed, key, 'i/other')).toThrow();
    expect(() => open(sealed, randomBytes(32), 'i/b')).toThrow();
  });

  it('refuses unknown formats', () => {
    expect(() => open('v9.a.b.c', key, 'i/b')).toThrow('Unsupported sealed value');
    expect(() => open('v1.aaaa.short.cc', key, 'i/b')).toThrow('Invalid sealed value');
  });
});
