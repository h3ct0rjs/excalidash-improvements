// Fork: the window of the presenter view. Opened from the key press or the
// click itself, so the browser sees the user asking for it.

export const PRESENTER_WINDOW_NAME = "excalidash-presenter";

/** Opens the presenter window; null when the browser blocks pop-ups. */
export const openPresenterWindow = (): Window | null => {
  try {
    return window.open("", PRESENTER_WINDOW_NAME, "popup,width=900,height=600");
  } catch {
    return null;
  }
};
