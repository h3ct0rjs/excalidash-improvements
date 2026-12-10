import { useContext, useMemo } from "react";
import { LocaleContext } from "../../context/localeContext";
import {
  resolveErrorPageLocale,
  translateErrorPage,
  type ErrorPageKey,
  type ErrorPageLocale,
} from "../../i18n";

// Fork: the language of the error pages. Inside the app it is the language
// setting (which itself starts as the browser's language, also for visitors
// who are not signed in). The error boundary sits above every provider, so
// there the setting is read from the browser's copy, then from the browser.

const PREFERENCES_KEY = "excalidash-preferences";

/** The language to use when no LocaleProvider is above the page. */
export const fallbackLanguage = (): string => {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    const stored = raw
      ? (JSON.parse(raw) as { language?: unknown }).language
      : null;
    if (typeof stored === "string" && stored) return stored;
  } catch {
    // No storage, or not JSON: use the browser's language.
  }
  return typeof navigator === "undefined" ? "en" : navigator.language;
};

export type ErrorPageText = {
  locale: ErrorPageLocale;
  t: (key: ErrorPageKey) => string;
};

export const useErrorPageText = (): ErrorPageText => {
  const language = useContext(LocaleContext)?.language;
  const locale = resolveErrorPageLocale(language ?? fallbackLanguage());
  return useMemo(
    () => ({ locale, t: (key) => translateErrorPage(locale, key) }),
    [locale],
  );
};
