"use client";

import { CircleCheck, FileUp, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { type ChangeEvent, useState, useTransition } from "react";
import { FormError } from "@/components/auth/FormError";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ColorDot } from "@/components/ui/ColorDot";
import { Stat } from "@/components/ui/Stat";
import { useErrorMessage } from "@/components/ui/use-action";
import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/lib/action-result";
import { plainDateInstant } from "@/lib/dates";
import type { ProjectOptionGroup } from "@/modules/crm/service";
import { importClockifyAction, previewClockifyAction } from "../actions";
import type { DateOrder, ImportPreview, ImportResult, ImportTarget } from "../clockify";
import { formatDuration } from "../duration";

const DATE_ORDERS: DateOrder[] = ["dmy", "mdy", "ymd"];
/** Matches the server's limit; checked here to fail before uploading. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const encode = (target: ImportTarget) => (target.kind === "project" ? `project:${target.projectId}` : target.kind);
const decode = (value: string): ImportTarget =>
  value.startsWith("project:") ? { kind: "project", projectId: value.slice("project:".length) } : value === "create" ? { kind: "create" } : { kind: "none" };

/**
 * One-time import of Clockify's detailed report: choose the CSV, check how
 * its clients and projects map onto MDK OS, import. Importing the same file
 * again adds nothing.
 */
export function ClockifyImport({ options }: { options: ProjectOptionGroup[] }) {
  const t = useTranslations("timeImport");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [dateOrder, setDateOrder] = useState<DateOrder | undefined>(undefined);
  const [targets, setTargets] = useState<Record<string, ImportTarget>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function fail(res: Extract<ActionResult<unknown>, { ok: false }>) {
    const reason = res.error.details?.reason;
    const fileError = res.error.field === "file" && (reason === "empty" || reason === "format" || reason === "tooLarge");
    setError(fileError ? t(`fileErrors.${reason}`) : errorMessage(res.error));
  }

  function loadPreview(text: string, order: DateOrder | undefined) {
    setError(null);
    startTransition(async () => {
      const res = await previewClockifyAction(text, order).catch(() => ({ ok: false, error: { code: "UNKNOWN" } }) as const);
      if (!res.ok) {
        setPreview(null);
        return fail(res);
      }
      setPreview(res.data);
      setDateOrder(res.data.dateOrder);
      setTargets(Object.fromEntries(res.data.groups.map((g) => [g.key, g.suggestion])));
    });
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    setResult(null);
    setPreview(null);
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) {
      setFile(null);
      return setError(t("fileErrors.tooLarge"));
    }
    const text = await chosen.text();
    setFile({ name: chosen.name, text });
    setDateOrder(undefined);
    loadPreview(text, undefined);
  }

  function runImport() {
    if (!file || !preview) return;
    setError(null);
    startTransition(async () => {
      const res = await importClockifyAction(file.text, { dateOrder, targets }).catch(
        () => ({ ok: false, error: { code: "UNKNOWN" } }) as const,
      );
      if (!res.ok) return fail(res);
      setResult(res.data);
      setPreview(null);
      setFile(null);
    });
  }

  const range =
    preview?.from && preview.to
      ? format.dateTimeRange(plainDateInstant(preview.from), plainDateInstant(preview.to), { day: "numeric", month: "short", year: "numeric" })
      : "—";

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardHeader title={t("step1")} />
        <div className="flex flex-col gap-4 px-5 py-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-text-secondary">
            <li>{t("howTo1")}</li>
            <li>{t("howTo2")}</li>
            <li>{t("howTo3")}</li>
          </ol>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-border-strong px-4 py-8 text-center transition-colors hover:border-text-tertiary focus-within:border-text-secondary">
            <FileUp size={22} aria-hidden="true" className="text-text-tertiary" />
            <span className="text-sm font-medium">{file ? file.name : t("choose")}</span>
            <span className="text-xs text-text-tertiary">{t("chooseHint")}</span>
            <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" />
          </label>
          <FormError>{error}</FormError>
          {pending && !preview ? <p className="text-sm text-text-tertiary">{t("reading")}</p> : null}
        </div>
      </Card>

      {preview ? (
        <Card>
          <CardHeader title={t("step2")} />
          <div className="flex flex-col gap-5 px-5 py-4">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label={t("entries")} value={preview.entries} />
              <Stat label={t("hours")} value={formatDuration(preview.minutes)} />
              <Stat label={t("range")} value={<span className="font-sans text-base">{range}</span>} />
              <Stat label={t("duplicates")} value={preview.duplicates} sub={t("duplicatesHint")} />
            </dl>

            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="date-order" className="text-sm text-text-secondary">
                {t("dateOrder")}
              </label>
              <select
                id="date-order"
                value={dateOrder}
                onChange={(event) => {
                  const order = event.target.value as DateOrder;
                  setDateOrder(order);
                  if (file) loadPreview(file.text, order);
                }}
                className="field h-9 w-auto py-1 text-sm"
              >
                {DATE_ORDERS.map((order) => (
                  <option key={order} value={order}>
                    {t(`dateOrders.${order}`)}
                  </option>
                ))}
              </select>
              {preview.dateOrderAmbiguous ? (
                <p className="flex items-center gap-1.5 text-[0.8125rem] text-warning">
                  <TriangleAlert size={14} aria-hidden="true" />
                  {t("dateOrderAmbiguous")}
                </p>
              ) : null}
            </div>

            {preview.errors.length > 0 ? (
              <p className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-[0.8125rem] text-warning">
                <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                {t("invalidRows", {
                  count: preview.errors.length,
                  lines:
                    preview.errors
                      .slice(0, 8)
                      .map((e) => e.line)
                      .join(", ") + (preview.errors.length > 8 ? ", …" : ""),
                })}
              </p>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th scope="col" className="mono-label py-2 pr-3 font-medium text-text-tertiary">{t("clockifyProject")}</th>
                    <th scope="col" className="mono-label px-3 py-2 text-right font-medium text-text-tertiary">{t("entries")}</th>
                    <th scope="col" className="mono-label px-3 py-2 text-right font-medium text-text-tertiary">{t("hours")}</th>
                    <th scope="col" className="mono-label py-2 pl-3 font-medium text-text-tertiary">{t("target")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.groups.map((group) => {
                    const canCreate = Boolean(group.client && group.project);
                    return (
                      <tr key={group.key}>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium">{group.project || <span className="text-text-tertiary">{t("noProject")}</span>}</p>
                          <p className="text-xs text-text-tertiary">{group.client || t("noClient")}</p>
                        </td>
                        <td className="num px-3 py-2.5 text-right">{group.entries}</td>
                        <td className="num px-3 py-2.5 text-right">{formatDuration(group.minutes)}</td>
                        <td className="py-2.5 pl-3">
                          <select
                            aria-label={t("targetFor", { project: group.project || t("noProject") })}
                            value={encode(targets[group.key] ?? { kind: "none" })}
                            onChange={(event) => setTargets((current) => ({ ...current, [group.key]: decode(event.target.value) }))}
                            className="field h-9 py-1 text-sm"
                          >
                            {canCreate ? <option value="create">{t("create", { project: group.project })}</option> : null}
                            <option value="none">{t("none")}</option>
                            {options.map((g) => (
                              <optgroup key={g.clientId} label={g.clientName}>
                                {g.projects.map((p) => (
                                  <option key={p.id} value={`project:${p.id}`}>
                                    {p.name}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-sm text-text-secondary">{t("summary", { count: preview.entries - preview.duplicates })}</p>
              <Button variant="accent" onClick={runImport} disabled={pending || preview.entries - preview.duplicates <= 0}>
                {pending ? t("importing") : t("submit")}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {result ? (
        <Card>
          <CardHeader title={t("doneTitle")} />
          <div className="flex flex-col gap-4 px-5 py-4">
            <p className="flex items-center gap-2 text-sm text-success" role="status">
              <CircleCheck size={16} aria-hidden="true" />
              {t("done", { count: result.imported })}
            </p>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label={t("imported")} value={result.imported} />
              <Stat label={t("duplicates")} value={result.duplicates} />
              <Stat label={t("invalid")} value={result.invalid} />
              <Stat label={t("created")} value={`${result.createdClients} / ${result.createdProjects}`} sub={t("createdHint")} />
            </dl>
            <Link href="/time" className="text-link self-start text-sm">
              {t("toTime")}
            </Link>
          </div>
        </Card>
      ) : null}

      {options.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-tertiary">
          {t("existing")}
          {options.map((g) => (
            <span key={g.clientId} className="inline-flex items-center gap-1.5">
              <ColorDot color={g.clientColor} className="h-2 w-2" />
              {g.clientName}
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}
