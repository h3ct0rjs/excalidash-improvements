import React from "react";
import {
  errorLinkClass,
  errorPrimaryLinkClass,
  PixelErrorPage,
} from "../../components/pixel/PixelErrorPage";
import { translateErrorDetail } from "../../i18n";
import { useErrorPageText } from "./errorPageText";

// Fork: the generic error page (the "5xx" one): something broke on our side.
// It uses plain links, not router ones, so it still works when the failure
// is in the router or in a provider above it.

type ErrorPageProps = {
  /** Shown above the heading when known, e.g. "Error 503". */
  status?: string;
  /** What failed, in the app's own words, when it is known. */
  detail?: string;
  onRetry?: () => void | Promise<void>;
};

export const ErrorPage: React.FC<ErrorPageProps> = ({
  status,
  detail,
  onRetry,
}) => {
  const { locale, t } = useErrorPageText();
  return (
    <PixelErrorPage
      scene="error"
      alt={t("errors.generic.alt")}
      code={status}
      title={t("errors.generic.title")}
      lead={t("errors.generic.lead")}
      body={
        detail ? translateErrorDetail(locale, detail) : t("errors.generic.body")
      }
    >
      <button
        type="button"
        className={errorPrimaryLinkClass}
        onClick={() => {
          if (onRetry) void onRetry();
          // Reloading /error itself would only show this page again.
          else if (window.location.pathname === "/error")
            window.location.assign("/");
          else window.location.reload();
        }}
      >
        {t("errors.retry")}
      </button>
      <a className={errorLinkClass} href="/">
        {t("errors.back")}
      </a>
    </PixelErrorPage>
  );
};

type BoundaryState = { failed: boolean };

/** Catches a crash while rendering any page and shows the error page. */
export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Unhandled error while rendering:", error);
  }

  render() {
    return this.state.failed ? <ErrorPage /> : this.props.children;
  }
}
