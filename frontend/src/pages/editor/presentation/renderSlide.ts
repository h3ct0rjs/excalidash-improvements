import { slideElements } from "./slides";

export type PresentationScene = {
  elements: readonly any[];
  appState: Record<string, any>;
  files: Record<string, any>;
};

/**
 * One slide as an SVG node: the frame, clipped to its bounds, with the SMIL
 * animations of the Animate panel in it. Fonts are not inlined unless asked:
 * the node is meant for this document, where the editor has already loaded
 * them. Another document (the presenter window, the print view) has no fonts
 * of its own and asks for them with `inlineFonts`.
 */
export const renderSlideSvg = async (
  scene: PresentationScene,
  frameId: string,
  options: { dark: boolean; animated: boolean; inlineFonts?: boolean },
): Promise<SVGSVGElement> => {
  const frame = scene.elements.find((element) => element.id === frameId);
  if (!frame) throw new Error("This slide no longer exists");
  const { exportToSvg } = await import("@excalidraw/excalidraw");
  const svg = await exportToSvg({
    elements: slideElements(scene.elements, frameId) as any,
    appState: {
      ...scene.appState,
      exportBackground: true,
      exportEmbedScene: false,
      exportWithDarkMode: options.dark,
      viewBackgroundColor: scene.appState.viewBackgroundColor || "#ffffff",
    },
    files: scene.files,
    exportPadding: 0,
    exportingFrame: frame,
    skipInliningFonts: !options.inlineFonts,
  });
  if (!options.animated) {
    svg
      .querySelectorAll("animate, animateMotion, animateTransform")
      .forEach((node: Element) => node.remove());
  }
  // Scale with the box it is put in; the viewBox keeps the proportions.
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.style.display = "block";
  return svg;
};
