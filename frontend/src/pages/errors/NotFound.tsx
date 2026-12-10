import { APP_NAME } from "../../utils/appName";
import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  errorLinkClass,
  errorPrimaryLinkClass,
  PixelErrorPage,
} from "../../components/pixel/PixelErrorPage";
import { useErrorPageText } from "./errorPageText";

// Fork: the 404 page, for any address that is not a page of the app.

export const NotFound: React.FC = () => {
  const { t } = useErrorPageText();
  const title = t("errors.notFound.title");
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} - ${APP_NAME}`;
    return () => {
      document.title = previous;
    };
  }, [title]);
  return (
    <PixelErrorPage
      scene="404"
      alt={t("errors.notFound.alt")}
      code="404 NoSuchKey"
      title={t("errors.notFound.title")}
      lead={t("errors.notFound.lead")}
      body={t("errors.notFound.body")}
    >
      <Link className={errorPrimaryLinkClass} to="/">
        {t("errors.back")}
      </Link>
      <Link className={errorLinkClass} to="/settings">
        {t("errors.settings")}
      </Link>
    </PixelErrorPage>
  );
};
