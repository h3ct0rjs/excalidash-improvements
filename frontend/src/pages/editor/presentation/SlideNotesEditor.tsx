import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  SLIDE_NOTES_MAX,
  adoptStoredNotes,
  normalizeSlideNotes,
} from "./slides";
import { registerNotesFlusher } from "./notesSaver";
import type { SaveSlideNotes } from "./notesSaver";

// Fork: the speaker notes of one slide, edited under its row in the Slides
// panel. What is typed is written to the frame a moment after the last key,
// and at once when the field loses the focus or the panel closes.

const SAVE_DELAY_MS = 400;

type SlideNotesEditorProps = {
  slideId: string;
  title: string;
  /** The notes the frame holds now. */
  stored: string;
  onSave: SaveSlideNotes;
};

export const SlideNotesEditor: React.FC<SlideNotesEditorProps> = ({
  slideId,
  title,
  stored,
  onSave,
}) => {
  const [draft, setDraft] = useState(stored);
  const [seenStored, setSeenStored] = useState(stored);
  // Fork: the user typed something the frame does not hold yet.
  const [dirty, setDirty] = useState(false);
  // Someone else changed the notes: show that, also in a focused field, so
  // the next key does not write old text over them. Only typing that is not
  // in the frame yet stays, and its save wins.
  if (stored !== seenStored) {
    setSeenStored(stored);
    const next = adoptStoredNotes({ draft, dirty }, stored);
    if (next.draft !== draft) setDraft(next.draft);
    if (next.dirty !== dirty) setDirty(next.dirty);
  }

  /** What was typed and not written yet, with its timer. */
  const pendingRef = useRef<{
    text: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  /** Something was written since the last undo step was made. */
  const uncommittedRef = useRef(false);
  const saveRef = useRef(onSave);
  useEffect(() => {
    saveRef.current = onSave;
  }, [onSave]);

  /** Ends the edit: writes what is left and makes one undo step of it. */
  const commit = useCallback(
    (text?: string) => {
      const pending = pendingRef.current;
      if (pending) clearTimeout(pending.timer);
      pendingRef.current = null;
      const last = text ?? pending?.text;
      if (last === undefined || (!pending && !uncommittedRef.current)) return;
      uncommittedRef.current = false;
      saveRef.current(slideId, last, true);
    },
    [slideId],
  );

  const type = (value: string) => {
    const text = normalizeSlideNotes(value);
    setDraft(text);
    setDirty(true);
    if (pendingRef.current) clearTimeout(pendingRef.current.timer);
    pendingRef.current = {
      text,
      timer: setTimeout(() => {
        pendingRef.current = null;
        uncommittedRef.current = true;
        saveRef.current(slideId, text, false);
      }, SAVE_DELAY_MS),
    };
  };

  // Closing the notes or the panel takes the field away without a blur.
  const lastDraftRef = useRef(draft);
  useEffect(() => {
    lastDraftRef.current = draft;
  }, [draft]);
  useEffect(() => () => commit(lastDraftRef.current), [commit]);

  // Fork: what was typed in the last moment is written when the page is
  // hidden or left, and when something asks for it (Present does).
  useEffect(() => {
    const flush = () => commit();
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const unregister = registerNotesFlusher(flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      unregister();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [commit]);

  return (
    <textarea
      className="ui-input min-h-[4.5rem] w-full resize-y px-2 py-1.5 text-sm"
      rows={3}
      maxLength={SLIDE_NOTES_MAX}
      value={draft}
      placeholder="Speaker notes, shown in the presenter view. Saved with the drawing: anyone who can open it can read them"
      aria-label={`Speaker notes for ${title}`}
      data-testid="slide-notes"
      onChange={(event) => type(event.target.value)}
      onBlur={() => {
        setDirty(false);
        commit(draft);
      }}
      // Keys typed here are text, not shortcuts of the page.
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    />
  );
};
