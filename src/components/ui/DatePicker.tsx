"use client";

import { CalendarDays } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { dateInputPattern, formatDateInput, parseDateInput } from "@/lib/calendar";
import { addDays, today, type PlainDate } from "@/lib/time-zone";
import { IconButton } from "./Button";
import { Calendar } from "./Calendar";

/**
 * The calendar next to `anchor`: below it, or above where there is more room,
 * and always inside the window. It is fixed to the window, so a scrolling
 * dialog or list never cuts it off. Escape, a click outside and tabbing away
 * close it.
 */
function CalendarPopup({
  anchor,
  value,
  min,
  max,
  label,
  onSelect,
  onClose,
}: {
  anchor: RefObject<HTMLElement | null>;
  value: PlainDate | null;
  min?: PlainDate;
  max?: PlainDate;
  label: string;
  onSelect: (date: PlainDate) => void;
  /** `refocus`: focus goes back to what opened the calendar. */
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // Placed before the first paint, and again while the page or a dialog scrolls.
  useLayoutEffect(() => {
    function place() {
      const popup = ref.current;
      const box = anchor.current?.getBoundingClientRect();
      if (!popup || !box) return;
      const gap = 4;
      const margin = 8;
      const below = window.innerHeight - box.bottom;
      const up = below < popup.offsetHeight + gap + margin && box.top > below;
      popup.style.top = `${up ? Math.max(margin, box.top - popup.offsetHeight - gap) : box.bottom + gap}px`;
      popup.style.left = `${Math.max(margin, Math.min(box.left, window.innerWidth - popup.offsetWidth - margin))}px`;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor.current?.contains(target)) close.current(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [anchor]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Closes the calendar only, not a dialog around it.
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !ref.current?.contains(next) && !anchor.current?.contains(next)) onClose(false);
      }}
      className="fixed left-0 top-0 z-50 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-border-strong bg-bg-elevated shadow-2xl shadow-black/50"
    >
      <Calendar value={value} min={min} max={max} onSelect={onSelect} />
    </div>
  );
}

/**
 * A date to type or pick. Typed dates ("9.12.", "9.12.26", "0912", …, see
 * parseDateInput) are read when the field is left or Enter is pressed; arrow
 * up and down step a day; Alt+arrow down or the button opens the calendar.
 * With `name`, a form around it receives the date as "YYYY-MM-DD".
 */
export function DateField({
  id,
  name,
  value,
  defaultValue = "",
  onChange,
  min,
  max,
  required = false,
  invalid,
  disabled = false,
  size = "md",
  className = "",
  "aria-label": ariaLabel,
}: {
  id?: string;
  name?: string;
  /** Controlled value; "" is no date. */
  value?: PlainDate | "";
  defaultValue?: PlainDate | "";
  onChange?: (date: PlainDate | "") => void;
  min?: PlainDate;
  max?: PlainDate;
  /** A required field keeps its last date when it is emptied. */
  required?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  size?: "md" | "sm";
  className?: string;
  "aria-label"?: string;
}) {
  const t = useTranslations("calendar");
  const locale = useLocale();
  const [date, setDate] = useState<PlainDate | "">(value ?? defaultValue);
  const [text, setText] = useState(() => (date ? formatDateInput(date, locale) : ""));
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // A new value from outside (reset, back button) replaces the field's own.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== undefined) {
      setDate(value);
      setText(value ? formatDateInput(value, locale) : "");
    }
  }

  function commit(next: PlainDate | "") {
    setDate(next);
    setText(next ? formatDateInput(next, locale) : "");
    if (next !== date) onChange?.(next);
  }

  /** Reads what was typed; anything unreadable goes back to the last date. */
  function commitText() {
    if (!text.trim()) return commit(required ? date : "");
    commit(parseDateInput(text, today()) ?? date);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      // Read the typed date before a form around the field submits.
      flushSync(commitText);
    } else if (event.key === "ArrowDown" && event.altKey) {
      event.preventDefault();
      commitText();
      setOpen(true);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const base = parseDateInput(text, today()) ?? (date || today());
      commit(addDays(base, event.key === "ArrowUp" ? 1 : -1));
    }
  }

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        placeholder={dateInputPattern(locale)}
        value={text}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onChange={(event) => setText(event.target.value)}
        onBlur={commitText}
        onKeyDown={onKeyDown}
        className={`field num pr-9 ${size === "sm" ? "h-9 py-1 text-sm" : ""}`}
      />
      {name ? <input type="hidden" name={name} value={date} /> : null}
      <button
        type="button"
        aria-label={t("open")}
        title={t("open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (!open) commitText();
          setOpen(!open);
        }}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-[0.625rem] text-text-tertiary transition-colors hover:text-text-primary disabled:cursor-not-allowed"
      >
        <CalendarDays size={16} aria-hidden="true" />
      </button>
      {open ? (
        <CalendarPopup
          anchor={wrapperRef}
          value={date || null}
          min={min}
          max={max}
          label={t("label")}
          onSelect={(next) => {
            commit(next);
            setOpen(false);
            inputRef.current?.focus();
          }}
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) inputRef.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}

/** A calendar icon button that changes a date in place, e.g. an entry's day. */
export function DateButton({
  value,
  label,
  onChange,
  disabled = false,
  className = "",
}: {
  value: PlainDate;
  /** Accessible name and tooltip of the button, e.g. "Datum ändern". */
  label: string;
  onChange: (date: PlainDate) => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("calendar");
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const refocus = () => anchorRef.current?.querySelector("button")?.focus();

  return (
    <span ref={anchorRef} className={`inline-flex ${className}`}>
      <IconButton aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        <CalendarDays size={15} aria-hidden="true" />
      </IconButton>
      {open ? (
        <CalendarPopup
          anchor={anchorRef}
          value={value}
          label={t("label")}
          onSelect={(date) => {
            setOpen(false);
            refocus();
            if (date !== value) onChange(date);
          }}
          onClose={(back) => {
            setOpen(false);
            if (back) refocus();
          }}
        />
      ) : null}
    </span>
  );
}
