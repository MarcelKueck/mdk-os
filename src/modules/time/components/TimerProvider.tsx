"use client";

import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRunAction } from "@/components/ui/use-action";
import { useRouter } from "@/i18n/navigation";
import { today } from "@/lib/time-zone";
import type { ProjectOptionGroup } from "@/modules/crm/service";
import { continueEntryAction, startTimerAction, stopTimerAction, updateEntryAction } from "../actions";
import { formatElapsed } from "../duration";
import type { EntryPatch, EntryProject, EntryRow, TimerState } from "../service";
import { ManualEntryDialog } from "./ManualEntryDialog";
import { findProject } from "./timer-utils";

/** What the timer bar holds before the timer starts. */
export type TimerDraft = {
  description: string;
  projectId: string | null;
  /** null: the project's default. */
  billable: boolean | null;
};

type TimerContextValue = {
  running: EntryRow | null;
  /** The setting: a timer running longer than this many hours gets a warning. */
  forgottenAfterHours: number;
  options: ProjectOptionGroup[];
  lastProjectId: string | null;
  draft: TimerDraft;
  setDraft: (patch: Partial<TimerDraft>) => void;
  /** Billable flag of the draft, after the project's default. */
  draftBillable: boolean;
  pending: boolean;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  continueEntry: (id: string) => void;
  /** Edits the running timer's description, project, billable flag or start. */
  updateRunning: (patch: EntryPatch) => Promise<unknown>;
  openManualEntry: () => void;
  /** Callback ref for the bar's description field, which "/" focuses. */
  bindDescription: (input: HTMLInputElement | null) => void;
};

const TimerContext = createContext<TimerContextValue | null>(null);

export function useTimer(): TimerContextValue {
  const value = use(TimerContext);
  if (!value) throw new Error("useTimer needs a TimerProvider");
  return value;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

const TITLE_MARK = "▶ ";

/**
 * The timer's state for the whole app. It lives on the server: the layout
 * passes the current state in, every change goes through a server action,
 * and coming back to the tab reloads it, so laptop and phone show the same
 * timer. Also owns the shortcuts (S, N, /), the tab title and the manual
 * entry dialog, which all work on every page.
 */
export function TimerProvider({
  initial,
  forgottenAfterHours,
  children,
}: {
  initial: TimerState;
  forgottenAfterHours: number;
  children: ReactNode;
}) {
  const t = useTranslations("timer");
  const router = useRouter();
  const run = useRunAction();
  const [state, setState] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [draft, setDraftState] = useState<TimerDraft>({ description: "", projectId: initial.lastProjectId, billable: null });
  const [manualOpen, setManualOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const descriptionRef = useRef<HTMLInputElement | null>(null);
  const bindDescription = useCallback((input: HTMLInputElement | null) => {
    descriptionRef.current = input;
  }, []);
  const openManualEntry = useCallback(() => setManualOpen(true), []);

  // A new server state (after an action or a refresh) replaces the local one.
  if (initial !== seen) {
    setSeen(initial);
    setState(initial);
  }

  const { running, options, lastProjectId } = state;
  const setDraft = useCallback((patch: Partial<TimerDraft>) => setDraftState((d) => ({ ...d, ...patch })), []);
  const draftProject = findProject(options, draft.projectId);
  const draftBillable = draft.billable ?? draftProject?.project.billableDefault ?? true;

  const start = useCallback(() => {
    if (pending) return;
    const now = new Date();
    const found = findProject(options, draft.projectId);
    const project: EntryProject | null = found
      ? {
          id: found.project.id,
          name: found.project.name,
          color: found.project.color,
          archived: found.project.archived,
          billableDefault: found.project.billableDefault,
          clientId: found.group.clientId,
          clientName: found.group.clientName,
          clientColor: found.group.clientColor,
        }
      : null;
    const optimistic: EntryRow = {
      id: "pending",
      projectId: project?.id ?? null,
      description: draft.description.trim(),
      startedAt: now,
      endedAt: null,
      durationMinutes: null,
      localDate: today(now),
      billable: draftBillable,
      billed: false,
      locked: false,
      invoiceKitId: null,
      createdAt: now,
      updatedAt: now,
      project,
    };
    const previous = { state, draft };
    setState((s) => ({ ...s, running: optimistic }));
    setDraftState({ description: "", projectId: draft.projectId, billable: null });
    startTransition(async () => {
      const done = await run(
        startTimerAction({ description: optimistic.description, projectId: optimistic.projectId, billable: draftBillable }),
      );
      if (!done) {
        setState(previous.state);
        setDraftState(previous.draft);
        router.refresh();
      }
    });
  }, [pending, options, draft, draftBillable, state, run, router]);

  const stop = useCallback(() => {
    if (pending || !running) return;
    const previous = state;
    setState((s) => ({ ...s, running: null }));
    setDraftState({ description: "", projectId: running.projectId ?? lastProjectId, billable: null });
    startTransition(async () => {
      const done = await run(stopTimerAction());
      if (!done) {
        setState(previous);
        router.refresh();
      }
    });
  }, [pending, running, state, lastProjectId, run, router]);

  const toggle = useCallback(() => (running ? stop() : start()), [running, start, stop]);

  const continueEntry = useCallback(
    (id: string) => {
      startTransition(async () => {
        await run(continueEntryAction(id));
      });
    },
    [run],
  );

  const updateRunning = useCallback(
    async (patch: EntryPatch) => {
      if (!running || running.id === "pending") return;
      return run(updateEntryAction(running.id, patch));
    },
    [running, run],
  );

  // Shortcuts: S starts or stops, N opens a manual entry, / focuses the description.
  const toggleRef = useRef(toggle);
  useEffect(() => {
    toggleRef.current = toggle;
  }, [toggle]);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (isEditable(event.target) || document.querySelector("dialog[open]")) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        toggleRef.current();
      } else if (key === "n") {
        event.preventDefault();
        setManualOpen(true);
      } else if (event.key === "/") {
        event.preventDefault();
        descriptionRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Back on the tab: reload the timer, it may have changed on another device.
  useEffect(() => {
    let last = Date.now();
    function onReturn() {
      if (document.visibilityState !== "visible" || Date.now() - last < 5000) return;
      last = Date.now();
      router.refresh();
    }
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [router]);

  // The tab title shows the running time and project.
  const startedAt = running?.startedAt?.getTime() ?? null;
  const titleLabel = running ? (running.project?.name ?? (running.description || t("label"))) : null;
  useEffect(() => {
    if (startedAt === null || titleLabel === null) return;
    let base = document.title.startsWith(TITLE_MARK) ? "MDK OS" : document.title;
    const tick = () => {
      // Navigation sets a new page title; keep it to restore later.
      if (!document.title.startsWith(TITLE_MARK)) base = document.title;
      document.title = `${TITLE_MARK}${formatElapsed(Date.now() - startedAt)} · ${titleLabel}`;
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(timer);
      document.title = base;
    };
  }, [startedAt, titleLabel]);

  const value = useMemo<TimerContextValue>(
    () => ({
      running,
      forgottenAfterHours,
      options,
      lastProjectId,
      draft,
      setDraft,
      draftBillable,
      pending,
      start,
      stop,
      toggle,
      continueEntry,
      updateRunning,
      openManualEntry,
      bindDescription,
    }),
    [running, forgottenAfterHours, options, lastProjectId, draft, setDraft, draftBillable, pending, start, stop, toggle, continueEntry, updateRunning, openManualEntry, bindDescription],
  );

  return (
    <TimerContext value={value}>
      {children}
      {manualOpen ? (
        <ManualEntryDialog options={options} lastProjectId={lastProjectId} onClose={() => setManualOpen(false)} />
      ) : null}
    </TimerContext>
  );
}
