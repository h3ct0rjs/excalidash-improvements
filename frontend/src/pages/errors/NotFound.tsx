import { APP_NAME } from "../../utils/appName";
import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  errorLinkClass,
  errorPrimaryLinkClass,
  PixelErrorPage,
} from "../../components/pixel/PixelErrorPage";

// Fork: the 404 page, for any address that is not a page of the app.

export const NotFound: React.FC = () => {
  useEffect(() => {
    const previous = document.title;
    document.title = `Page not found - ${APP_NAME}`;
    return () => {
      document.title = previous;
    };
  }, []);
  return (
    <PixelErrorPage
      scene="404"
      alt="Pixel art, a night sky with a large 404: a small robot looks into an empty bucket while a cloud rains 4s and 0s that land beside it, next to a server rack with blinking lights."
      code="404 NoSuchKey"
      title="Page not found"
      lead="The drawing you asked for is not in this bucket."
      body="That address does not match a page of this app. The link may be mistyped, or the drawing may have been deleted."
    >
      <Link className={errorPrimaryLinkClass} to="/">
        Back to the dashboard
      </Link>
      <Link className={errorLinkClass} to="/settings">
        Settings
      </Link>
    </PixelErrorPage>
  );
};
