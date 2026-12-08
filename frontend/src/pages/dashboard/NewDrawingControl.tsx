import React, { useState } from "react";
import { ChevronDown, LayoutTemplate, Plus } from "lucide-react";
import * as api from "../../api";
import type { DrawingSummary } from "../../types";
import { MAX_TEMPLATES } from "../../utils/templates";

interface NewDrawingControlProps {
  disabled: boolean;
  onCreate: () => void;
  // Optional gate run before creating. Return false to abort (e.g. a viewer
  // in a read-only shared collection); the gate is responsible for surfacing
  // its own message.
  canCreate?: () => boolean;
  // Fork: the user's "Templates" collection, when there is one. Its drawings
  // are offered as starting points next to the button.
  templatesCollectionId?: string;
  onCreateFromTemplate?: (template: { id: string; name: string }) => void;
}

type TemplatesState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; templates: DrawingSummary[] };

export const NewDrawingControl: React.FC<NewDrawingControlProps> = ({
  disabled,
  onCreate,
  canCreate,
  templatesCollectionId,
  onCreateFromTemplate,
}) => {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<TemplatesState>({ status: "loading" });
  const hasTemplates = Boolean(templatesCollectionId && onCreateFromTemplate);

  const openMenu = () => {
    if (canCreate && !canCreate()) return;
    setOpen(true);
    setState({ status: "loading" });
    api
      .getDrawings(undefined, templatesCollectionId, {
        limit: MAX_TEMPLATES,
        sortField: "name",
        sortDirection: "asc",
      })
      .then((result) =>
        setState({ status: "ready", templates: result.drawings }),
      )
      .catch(() => setState({ status: "error" }));
  };

  const createButton = (
    <button
      onClick={() => {
        if (canCreate && !canCreate()) return;
        onCreate();
      }}
      disabled={disabled}
      className={
        hasTemplates
          ? "ui-button-primary h-[42px] flex-1 whitespace-nowrap rounded-r-none px-5 sm:flex-none"
          : "ui-button-primary h-[42px] flex-1 whitespace-nowrap px-5 sm:flex-none"
      }
    >
      <Plus size={18} strokeWidth={2.5} /> New Drawing
    </button>
  );
  if (!hasTemplates) return createButton;

  return (
    <div className="relative flex flex-1 sm:flex-none">
      {createButton}
      <button
        onClick={() => (open ? setOpen(false) : openMenu())}
        disabled={disabled}
        aria-label="New drawing from a template"
        aria-haspopup="menu"
        aria-expanded={open}
        title="New from template"
        className="ui-button-primary -ml-0.5 h-[42px] rounded-l-none px-2"
      >
        <ChevronDown size={18} strokeWidth={2.5} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            role="menu"
            aria-label="Templates"
            className="ui-menu absolute right-0 top-full z-50 mt-2 max-h-72 w-64 overflow-y-auto custom-scrollbar animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-2.5 py-1.5 text-xs font-semibold text-slate-400 dark:text-neutral-500">
              New from template
            </div>
            {state.status === "loading" && (
              <div className="px-2.5 py-1.5 text-sm text-slate-500 dark:text-neutral-400">
                Loading…
              </div>
            )}
            {state.status === "error" && (
              <div className="px-2.5 py-1.5 text-sm text-rose-600 dark:text-rose-300">
                Could not load the templates.
              </div>
            )}
            {state.status === "ready" && state.templates.length === 0 && (
              <div className="px-2.5 py-1.5 text-sm text-slate-500 dark:text-neutral-400">
                No templates yet. Move a drawing into the Templates collection
                to use it as one.
              </div>
            )}
            {state.status === "ready" &&
              state.templates.map((template) => (
                <button
                  key={template.id}
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onCreateFromTemplate?.({
                      id: template.id,
                      name: template.name,
                    });
                  }}
                  className="ui-menu-item"
                >
                  <LayoutTemplate size={14} className="shrink-0" />
                  <span className="truncate">{template.name}</span>
                </button>
              ))}
          </div>
        </>
      )}
    </div>
  );
};
