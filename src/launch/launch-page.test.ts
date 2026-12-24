import { describe, expect, it } from 'vitest';
import { escapeHtml, renderPage, safeUrl } from './launch-page';

describe('launch page', () => {
  it('escapes every dynamic value', () => {
    const html = renderPage({ title: '<b>', message: '"x"', brandName: "<i>'", backUrl: 'https://c.example/?a=1&b=2' });
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('&quot;x&quot;');
    expect(html).toContain('href="https://c.example/?a=1&amp;b=2"');
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('links only safe URLs', () => {
    // eslint-disable-next-line no-script-url -- the URL the guard must refuse
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('http://x.example')).toBeNull();
    expect(safeUrl('http://x.example', true)).toBe('http://x.example/');
    expect(safeUrl('https://user:pw@x.example')).toBeNull();
    expect(safeUrl(42)).toBeNull();
  });
});
