const OPEN_EVENT = "excalidash:open-command-palette";

export const openCommandPalette = (): void => {
  window.dispatchEvent(new Event(OPEN_EVENT));
};

export const onOpenCommandPalette = (listener: () => void) => {
  window.addEventListener(OPEN_EVENT, listener);
  return () => window.removeEventListener(OPEN_EVENT, listener);
};
