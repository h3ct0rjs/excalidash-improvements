import React from "react";
import { ErrorPage } from "../pages/errors/ErrorPage";

type AuthStatusErrorPanelProps = {
  message: string;
  onRetry: () => void | Promise<void>;
  fullScreen?: boolean;
};

export const AuthStatusErrorPanel: React.FC<AuthStatusErrorPanelProps> = ({
  message,
  onRetry,
  fullScreen = false,
}) => {
  const panel = (
    <div className="max-w-lg rounded-md bg-red-50 dark:bg-red-900/20 p-4 text-sm text-red-800 dark:text-red-200">
      <div>{message}</div>
      <button
        type="button"
        onClick={() => void onRetry()}
        className="ui-button-secondary mt-3 text-xs"
      >
        Retry connection
      </button>
    </div>
  );

  if (!fullScreen) {
    return panel;
  }

  // Fork: the server could not be reached, so this is the app's "5xx" page.
  return <ErrorPage detail={message} onRetry={onRetry} />;
};
