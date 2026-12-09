"use client";

import { Euro, Play, Plus, Square, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, IconButton } from "@/components/ui/Button";
import { InlineInput } from "@/components/ui/InlineInput";
import { toLocalTime } from "@/lib/time-zone";
import { ProjectPicker } from "@/modules/crm/components/ProjectPicker";
import { formatElapsed, parseTimeOfDay } from "../duration";
import { useTimer } from "./TimerProvider";
import { useNow } from "./timer-utils";

/** Billable switch shown as a euro sign, as in the entry list. */
export function BillableToggle({
  billable,
  onToggle,
  disabled = false,
  size = "md",
  className = "",
}: {
  billable: boolean;
  onToggle: () => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useTranslations("timer");
  return (
    <button
      type="button"
      aria-pressed={billable}
      aria-label={t("billable")}
      title={billable ? t("billable") : t("notBillable")}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed ${
        size === "sm" ? "h-7 w-7" : "h-8 w-8"
      } ${billable ? "text-text-primary hover:bg-bg-elevated" : "text-text-tertiary/70 hover:bg-bg-elevated hover:text-text-secondary"} ${className}`}
    >
      <Euro size={size === "sm" ? 14 : 16} aria-hidden="true" />
      {billable ? null : (
        <span aria-hidden="true" className="absolute h-px w-4 rotate-45 bg-current" />
      )}
    </button>
  );
}

function Elapsed({ startedAt, forgottenAfterHours }: { startedAt: Date | null; forgottenAfterHours: number }) {
  const now = useNow(startedAt !== null);
  const t = useTranslations("timer");
  if (!startedAt) {
    return <span className="num w-[4.75rem] shrink-0 text-right text-sm text-text-tertiary">0:00:00</span>;
  }
  const forgotten = now - startedAt.getTime() >= forgottenAfterHours * 3_600_000;
  return (
    <span className="flex shrink-0 items-center gap-2">
      {forgotten ? (
        <span role="status" title={t("forgotten", { hours: forgottenAfterHours })} className="flex text-warning">
          <TriangleAlert size={16} aria-hidden="true" />
          <span className="sr-only">{t("forgotten", { hours: forgottenAfterHours })}</span>
        </span>
      ) : null}
      {/* On phones the red time and the red button say enough; the dot would wrap the bar. */}
      <span aria-hidden="true" className="relative hidden h-2 w-2 sm:flex">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
      </span>
      <span role="timer" aria-label={t("elapsed")} className="num w-[4.75rem] text-right text-sm font-medium text-accent">
        {formatElapsed(now - startedAt.getTime())}
      </span>
    </span>
  );
}

/**
 * The timer bar at the top of every page: description, project, billable,
 * running time and start or stop. While the timer runs, edits go straight to
 * the running entry; before that they are the draft for the next start.
 */
export function TimerBar() {
  const t = useTranslations("timer");
  const {
    running,
    forgottenAfterHours,
    options,
    draft,
    draftBillable,
    setDraft,
    start,
    toggle,
    pending,
    updateRunning,
    openManualEntry,
    bindDescription,
  } = useTimer();
  const isRunning = running !== null;
  const confirmed = running !== null && running.id !== "pending";

  return (
    <div
      role="region"
      aria-label={t("label")}
      aria-busy={pending || undefined}
      className="sticky top-0 z-30 border-b border-border bg-bg-primary/85 backdrop-blur-md">
      <div className="flex min-h-14 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 sm:flex-nowrap sm:px-6 lg:px-8">
        {isRunning ? (
          <InlineInput
            ref={bindDescription}
            key={running.id}
            value={running.description}
            onCommit={(description) => updateRunning({ description })}
            label={t("description")}
            placeholder={t("descriptionPlaceholder")}
            disabled={!confirmed}
            maxLength={2000}
            className="h-9 min-w-0 flex-1 basis-full text-[0.9375rem] sm:basis-auto"
          />
        ) : (
          <input
            ref={bindDescription}
            type="text"
            aria-label={t("description")}
            placeholder={t("descriptionPlaceholder")}
            value={draft.description}
            maxLength={2000}
            autoComplete="off"
            onChange={(event) => setDraft({ description: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                start();
              }
            }}
            className="inline-field h-9 min-w-0 flex-1 basis-full text-[0.9375rem] sm:basis-auto"
          />
        )}
        <ProjectPicker
          variant="bar"
          groups={options}
          value={isRunning ? running.projectId : draft.projectId}
          onChange={(projectId) => (isRunning ? void updateRunning({ projectId }) : setDraft({ projectId, billable: null }))}
          disabled={isRunning && !confirmed}
          label={t("project")}
          className="max-w-[50%] sm:max-w-[16rem]"
        />
        <BillableToggle
          billable={isRunning ? running.billable : draftBillable}
          disabled={isRunning && !confirmed}
          onToggle={() =>
            isRunning ? void updateRunning({ billable: !running.billable }) : setDraft({ billable: !draftBillable })
          }
        />
        {isRunning && running.startedAt ? (
          <label className="hidden items-center gap-1 text-xs text-text-tertiary lg:flex">
            {t("since")}
            <InlineInput
              key={`${running.id}-start`}
              value={toLocalTime(running.startedAt)}
              normalize={(v) => parseTimeOfDay(v) ?? v}
              onCommit={(start) => updateRunning({ start })}
              label={t("startTime")}
              disabled={!confirmed}
              inputMode="numeric"
              className="num h-8 w-[4.5rem] text-sm text-text-secondary"
            />
          </label>
        ) : null}
        <span className="ml-auto sm:ml-0">
          <Elapsed startedAt={running?.startedAt ?? null} forgottenAfterHours={forgottenAfterHours} />
        </span>
        {/* On phones the round button in the bottom navigation starts and stops. */}
        <span className="hidden md:contents">
          <Button
            variant={isRunning ? "accent" : "primary"}
            size="sm"
            onClick={toggle}
            disabled={pending}
            aria-keyshortcuts="S"
            className="w-[5.5rem]"
          >
            {isRunning ? <Square size={13} aria-hidden="true" fill="currentColor" /> : <Play size={14} aria-hidden="true" fill="currentColor" />}
            {isRunning ? t("stop") : t("start")}
          </Button>
        </span>
        <IconButton aria-label={t("manualEntry")} title={`${t("manualEntry")} (N)`} aria-keyshortcuts="N" onClick={openManualEntry}>
          <Plus size={18} aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

/** The large start and stop button in the phone's bottom navigation. */
export function TimerFab() {
  const t = useTranslations("timer");
  const timer = useTimer();
  const isRunning = timer.running !== null;
  return (
    <button
      type="button"
      onClick={timer.toggle}
      disabled={timer.pending}
      aria-label={isRunning ? t("stop") : t("start")}
      className={`-mt-6 flex h-16 w-16 items-center justify-center rounded-full shadow-lg shadow-black/40 transition-colors disabled:opacity-70 ${
        isRunning ? "bg-accent text-white hover:bg-accent-hover" : "bg-button-bg text-button-text hover:bg-white"
      }`}
    >
      {isRunning ? <Square size={22} aria-hidden="true" fill="currentColor" /> : <Play size={26} aria-hidden="true" fill="currentColor" className="ml-1" />}
    </button>
  );
}
