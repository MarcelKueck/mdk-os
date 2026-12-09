"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { DateField } from "@/components/ui/DatePicker";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { useActionForm } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { today } from "@/lib/time-zone";
import { ProjectPicker } from "@/modules/crm/components/ProjectPicker";
import type { ProjectOptionGroup } from "@/modules/crm/service";
import { createEntryAction } from "../actions";
import { formatDuration, parseDuration, parseTimeOfDay } from "../duration";
import { findProject } from "./timer-utils";

const FIELDS = ["date", "projectId", "description", "billable", "start", "end", "duration"] as const;

function minutesOfDay(time: string): number {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

function clockTime(minutesOfDay: number): string {
  return formatDuration(minutesOfDay % 1440).padStart(5, "0");
}

/**
 * What the typed times add up to: the start, the end and the minutes, each as
 * far as the other fields allow working it out. Shown under the fields and as
 * the placeholder of an empty end or duration field.
 */
function resolveTimes(start: string, end: string, duration: string) {
  const s = start.trim() ? parseTimeOfDay(start) : null;
  const e = end.trim() ? parseTimeOfDay(end) : null;
  const d = duration.trim() ? parseDuration(duration) : null;
  if (s && e) return { start: s, end: e, minutes: (minutesOfDay(e) - minutesOfDay(s) + 1440) % 1440 };
  if (s && d) return { start: s, end: clockTime(minutesOfDay(s) + d), minutes: d };
  return { start: s, end: e, minutes: d };
}

function summary({ start, end, minutes }: ReturnType<typeof resolveTimes>): string {
  if (start && end && minutes !== null) return `${start}–${end} · ${formatDuration(minutes)} h`;
  if (minutes !== null) return `${formatDuration(minutes)} h`;
  return "";
}

/**
 * "Zeit nachtragen": date, project, description and either start and end or
 * a duration ("1:30", "1,5", "90m"). The project defaults to the last one used.
 */
export function ManualEntryDialog({
  options,
  lastProjectId,
  onClose,
}: {
  options: ProjectOptionGroup[];
  lastProjectId: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("time.manual");
  const tt = useTranslations("timer");
  const tc = useTranslations("common");
  const toast = useToast();
  const [projectId, setProjectId] = useState(lastProjectId);
  const [billable, setBillable] = useState<boolean | null>(null);
  const [times, setTimes] = useState({ start: "", end: "", duration: "" });
  const { submit, pending, fieldError, generalError } = useActionForm();
  const projectDefault = findProject(options, projectId)?.project.billableDefault ?? true;
  const effectiveBillable = billable ?? projectDefault;
  const resolved = resolveTimes(times.start, times.end, times.duration);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    submit(
      () =>
        createEntryAction({
          date: String(form.get("date") ?? ""),
          projectId,
          description: String(form.get("description") ?? ""),
          billable: effectiveBillable,
          start: times.start,
          end: times.end,
          duration: times.duration,
        }),
      () => {
        toast.show({ message: t("created") });
        onClose();
      },
    );
  }

  const invalid = (field: (typeof FIELDS)[number]) => (fieldError(field) ? true : undefined);

  return (
    <Dialog open onClose={onClose} title={t("title")} description={t("intro")}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <Field label={t("date")} htmlFor="manual-date" error={fieldError("date")}>
            <DateField id="manual-date" name="date" defaultValue={today()} required invalid={invalid("date")} />
          </Field>
          <Field label={tt("project")} htmlFor="manual-project" error={fieldError("projectId")}>
            <ProjectPicker id="manual-project" groups={options} value={projectId} onChange={setProjectId} label={tt("project")} />
          </Field>
        </div>
        <Field label={t("description")} htmlFor="manual-description" error={fieldError("description")}>
          <input
            id="manual-description"
            name="description"
            maxLength={2000}
            autoFocus
            placeholder={tt("descriptionPlaceholder")}
            aria-invalid={invalid("description")}
            className="field"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_auto_1fr]">
          <Field label={t("start")} htmlFor="manual-start" error={fieldError("start")}>
            <input
              id="manual-start"
              inputMode="numeric"
              autoComplete="off"
              placeholder="09:00"
              value={times.start}
              onChange={(e) => setTimes((v) => ({ ...v, start: e.target.value }))}
              aria-invalid={invalid("start")}
              className="field num"
            />
          </Field>
          <Field label={t("end")} htmlFor="manual-end" error={fieldError("end")}>
            <input
              id="manual-end"
              inputMode="numeric"
              autoComplete="off"
              placeholder={resolved.end ?? "10:30"}
              value={times.end}
              onChange={(e) => setTimes((v) => ({ ...v, end: e.target.value }))}
              aria-invalid={invalid("end")}
              className="field num"
            />
          </Field>
          <p className="col-span-2 self-end pb-2.5 text-center text-xs uppercase tracking-wider text-text-tertiary sm:col-span-1">{t("or")}</p>
          <Field label={t("duration")} htmlFor="manual-duration" hint={t("durationHint")} error={fieldError("duration")} className="col-span-2 sm:col-span-1">
            <input
              id="manual-duration"
              inputMode="decimal"
              autoComplete="off"
              placeholder={resolved.minutes !== null ? formatDuration(resolved.minutes) : "1:30"}
              value={times.duration}
              onChange={(e) => setTimes((v) => ({ ...v, duration: e.target.value }))}
              aria-invalid={invalid("duration")}
              className="field num"
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={effectiveBillable}
              onChange={(e) => setBillable(e.target.checked)}
              className="h-4 w-4 accent-text-primary"
            />
            {tt("billable")}
          </label>
          <p aria-live="polite" className="num text-sm text-text-secondary">
            {summary(resolved)}
          </p>
        </div>
        <FormError>{generalError(FIELDS)}</FormError>
        <DialogActions>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? tc("loading") : t("submit")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
