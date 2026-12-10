import { buildPrintDocument } from "./printDocument";
import { renderSlideSvg } from "./renderSlide";
import type { PresentationScene } from "./renderSlide";
import type { Slide } from "./slides";

// Fork: "Print / save as PDF" for a deck. The slides are drawn into a hidden
// frame of this page, one per printed page, and the browser's print dialog
// (which can save a PDF) is opened on that frame. No PDF library.

const FRAME_ID = "excalidash-print-frame";
// The frame goes away when printing is over. Not every browser says so, and
// the dialog can stay open for long, hence a late fallback.
const REMOVE_AFTER_MS = 10 * 60 * 1000;
const FONTS_WAIT_MS = 3000;

/**
 * A slide as markup for the print view: no animation (elements are shown in
 * their final state), fonts and images inside the SVG, and nothing that could
 * run or load something.
 */
const printableSvg = async (scene: PresentationScene, frameId: string) => {
  const svg = await renderSlideSvg(scene, frameId, {
    dark: false,
    animated: false,
    inlineFonts: true,
  });
  svg
    .querySelectorAll("script, foreignObject, iframe, set")
    .forEach((node) => node.remove());
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return svg.outerHTML;
};

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/**
 * Asks the browser to print a frame. The page's own `print` is called on the
 * frame's window, so there is one place (`window.print`) to watch or replace,
 * which the end-to-end tests do. `data-print-requested` on the frame says the
 * request was made.
 */
const requestPrint = (frame: HTMLIFrameElement, target: Window) => {
  frame.setAttribute("data-print-requested", "true");
  target.focus();
  try {
    window.print.call(target);
  } catch {
    target.print();
  }
};

/**
 * Opens the print dialog with one page per slide. Resolves once the dialog
 * was asked for; rejects when a slide could not be drawn.
 */
export const printDeck = async (
  scene: PresentationScene,
  slides: readonly Slide[],
  title: string,
) => {
  if (slides.length === 0) return;
  const pages = [];
  for (const slide of slides) {
    pages.push({
      svg: await printableSvg(scene, slide.id),
      title: slide.title,
    });
  }
  const html = buildPrintDocument({
    title,
    background: scene.appState.viewBackgroundColor,
    pages,
  });

  document.getElementById(FRAME_ID)?.remove();
  const frame = document.createElement("iframe");
  frame.id = FRAME_ID;
  frame.title = "Print view of the slides";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // Out of sight, but laid out: a frame with `display: none` prints blank.
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  document.body.appendChild(frame);
  const target = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!target || !doc) {
    frame.remove();
    throw new Error("Could not open the print view");
  }
  // Written, not set as `srcdoc`: the frame's first document is there at
  // once and the page's content security policy has nothing to say about it.
  doc.open();
  doc.write(html);
  doc.close();

  let timer: ReturnType<typeof setTimeout> | null = null;
  const remove = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    frame.remove();
  };
  timer = setTimeout(remove, REMOVE_AFTER_MS);
  target.addEventListener("afterprint", remove, { once: true });

  // Fonts inside the slides are data URLs, decoded when first used.
  await Promise.race([
    doc.fonts?.ready.catch(() => undefined) ?? Promise.resolve(),
    wait(FONTS_WAIT_MS),
  ]);
  if (!frame.isConnected) return;
  requestPrint(frame, target);
};
