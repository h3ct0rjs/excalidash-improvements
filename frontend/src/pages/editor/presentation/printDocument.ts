// Fork: the document that is printed to turn a deck into a PDF. One page per
// slide, every slide a static SVG. Nothing here touches the DOM, so it can be
// tested as text.

export const PRINT_PAGE_WIDTH = 1280;
export const PRINT_PAGE_HEIGHT = 720;

export type PrintPage = {
  /** The slide, serialized by the browser from the node `exportToSvg` made. */
  svg: string;
  title: string;
};

export const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * The colour around a letterboxed slide. Only a hex colour or a colour name
 * goes into the style sheet; anything else is white, and so is "transparent".
 */
export const printBackground = (color: unknown) => {
  if (typeof color !== "string") return "#ffffff";
  const value = color.trim();
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) return value;
  if (/^[a-z]{3,30}$/i.test(value) && value.toLowerCase() !== "transparent")
    return value.toLowerCase();
  return "#ffffff";
};

// No script can run in the print view and nothing is fetched for it: slides
// carry their images and fonts as data URLs.
const CONTENT_SECURITY_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

/**
 * The whole print view as HTML. `title` and the slide titles are escaped and
 * the background is checked; the SVG of each page is put in as it is, so it
 * must come from a serialized node, never from text a user wrote.
 */
export const buildPrintDocument = (options: {
  title: string;
  background: unknown;
  pages: readonly PrintPage[];
}) => {
  const background = printBackground(options.background);
  const width = PRINT_PAGE_WIDTH;
  const height = PRINT_PAGE_HEIGHT;
  const pages = options.pages
    .map(
      (page, index) =>
        `<section class="slide-page" data-slide="${index + 1}" aria-label="${escapeHtml(page.title)}">${page.svg}</section>`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<title>${escapeHtml(options.title)}</title>
<style>
@page { size: ${width}px ${height}px; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: ${background}; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.slide-page {
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  background: ${background};
  page-break-after: always;
  break-after: page;
  page-break-inside: avoid;
  break-inside: avoid;
}
.slide-page:last-child { page-break-after: auto; break-after: auto; }
.slide-page > svg { display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
${pages}
</body>
</html>`;
};
