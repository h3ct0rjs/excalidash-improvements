import React from "react";
import {
  errorLinkClass,
  errorPrimaryLinkClass,
  PixelErrorPage,
} from "../../components/pixel/PixelErrorPage";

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
}) => (
  <PixelErrorPage
    scene="error"
    alt="Pixel art, a night sky above the clouds: a bearded wizard in a pointed hat holds a staff with a glowing orb and asks “Are you lost?” in a speech bubble, next to a signpost pointing both ways."
    code={status}
    title="Something went wrong"
    lead="Are you lost? You are not. Something went wrong on our side, and it is not your fault."
    body={
      detail ??
      "The page could not be shown this time. Try again in a moment, or go back to the dashboard."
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
      Try again
    </button>
    <a className={errorLinkClass} href="/">
      Back to the dashboard
    </a>
  </PixelErrorPage>
);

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
