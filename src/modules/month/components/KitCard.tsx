"use client";

import { Check, ClipboardCopy, Copy, Pencil, RefreshCw, RotateCcw, Sparkles, Trash2, Unlock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useId, useState, useTransition } from "react";
import { Button, IconButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ColorDot } from "@/components/ui/ColorDot";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TagPill } from "@/components/ui/TagPill";
import { useToast } from "@/components/ui/Toast";
import { useErrorMessage, useRunAction } from "@/components/ui/use-action";
import type { ActionResult } from "@/lib/action-result";
import { plainDateInstant } from "@/lib/dates";
import { LANGUAGES, type Language } from "@/lib/languages";
import { formatDuration } from "@/modules/time/duration";
import {
  deleteKitAction,
  generateKitAction,
  markKitInvoicedAction,
  resetBrickAction,
  setKitLanguageAction,
  unlockKitAction,
  updateBrickAction,
  writeDescriptionAction,
} from "../actions";
import { brickId, isEditableBrick, type BrickKey, type InvoiceBrick } from "../constants";
import type { KitView, Position } from "../service";
import { kitAsText } from "../text";
import { LexwarePanel, type LexwareLink } from "./LexwarePanel";
import { copyText, useCopyProgress } from "./use-copy-progress";
import { useAiOutcomeMessage } from "./use-ai-outcome";

/**
 * One client's invoice kit, in the order of the Lexware Office form: every
 * value has its own copy button and a check mark once copied, texts are
 * edited in place, and the control box shows the totals Lexware must show.
 */

type Target = { id: string; value: string };

/** What can be copied from a brick: its single form values, else its text. */
function targetsOf(brick: InvoiceBrick): Target[] {
  if (brick.key === "controlTotals") return [];
  if (brick.fields?.length) return brick.fields.filter((f) => f.value).map((f) => ({ id: `${brickId(brick)}#${f.key}`, value: f.value }));
  return brick.text.trim() ? [{ id: brickId(brick), value: brick.text }] : [];
}

export function KitCard({ kit, aiReady, lexware }: { kit: KitView; aiReady: boolean; lexware: LexwareLink }) {
  const t = useTranslations("kit");
  const format = useFormatter();
  const toast = useToast();
  const run = useRunAction();
  const aiMessage = useAiOutcomeMessage();
  const progress = useCopyProgress(kit.id);
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState<"delete" | "unlock" | null>(null);

  const invoiced = kit.status === "invoiced";
  const bricks = kit.bricks.filter((b) => b.language === kit.language);
  const targets = bricks.flatMap(targetsOf);
  const done = targets.filter((target) => progress.copied.has(target.id)).length;
  const control = bricks.find((b) => b.key === "controlTotals");
  const positionNumber = new Map<string, number>();
  for (const brick of bricks) {
    if (brick.key === "positionTitle" && brick.projectId) positionNumber.set(brick.projectId, positionNumber.size + 1);
  }
  const label = (key: BrickKey) => t(`bricks.${key}`);

  async function copy(target: Target) {
    if (await copyText(target.value)) progress.mark(target.id);
    else toast.show({ message: t("copyFailed"), tone: "error" });
  }

  function act<T>(call: () => Promise<ActionResult<T>>, onDone?: (data: T) => void) {
    startTransition(async () => {
      const result = await run(call());
      if (result) onDone?.(result.data);
    });
  }

  async function copyAll() {
    const text = kitAsText(bricks, kit.language, label, (n) => t("position", { number: n }));
    if (await copyText(text)) toast.show({ message: t("copiedAll") });
    else toast.show({ message: t("copyFailed"), tone: "error" });
  }

  return (
    // The summary email links here; the margin keeps the sticky timer bar off the heading.
    <Card as="article" id={`kit-${kit.id}`} className="scroll-mt-20 overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-5 py-3.5">
        <ColorDot color={kit.clientColor} />
        <h3 className="min-w-0 flex-1 truncate font-semibold">{kit.clientName}</h3>
        <StatusPill kit={kit} />
        {kit.stale && !invoiced ? <TagPill tone="warning">{t("stale")}</TagPill> : null}
        <LanguageSwitch
          value={kit.language}
          disabled={pending || invoiced}
          onChange={(language) => act(() => setKitLanguageAction(kit.id, language))}
        />
      </header>

      {kit.stale && !invoiced ? (
        <Notice tone="warning">
          <span className="flex-1">{t("staleNotice")}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => act(() => generateKitAction(kit.clientId, kit.period), (ai) => toast.show({ message: aiMessage(ai, t("regenerated")) }))}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {t("regenerate")}
          </Button>
        </Notice>
      ) : null}
      {kit.missingRate && !invoiced ? <Notice tone="warning">{t("missingRate")}</Notice> : null}
      {invoiced ? (
        <Notice tone="success">
          <span className="flex-1">
            {t("invoicedAs", {
              number: kit.invoiceNumber ?? "",
              date: kit.invoicedAt ? format.dateTime(kit.invoicedAt, { dateStyle: "medium" }) : "",
            })}
          </span>
        </Notice>
      ) : null}

      <div className="flex items-center justify-between gap-3 px-5 pt-3 text-[0.8125rem] text-text-tertiary">
        <span aria-live="polite">{t("progress", { done, total: targets.length })}</span>
        {done > 0 ? (
          <button type="button" className="text-link" onClick={progress.reset}>
            {t("resetProgress")}
          </button>
        ) : null}
      </div>

      <ol className="divide-y divide-border">
        {bricks.map((brick) => {
          if (brick.key === "controlTotals") return null;
          const position = brick.projectId ? kit.positions.find((p) => p.projectId === brick.projectId) : undefined;
          const number = brick.projectId ? positionNumber.get(brick.projectId) : undefined;
          let heading = label(brick.key);
          if (number && (brick.key === "positionTitle" || brick.key === "positionDescription" || brick.key === "positionQuantity")) {
            heading = `${t("position", { number })} · ${heading}`;
          } else if (brick.key === "projectNote" && position && positionNumber.size > 1) {
            heading = `${heading} · ${position.title[kit.language]}`;
          }
          return (
            <li key={brickId(brick)}>
              <BrickRow
                kit={kit}
                brick={brick}
                heading={heading}
                position={position}
                copied={progress.copied}
                onCopy={copy}
                readOnly={invoiced}
                aiReady={aiReady}
              />
            </li>
          );
        })}
      </ol>

      {control ? <ControlBox brick={control} /> : null}
      <LexwarePanel kit={kit} lexware={lexware} />

      <footer className="flex flex-col gap-4 border-t border-border px-5 py-4">
        {invoiced ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={copyAll}>
              <ClipboardCopy size={14} aria-hidden="true" />
              {t("copyAll")}
            </Button>
            <span className="flex-1" />
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm("unlock")}>
              <Unlock size={14} aria-hidden="true" />
              {t("unlock.button")}
            </Button>
          </div>
        ) : (
          <>
            <InvoiceForm kit={kit} disabled={pending || kit.missingRate} />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={copyAll}>
                <ClipboardCopy size={14} aria-hidden="true" />
                {t("copyAll")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  act(
                    () => generateKitAction(kit.clientId, kit.period),
                    (ai) => toast.show({ message: aiMessage(ai, t("regenerated")) }),
                  )
                }
              >
                <RefreshCw size={14} aria-hidden="true" className={pending ? "animate-spin" : ""} />
                {pending ? t("working") : t("regenerate")}
              </Button>
              <span className="flex-1" />
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm("delete")}>
                <Trash2 size={14} aria-hidden="true" />
                {t("delete.button")}
              </Button>
            </div>
          </>
        )}
      </footer>

      <ConfirmDialog
        open={confirm === "delete"}
        onClose={() => setConfirm(null)}
        title={t("delete.title")}
        confirmLabel={t("delete.confirm")}
        pending={pending}
        onConfirm={() => act(() => deleteKitAction(kit.id), () => setConfirm(null))}
      >
        {t("delete.body")}
        {kit.lexware ? ` ${t("delete.lexwareNote")}` : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "unlock"}
        onClose={() => setConfirm(null)}
        title={t("unlock.title")}
        confirmLabel={t("unlock.confirm")}
        pending={pending}
        onConfirm={() => act(() => unlockKitAction(kit.id), () => setConfirm(null))}
      >
        {t("unlock.body")}
      </ConfirmDialog>
    </Card>
  );
}

function StatusPill({ kit }: { kit: KitView }) {
  const t = useTranslations("kit");
  const tone = kit.status === "invoiced" ? "success" : kit.status === "ready" ? "info" : "default";
  return <TagPill tone={tone}>{kit.status === "invoiced" && kit.invoiceNumber ? kit.invoiceNumber : t(`status.${kit.status}`)}</TagPill>;
}

function Notice({ tone, children }: { tone: "warning" | "success"; children: ReactNode }) {
  const colors = tone === "warning" ? "border-warning/30 bg-warning/5 text-warning" : "border-success/30 bg-success/5 text-success";
  return <div className={`flex flex-wrap items-center gap-3 border-b px-5 py-3 text-sm ${colors}`}>{children}</div>;
}

function LanguageSwitch({ value, onChange, disabled }: { value: Language; onChange: (language: Language) => void; disabled: boolean }) {
  const t = useTranslations("kit");
  return (
    <div role="group" aria-label={t("language")} className="flex rounded-full border border-border-strong p-0.5">
      {LANGUAGES.map((language) => (
        <button
          key={language}
          type="button"
          aria-pressed={value === language}
          disabled={disabled && value !== language}
          onClick={() => value !== language && onChange(language)}
          className={`h-6 rounded-full px-2.5 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.06em] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            value === language ? "bg-text-primary text-bg-primary" : "text-text-secondary hover:text-text-primary"
          }`}
        >
          {language}
        </button>
      ))}
    </div>
  );
}

function CopyButton({ label, copied, onClick }: { label: string; copied: boolean; onClick: () => void }) {
  const t = useTranslations("kit");
  return (
    <IconButton aria-label={copied ? t("copiedLabel", { label }) : t("copy", { label })} title={label} onClick={onClick}>
      {copied ? <Check size={16} aria-hidden="true" className="text-success" /> : <Copy size={15} aria-hidden="true" />}
    </IconButton>
  );
}

function BrickRow({
  kit,
  brick,
  heading,
  position,
  copied,
  onCopy,
  readOnly,
  aiReady,
}: {
  kit: KitView;
  brick: InvoiceBrick;
  heading: string;
  position: Position | undefined;
  copied: Set<string>;
  onCopy: (target: Target) => void;
  readOnly: boolean;
  aiReady: boolean;
}) {
  const t = useTranslations("kit");
  const run = useRunAction();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const targets = targetsOf(brick);
  const complete = targets.length > 0 && targets.every((target) => copied.has(target.id));
  const ref = { key: brick.key, language: brick.language, projectId: brick.projectId ?? null };
  const editable = !readOnly && isEditableBrick(brick.key);
  const canWrite = !readOnly && aiReady && brick.key === "positionDescription" && !brick.locked && Boolean(brick.projectId);

  function act<T>(call: () => Promise<ActionResult<T>>, success?: string, onDone?: () => void) {
    startTransition(async () => {
      if (await run(call(), { success })) onDone?.();
    });
  }

  return (
    <div className="grid gap-x-4 gap-y-2 px-5 py-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto]">
      <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-start">
        <span className={`mono-label ${complete ? "text-success" : "text-text-tertiary"}`}>
          {complete ? <Check size={12} aria-hidden="true" className="mr-1 inline" /> : null}
          {heading}
        </span>
        {brick.source === "ai" || brick.source === "edited" ? (
          <TagPill tone={brick.source === "ai" ? "info" : "default"}>{t(`sources.${brick.source}`)}</TagPill>
        ) : null}
      </div>

      <div className="min-w-0">
        {editing ? (
          <BrickEditor
            initial={brick.text}
            label={heading}
            pending={pending}
            onCancel={() => setEditing(false)}
            onSave={(text) => act(() => updateBrickAction(kit.id, ref, text), undefined, () => setEditing(false))}
          />
        ) : brick.fields?.length && brick.key !== "controlTotals" ? (
          <ul className="flex flex-wrap gap-2">
            {brick.fields.map((field) => {
              const target = { id: `${brickId(brick)}#${field.key}`, value: field.value };
              const isCopied = copied.has(target.id);
              return (
                <li key={field.key}>
                  <button
                    type="button"
                    disabled={!field.value}
                    onClick={() => onCopy(target)}
                    aria-label={t("copy", { label: `${t(`fields.${field.key}`)} ${field.value}` })}
                    className={`group inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      isCopied ? "border-success/40 bg-success/5" : "border-border-strong hover:border-text-secondary"
                    }`}
                  >
                    <span className="flex flex-col">
                      <span className="text-[0.6875rem] text-text-tertiary">{t(`fields.${field.key}`)}</span>
                      <span className="num text-sm">{field.value || "—"}</span>
                    </span>
                    {isCopied ? (
                      <Check size={14} aria-hidden="true" className="text-success" />
                    ) : (
                      <Copy size={13} aria-hidden="true" className="text-text-tertiary group-hover:text-text-primary" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : brick.text.trim() ? (
          <p className="whitespace-pre-line text-sm leading-relaxed">{brick.text}</p>
        ) : (
          <p className="text-sm text-warning">{brick.key === "positionDescription" ? t("emptyDescription") : t("empty")}</p>
        )}

        {brick.key === "positionDescription" && position ? <EntriesDisclosure position={position} /> : null}
      </div>

      <div className="flex items-start gap-1 sm:justify-end">
        {canWrite ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => act(() => writeDescriptionAction(kit.id, brick.projectId!), t("aiWritten"))}
          >
            <Sparkles size={14} aria-hidden="true" className={pending ? "animate-pulse" : ""} />
            {pending ? t("writing") : brick.source === "ai" ? t("rewriteAi") : t("writeAi")}
          </Button>
        ) : null}
        {editable && brick.source === "edited" && !editing ? (
          <IconButton
            aria-label={t("reset", { label: heading })}
            title={t("reset", { label: heading })}
            disabled={pending}
            onClick={() => act(() => resetBrickAction(kit.id, ref))}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </IconButton>
        ) : null}
        {editable && !editing ? (
          <IconButton aria-label={t("edit", { label: heading })} title={t("edit", { label: heading })} onClick={() => setEditing(true)}>
            <Pencil size={15} aria-hidden="true" />
          </IconButton>
        ) : null}
        {!brick.fields?.length && targets[0] && !editing ? (
          <CopyButton label={heading} copied={copied.has(targets[0].id)} onClick={() => onCopy(targets[0]!)} />
        ) : null}
      </div>
    </div>
  );
}

function BrickEditor({
  initial,
  label,
  pending,
  onSave,
  onCancel,
}: {
  initial: string;
  label: string;
  pending: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("common");
  const [text, setText] = useState(initial);
  const rows = Math.min(12, Math.max(2, text.split("\n").length + Math.ceil(text.length / 90)));
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text);
      }}
    >
      <textarea
        aria-label={label}
        className="field min-h-0 py-2 text-sm leading-relaxed"
        value={text}
        rows={rows}
        maxLength={5000}
        autoFocus
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSave(text);
          }
        }}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          {pending ? t("loading") : t("save")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

function EntriesDisclosure({ position }: { position: Position }) {
  const t = useTranslations("kit");
  const format = useFormatter();
  return (
    <details className="group mt-2 text-[0.8125rem]">
      <summary className="cursor-pointer list-none text-text-tertiary hover:text-text-secondary">
        <span className="underline decoration-dotted underline-offset-4">
          {t("entries", { count: position.entries.length, hours: formatDuration(position.trackedMinutes) })}
        </span>
      </summary>
      <ul className="mt-2 flex flex-col gap-1 border-l border-border pl-3">
        {position.entries.map((entry) => (
          <li key={entry.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] gap-2">
            <span className="num text-text-tertiary">
              {format.dateTime(plainDateInstant(entry.date), { day: "2-digit", month: "2-digit" })}
            </span>
            <span className="truncate text-text-secondary" title={entry.description}>
              {entry.description || "—"}
            </span>
            <span className="num text-right text-text-secondary">{formatDuration(entry.minutes)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ControlBox({ brick }: { brick: InvoiceBrick }) {
  const t = useTranslations("kit");
  const values = new Map((brick.fields ?? []).map((f) => [f.key, f.value]));
  return (
    <section aria-labelledby={`${brickId(brick)}-title`} className="mx-5 mb-4 rounded-xl border border-blueprint/40 bg-blueprint/5 px-4 py-3">
      <h4 id={`${brickId(brick)}-title`} className="mono-label text-blueprint">
        {t("bricks.controlTotals")}
      </h4>
      {values.size > 0 ? (
        <dl className="mt-2 grid grid-cols-3 gap-3">
          {(["net", "vat", "gross"] as const).map((key) => (
            <div key={key} className="flex flex-col">
              <dt className="text-[0.75rem] text-text-tertiary">{t(`fields.${key}`)}</dt>
              <dd className="num whitespace-nowrap text-sm font-medium sm:text-base">{values.get(key)} €</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-warning">{t("missingRate")}</p>
      )}
      <p className="mt-2 text-xs text-text-tertiary">{t("controlHint")}</p>
    </section>
  );
}

function InvoiceForm({ kit, disabled }: { kit: KitView; disabled: boolean }) {
  const t = useTranslations("kit");
  const toast = useToast();
  const errorMessage = useErrorMessage();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const number = String(new FormData(event.currentTarget).get("invoiceNumber") ?? "").trim();
    setError(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await markKitInvoicedAction(kit.id, number);
      } catch {
        result = { ok: false, error: { code: "UNKNOWN" } };
      }
      if (result.ok) {
        toast.show({ message: t("invoice.done", { number }) });
        return;
      }
      const { code } = result.error;
      setError(
        code === "CONFLICT"
          ? t("invoice.numberTaken")
          : code === "TIMER_RUNNING"
            ? t("invoice.timerRunning")
            : code === "VALIDATION" && result.error.field === "invoiceNumber"
              ? t("invoice.numberRequired")
              : errorMessage(result.error),
      );
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8125rem] font-medium text-text-secondary">
        {t("invoice.label")}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          name="invoiceNumber"
          className="field num h-9 w-40"
          placeholder={t("invoice.placeholder")}
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          disabled={disabled || pending}
        />
        <Button type="submit" size="sm" variant="secondary" className="h-9" disabled={disabled || pending}>
          {pending ? t("working") : t("invoice.submit")}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-[0.8125rem] text-warning">
          {error}
        </p>
      ) : (
        <p id={`${id}-hint`} className="text-xs text-text-tertiary">
          {t("invoice.hint")}
        </p>
      )}
    </form>
  );
}
