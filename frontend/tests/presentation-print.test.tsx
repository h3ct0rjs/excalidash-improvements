import { describe, expect, it } from "vitest";
import {
  buildPrintDocument,
  escapeHtml,
  printBackground,
  PRINT_PAGE_HEIGHT,
  PRINT_PAGE_WIDTH,
} from "../src/pages/editor/presentation/printDocument";

// Fork: the print view of a deck ("Print / save as PDF").

const svg = (label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid meet"><text>${label}</text></svg>`;

const count = (text: string, part: string) => text.split(part).length - 1;

describe("print document", () => {
  it("has one page per slide, in order, with the slide in it", () => {
    const html = buildPrintDocument({
      title: "Deck",
      background: "#ffffff",
      pages: [
        { svg: svg("one"), title: "Intro" },
        { svg: svg("two"), title: "Middle" },
        { svg: svg("three"), title: "Slide 3" },
      ],
    });
    expect(count(html, '<section class="slide-page"')).toBe(3);
    expect(html.indexOf(svg("one"))).toBeGreaterThan(0);
    expect(html.indexOf(svg("one"))).toBeLessThan(html.indexOf(svg("two")));
    expect(html.indexOf(svg("two"))).toBeLessThan(html.indexOf(svg("three")));
    expect(html).toContain('data-slide="2" aria-label="Middle"');
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
  });

  it("makes every page a 16:9 landscape sheet without margins", () => {
    expect([PRINT_PAGE_WIDTH, PRINT_PAGE_HEIGHT]).toEqual([1280, 720]);
    const html = buildPrintDocument({
      title: "Deck",
      background: "#fff",
      pages: [{ svg: svg("one"), title: "Intro" }],
    });
    expect(html).toContain("@page { size: 1280px 720px; margin: 0; }");
    expect(html).toMatch(
      /\.slide-page \{[^}]*width: 1280px;[^}]*height: 720px;/,
    );
    expect(html).toMatch(/\.slide-page \{[^}]*page-break-after: always;/);
    // No empty sheet after the last slide.
    expect(html).toMatch(/\.slide-page:last-child \{ page-break-after: auto;/);
  });

  it("uses the scene's background around the slides", () => {
    const html = buildPrintDocument({
      title: "Deck",
      background: "#fdf6e3",
      pages: [{ svg: svg("one"), title: "Intro" }],
    });
    expect(html).toContain("background: #fdf6e3;");
  });

  it("is still a document when the deck is empty", () => {
    const html = buildPrintDocument({ title: "", background: null, pages: [] });
    expect(count(html, 'slide-page"')).toBe(0);
    expect(html).toContain("<title></title>");
  });

  it("escapes the title and the slide titles", () => {
    const evil = `</title><script>alert(1)</script><img src=x onerror="x">`;
    const html = buildPrintDocument({
      title: evil,
      background: "#fff",
      pages: [{ svg: svg("one"), title: `"><script>alert('2')</script>` }],
    });
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(count(html, "</title>")).toBe(1);
    expect(html).toContain(
      "<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(html).toContain(
      'aria-label="&quot;&gt;&lt;script&gt;alert(&#39;2&#39;)&lt;/script&gt;"',
    );
    // One section, and the injected text opened no element of its own.
    expect(count(html, "<section")).toBe(1);
  });

  it("escapes text that looks like speaker notes with markup", () => {
    const notes = `Line one\n<b onmouseover="x()">bold</b> & "quotes"`;
    expect(escapeHtml(notes)).toBe(
      "Line one\n&lt;b onmouseover=&quot;x()&quot;&gt;bold&lt;/b&gt; &amp; &quot;quotes&quot;",
    );
    const html = buildPrintDocument({
      title: notes,
      background: "#fff",
      pages: [{ svg: svg("one"), title: notes }],
    });
    expect(html).not.toContain("<b ");
    expect(html).not.toContain('onmouseover="');
  });

  it("lets no background value write into the style sheet", () => {
    expect(printBackground("#FFF")).toBe("#FFF");
    expect(printBackground(" #a1b2c3 ")).toBe("#a1b2c3");
    expect(printBackground("#a1b2c3d4")).toBe("#a1b2c3d4");
    expect(printBackground("AliceBlue")).toBe("aliceblue");
    for (const value of [
      "transparent",
      "",
      "#12",
      "#12345",
      "#ggg",
      "red; } </style><script>alert(1)</script>",
      "url(https://example.test/x.png)",
      "rgb(0, 0, 0)",
      "expression(alert(1))",
      null,
      undefined,
      42,
      { color: "red" },
    ])
      expect(printBackground(value)).toBe("#ffffff");
    const html = buildPrintDocument({
      title: "Deck",
      background: "red; } </style><script>alert(1)</script>",
      pages: [{ svg: svg("one"), title: "Intro" }],
    });
    expect(html).not.toContain("<script");
    expect(count(html, "</style>")).toBe(1);
    expect(html).toContain("background: #ffffff;");
  });

  it("forbids scripts and outside requests in the print view", () => {
    const html = buildPrintDocument({
      title: "Deck",
      background: "#fff",
      pages: [{ svg: svg("one"), title: "Intro" }],
    });
    const policy =
      /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1];
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain("script-src");
    expect(policy).toContain("img-src data: blob:");
    expect(policy).toContain("font-src data:");
    // The policy comes before anything a slide could bring.
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(
      html.indexOf("<section"),
    );
  });
});
