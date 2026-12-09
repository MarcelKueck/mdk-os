"use client";

import { type HTMLAttributes, type Ref, useOptimistic, useRef, useState, useTransition } from "react";

type InlineInputProps = {
  /** The stored value. */
  value: string;
  /** Saves the edited text. Failures are reported by the caller; the field then shows the stored value again. */
  onCommit: (next: string) => Promise<unknown>;
  /** What the field shows while saving, e.g. "930" → "09:30". */
  normalize?: (draft: string) => string;
  /** Accessible name; in-place fields have no visible label. */
  label: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  id?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  ref?: Ref<HTMLInputElement>;
};

/**
 * A value that looks like text and is edited in place: saves on Enter or
 * when focus leaves, Escape restores the stored value. While saving, the new
 * value shows right away and the field is marked busy.
 */
export function InlineInput({ value, onCommit, normalize, label, className = "", ...rest }: InlineInputProps) {
  const [optimistic, setOptimistic] = useOptimistic(value);
  const [saving, startTransition] = useTransition();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  function commit(next: string) {
    setDraft(null);
    const shown = normalize ? normalize(next) : next;
    if (next === value || shown === value) return;
    startTransition(async () => {
      setOptimistic(shown);
      await onCommit(next);
    });
  }

  return (
    <input
      {...rest}
      type="text"
      aria-label={label}
      aria-busy={saving || undefined}
      autoComplete="off"
      spellCheck={false}
      value={draft ?? optimistic}
      onFocus={(event) => {
        setDraft(optimistic);
        event.currentTarget.select();
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          setDraft(null);
          return;
        }
        if (draft !== null) commit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      className={`inline-field ${className}`}
    />
  );
}
