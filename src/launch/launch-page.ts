const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes text for HTML.
 * @param value - Any text.
 * @returns The escaped text.
 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

/**
 * Accepts only an absolute https URL without credentials (http too when `allowHttp`).
 * @param value - A candidate URL.
 * @param allowHttp - Whether http is allowed (local runs).
 * @returns The normalised URL, or `null`.
 */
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

/** The text of a launch page. */
export interface PageInput {
  /** Heading. */
  title: string;
  /** One paragraph. */
  message: string;
  /** "Back to Clicks" target; omitted when not a safe URL. */
  backUrl?: string | null;
  /** Brand of the "Back to" link. Default `Clicks`. */
  brandName?: string | null;
  /** Shown in the title. Default `Example App`. */
  appName?: string;
}

/**
 * A minimal, accessible page. Every dynamic value is escaped.
 * @param input - Title, message and back link.
 * @param allowHttp - Whether an http back link is allowed.
 * @returns The HTML.
 */
export function renderPage(input: PageInput, allowHttp = false): string {
  const back = safeUrl(input.backUrl, allowHttp);
  const brandName = input.brandName?.trim();
  const brand = escapeHtml(brandName === undefined || brandName === '' ? 'Clicks' : brandName);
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
