import React, { useMemo } from "react";
import { useErrorPageText } from "../../pages/errors/errorPageText";
import { PixelScene } from "./PixelScene";

// Fork: shared layout of the error pages: the pixel scene in the centre and,
// under it, a real heading, a plain explanation and the ways out. The last
// control pauses the scene (its loops run for more than five seconds next to
// text).

type PixelErrorPageProps = {
  scene: "404" | "error";
  alt: string;
  /** Small monospace line above the heading, e.g. "404 NoSuchKey". */
  code?: string;
  title: string;
  lead: string;
  body: string;
  /** The ways out: links or buttons. */
  children: React.ReactNode;
};

export const errorLinkClass = "ui-button-secondary";
export const errorPrimaryLinkClass = "ui-button-primary";

export const PixelErrorPage: React.FC<PixelErrorPageProps> = ({
  scene,
  alt,
  code,
  title,
  lead,
  body,
  children,
}) => {
  const { locale, t } = useErrorPageText();
  // The wizard's speech bubble, in the page's language.
  const bubble1 = t("errors.generic.bubble1");
  const bubble2 = t("errors.generic.bubble2");
  const bubble = useMemo(() => [bubble1, bubble2] as const, [bubble1, bubble2]);
  return (
    <main
      className="px-page flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-5 text-center dark:bg-neutral-950"
      // The document itself stays in the app's language, which may differ.
      lang={locale === "en" ? undefined : locale}
    >
      <PixelScene scene={scene} alt={alt} bubble={bubble} />
      <div className="px-copy mt-5">
        {code ? (
          <p className="mb-1.5 font-mono text-sm font-semibold tracking-wide text-indigo-600 dark:text-indigo-300">
            {code}
            <span className="px-cursor" aria-hidden="true" />
          </p>
        ) : null}
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white sm:text-4xl">
          {title}
        </h1>
        <p className="mx-auto mt-2.5 max-w-xl text-lg text-slate-700 dark:text-neutral-200">
          {lead}
        </p>
        <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-500 dark:text-neutral-400">
          {body}
        </p>
        <nav aria-label={t("errors.waysOut")}>
          <ul className="mt-4 flex flex-wrap justify-center gap-2.5">
            {React.Children.toArray(children).map((child, index) => (
              <li key={index}>{child}</li>
            ))}
          </ul>
        </nav>
        <p className="px-pause-row mt-4 items-center justify-center gap-2 font-mono text-xs text-slate-500 dark:text-neutral-400">
          <input
            className="px-pause h-4 w-4 accent-indigo-600"
            type="checkbox"
            id="px-pause"
          />
          <label htmlFor="px-pause" className="cursor-pointer py-1">
            {t("errors.pauseAnimation")}
          </label>
        </p>
      </div>
    </main>
  );
};
