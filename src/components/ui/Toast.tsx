"use client";

import { CircleAlert, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState } from "react";

type ToastAction = { label: string; onClick: () => void };

export type ToastInput = {
  message: string;
  tone?: "default" | "error";
  action?: ToastAction;
  /** Milliseconds until it disappears. Default 5 s; errors 8 s. */
  duration?: number;
};

type Toast = Required<Pick<ToastInput, "message" | "tone" | "duration">> & { id: number; action?: ToastAction };

type ToastApi = { show: (toast: ToastInput) => number; dismiss: (id: number) => void };

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (!api) throw new Error("useToast needs a ToastProvider");
  return api;
}

/** Short messages above the bottom navigation, e.g. "Entry deleted · Undo". */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((input: ToastInput) => {
    const id = nextId.current++;
    const tone = input.tone ?? "default";
    const toast: Toast = {
      id,
      message: input.message,
      tone,
      action: input.action,
      duration: input.duration ?? (tone === "error" ? 8000 : 5000),
    };
    // At most three at a time; the oldest goes first.
    setToasts((current) => [...current.slice(-2), toast]);
    return id;
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />
        ))}
      </div>
    </ToastContext>
  );
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  const t = useTranslations("common");
  const [paused, setPaused] = useState(false);
  const { id, duration } = toast;
  const onDismiss = () => dismiss(id);

  // Hovering or focusing the toast keeps it; leaving restarts the countdown.
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => dismiss(id), duration);
    return () => window.clearTimeout(timer);
  }, [paused, duration, id, dismiss]);

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border bg-bg-elevated py-2 pl-4 pr-2 text-sm shadow-xl shadow-black/40 ${
        toast.tone === "error" ? "border-warning/40" : "border-border-strong"
      }`}
    >
      {toast.tone === "error" ? <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-warning" /> : null}
      <p className="min-w-0 flex-1">{toast.message}</p>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action!.onClick();
            onDismiss();
          }}
          className="shrink-0 rounded-full px-3 py-1 font-semibold text-text-primary underline decoration-text-tertiary underline-offset-4 hover:decoration-accent"
        >
          {toast.action.label}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t("close")}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
