import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthStatusErrorPanel } from "../src/components/AuthStatusErrorPanel";
import { BUBBLE_MAX_CHARS } from "../src/components/pixel/scene-error";
import { LocaleContext } from "../src/context/localeContext";
import {
  resolveErrorPageLocale,
  translateErrorDetail,
  translateErrorPage,
} from "../src/i18n";
import { AppErrorBoundary, ErrorPage } from "../src/pages/errors/ErrorPage";
import { NotFound } from "../src/pages/errors/NotFound";

// Fork: the error pages follow the language setting (English or Spanish).

vi.mock("react-router-dom", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

const withLanguage = (language: string, page: React.ReactNode) => (
  <LocaleContext.Provider
    value={{ locale: "en", language, setLanguage: () => {}, t: (key) => key }}
  >
    {page}
  </LocaleContext.Provider>
);

let renderer: ReactTestRenderer | null = null;
const render = (node: React.ReactElement): ReactTestRenderer => {
  act(() => {
    renderer = create(node);
  });
  return renderer!;
};

/** Every piece of text on the page, in order. */
const texts = (root: ReactTestRenderer): string[] =>
  root.root
    .findAll((node) => typeof node.type === "string")
    .flatMap((node) =>
      node.children.filter((child) => typeof child === "string"),
    ) as string[];

const stubBrowser = (language: string, stored?: string) => {
  vi.stubGlobal("document", { title: "ExcaliMagic" });
  vi.stubGlobal("navigator", { language });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      key === "excalidash-preferences" ? (stored ?? null) : null,
  });
};

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  stubBrowser("en-US");
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
  vi.unstubAllGlobals();
});

describe("error page language", () => {
  it("is Spanish for every Spanish language tag and English otherwise", () => {
    for (const tag of ["es", "es-CO", "es-ES", "ES-mx", "es_419"])
      expect(resolveErrorPageLocale(tag)).toBe("es");
    for (const tag of ["en", "en-US", "zh-CN", "et-EE", "eo", "", null])
      expect(resolveErrorPageLocale(tag)).toBe("en");
  });

  it("keeps the speech bubble within the pixel font", () => {
    for (const locale of ["en", "es"] as const)
      for (const key of [
        "errors.generic.bubble1",
        "errors.generic.bubble2",
      ] as const) {
        const line = translateErrorPage(locale, key);
        expect(line.length).toBeLessThanOrEqual(BUBBLE_MAX_CHARS);
        expect(line).toMatch(/^[ABEILMNORSTUY?¿ ]+$/);
      }
  });

  it("translates only the details it knows", () => {
    const known =
      "Unable to reach the backend API. Check BACKEND_URL, FRONTEND_URL, and your reverse proxy configuration.";
    expect(translateErrorDetail("en", known)).toBe(known);
    expect(translateErrorDetail("es", known)).toMatch(/^No pudimos conectar/);
    expect(translateErrorDetail("es", "Disk full")).toBe("Disk full");
  });
});

describe("404 page", () => {
  it("is in English for an English setting", () => {
    const page = render(withLanguage("en", <NotFound />));
    expect(page.root.findByType("h1").children).toEqual(["Page not found"]);
    expect(texts(page)).toEqual([
      "404 NoSuchKey",
      "Page not found",
      "The drawing you asked for is not in this bucket.",
      "That address does not match a page of this app. The link may be mistyped, or the drawing may have been deleted.",
      "Back to the dashboard",
      "Settings",
      "Pause animation",
    ]);
    expect(page.root.findByType("nav").props["aria-label"]).toBe("Ways out");
    expect(page.root.findByType("svg").props["aria-label"]).toMatch(
      /large 404/,
    );
    expect(page.root.findByType("main").props.lang).toBeUndefined();
    expect(document.title).toBe("Page not found - ExcaliMagic");
  });

  it("is in Spanish for a Spanish setting", () => {
    const page = render(withLanguage("es-ES", <NotFound />));
    expect(texts(page)).toEqual([
      "404 NoSuchKey",
      "Página no encontrada",
      "El dibujo que buscas no está en este bucket.",
      "Esa dirección no corresponde a ninguna página de esta app. Puede que el enlace esté mal escrito o que el dibujo ya no exista.",
      "Volver al panel",
      "Configuración",
      "Pausar animación",
    ]);
    expect(page.root.findByType("nav").props["aria-label"]).toBe("Salidas");
    expect(page.root.findByType("svg").props["aria-label"]).toMatch(
      /404 enorme/,
    );
    expect(page.root.findByType("main").props.lang).toBe("es");
    expect(document.title).toBe("Página no encontrada - ExcaliMagic");
  });

  it("restores the tab title when it goes away", () => {
    render(withLanguage("es", <NotFound />));
    act(() => renderer?.unmount());
    renderer = null;
    expect(document.title).toBe("ExcaliMagic");
  });
});

describe("generic error page", () => {
  it("is in English for an English setting", () => {
    const page = render(withLanguage("en-US", <ErrorPage />));
    expect(texts(page)).toEqual([
      "Something went wrong",
      "Are you lost? You are not. Something went wrong on our side, and it is not your fault.",
      "The page could not be shown this time. Try again in a moment, or go back to the dashboard.",
      "Try again",
      "Back to the dashboard",
      "Pause animation",
    ]);
    expect(page.root.findByType("svg").props["aria-label"]).toMatch(/wizard/);
  });

  it("is in Spanish for a Spanish setting, with the status when given", () => {
    const page = render(
      withLanguage("es-CO", <ErrorPage status="Error 503" />),
    );
    expect(texts(page)).toEqual([
      "Error 503",
      "Algo salió mal",
      "¿Sin rumbo? Para nada. Algo falló de nuestro lado, y no es tu culpa.",
      "No pudimos mostrar la página esta vez. Intenta de nuevo en un momento o vuelve al panel.",
      "Intentar de nuevo",
      "Volver al panel",
      "Pausar animación",
    ]);
    expect(page.root.findByType("svg").props["aria-label"]).toMatch(/mago/);
  });

  it("draws a different speech bubble in each language", () => {
    const art = (language: string) => {
      const page = render(withLanguage(language, <ErrorPage />));
      const html = page.root.findByType("svg").props.dangerouslySetInnerHTML
        .__html as string;
      act(() => page.unmount());
      return html;
    };
    const english = art("en");
    const spanish = art("es");
    expect(english).toContain('class="type t1 n7"');
    expect(spanish).toContain('class="type t1 n4"');
    expect(spanish).toContain('class="type t2 n6"');
  });
});

describe("outside the providers", () => {
  const Crash = (): React.ReactElement => {
    throw new Error("boom");
  };

  it("the error boundary uses the browser's language", () => {
    stubBrowser("es-MX");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const page = render(
      <AppErrorBoundary>
        <Crash />
      </AppErrorBoundary>,
    );
    expect(page.root.findByType("h1").children).toEqual(["Algo salió mal"]);
    vi.restoreAllMocks();
  });

  it("the stored language setting wins over the browser's", () => {
    stubBrowser("es-MX", JSON.stringify({ language: "en" }));
    expect(render(<ErrorPage />).root.findByType("h1").children).toEqual([
      "Something went wrong",
    ]);
    act(() => renderer?.unmount());
    stubBrowser("en-US", JSON.stringify({ language: "es-ES" }));
    expect(render(<ErrorPage />).root.findByType("h1").children).toEqual([
      "Algo salió mal",
    ]);
  });
});

describe("server unreachable panel", () => {
  const message =
    "Unable to initialize authentication state. Check backend/API connectivity and refresh.";

  it("shows the app's message as it is in English", () => {
    const page = render(
      withLanguage(
        "en",
        <AuthStatusErrorPanel
          message={message}
          onRetry={() => {}}
          fullScreen
        />,
      ),
    );
    expect(texts(page)).toContain(message);
    expect(texts(page)).toContain("Try again");
  });

  it("shows it in Spanish and still retries", () => {
    const onRetry = vi.fn();
    const page = render(
      withLanguage(
        "es",
        <AuthStatusErrorPanel message={message} onRetry={onRetry} fullScreen />,
      ),
    );
    expect(texts(page)).toContain(
      "No pudimos iniciar la autenticación. Revisa la conexión con el servidor y recarga la página.",
    );
    const retry = page.root.findByType("button");
    expect(retry.children).toEqual(["Intentar de nuevo"]);
    act(() => retry.props.onClick());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
