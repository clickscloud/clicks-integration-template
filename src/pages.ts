const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** Only an absolute https URL is ever linked (http too when `allowHttp`). */
export function safeUrl(value: unknown, allowHttp = false): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const okProtocol = url.protocol === 'https:' || (allowHttp && url.protocol === 'http:');
    return okProtocol && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export interface PageInput {
  title: string;
  message: string;
  /** "Back to Clicks" target; omitted when not a safe URL. */
  backUrl?: string | null;
  brandName?: string | null;
  appName?: string;
}

/** A minimal, accessible page. Every dynamic value is escaped. */
export function renderPage(input: PageInput, allowHttp = false): string {
  const back = safeUrl(input.backUrl, allowHttp);
  const brand = escapeHtml(input.brandName?.trim() || 'Clicks');
  const link = back ? `<p><a href="${escapeHtml(back)}">Back to ${brand}</a></p>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(input.title)} · ${escapeHtml(input.appName ?? 'Example App')}</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;padding:2rem 1rem;color:#1f2937;background:#f9fafb;line-height:1.5}
main{max-width:32rem;margin:10vh auto;background:#fff;border:1px solid #e5e7eb;border-radius:.5rem;padding:1.5rem}
h1{font-size:1.25rem;margin:0 0 .75rem}
a{color:#3730a3;font-weight:600}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(input.title)}</h1>
<p>${escapeHtml(input.message)}</p>
${link}
</main>
</body>
</html>
`;
}
