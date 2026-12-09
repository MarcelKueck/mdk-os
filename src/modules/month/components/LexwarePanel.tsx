"use client";

import { ExternalLink, FileUp, Link2Off, RefreshCw } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button, buttonClasses } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TagPill } from "@/components/ui/TagPill";
import { useToast } from "@/components/ui/Toast";
import { useErrorMessage } from "@/components/ui/use-action";
import { Link } from "@/i18n/navigation";
import type { ActionError, ActionResult } from "@/lib/action-result";
import { formatMoney } from "@/lib/decimal";
import { createLexwareDraftAction, syncLexwareInvoiceAction, unlinkLexwareDraftAction } from "../actions";
import { isLexwarePaid, lexwareDraftBlocker, lexwareInvoiceUrl, type LexwareBlocker } from "../lexware-rules";
import type { KitView } from "../service";

export type LexwareLink = { connected: boolean; appUrl: string };

const BLOCKERS: readonly string[] = ["exists", "taxCase", "noContact", "notReady"] satisfies LexwareBlocker[];

/** Lexware's answer in the UI: its own explanation where it gave one. */
function useLexwareError() {
  const t = useTranslations("kit.lexware");
  const message = useErrorMessage();
  return (error: ActionError) => {
    const reason = error.details?.reason;
    if (error.code === "LEXWARE_FAILED") {
      if (reason === "unauthorized") return t("unauthorized");
      const detail = error.details?.message;
      return typeof detail === "string" && detail ? `${message(error)} ${detail}` : message(error);
    }
    if (error.code === "VALIDATION" && typeof reason === "string" && BLOCKERS.includes(reason)) {
      return t(`blocked.${reason as Exclude<LexwareBlocker, "invoiced">}`);
    }
    return message(error);
  };
}

/**
 * Step 4 without copy and paste: the kit as a draft in Lexware Office, a
 * link to it, and its status as Lexware reports it.
 */
export function LexwarePanel({ kit, lexware }: { kit: KitView; lexware: LexwareLink }) {
  const t = useTranslations("kit.lexware");
  const format = useFormatter();
  const locale = useLocale() === "en" ? "en" : "de";
  const toast = useToast();
  const errorMessage = useLexwareError();
  const [pending, startTransition] = useTransition();
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  if (!lexware.connected) return null;
  const state = kit.lexware;
  const blocker = lexwareDraftBlocker(kit);
  // Invoiced by hand, without Lexware: nothing to show.
  if (!state && blocker === "invoiced") return null;

  function act<T>(call: () => Promise<ActionResult<T>>, onDone: (data: T) => void) {
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await call();
      } catch {
        result = { ok: false, error: { code: "UNKNOWN" } };
      }
      if (result.ok) onDone(result.data);
      else toast.show({ message: errorMessage(result.error), tone: "error" });
    });
  }

  const money = (value: string) => formatMoney(value, locale);
  const mismatch = state?.gross && kit.totals && state.gross !== kit.totals.gross;

  return (
    <section aria-labelledby={`lexware-${kit.id}`} className="mx-5 mb-4 flex flex-col gap-3 rounded-xl border border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 id={`lexware-${kit.id}`} className="mono-label flex-1 text-text-secondary">
          {t("title")}
        </h4>
        {state ? <LexwareStatus status={state.status} /> : null}
      </div>

      {state ? (
        <>
          <div className="flex flex-col gap-1 text-[0.8125rem] text-text-secondary">
            {isLexwarePaid(state.status) && state.paidAt ? <span>{t("paidOn", { date: format.dateTime(state.paidAt, { dateStyle: "medium" }) })}</span> : null}
            {state.status === "open" && state.openAmount && state.openAmount !== "0.00" ? <span>{t("openAmount", { amount: money(state.openAmount) })}</span> : null}
            {state.status === "voided" ? <span className="text-warning">{t("voidedNotice")}</span> : null}
            {mismatch ? <span className="text-warning">{t("mismatch", { lexware: money(state.gross!), kit: money(kit.totals!.gross) })}</span> : null}
            {state.checkedAt ? (
              <span className="text-xs text-text-tertiary">
                {t("checkedAt", { time: format.dateTime(state.checkedAt, { dateStyle: "short", timeStyle: "short" }) })}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={lexwareInvoiceUrl(lexware.appUrl, state.invoiceId, state.status)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              <ExternalLink size={14} aria-hidden="true" />
              {t("open")}
            </a>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                act(
                  () => syncLexwareInvoiceAction(kit.id),
                  (result) =>
                    toast.show({
                      message:
                        result.outcome === "invoiced"
                          ? t("sync.invoiced", { number: result.invoiceNumber ?? "" })
                          : result.outcome === "unlinked"
                            ? t("sync.unlinked")
                            : result.status === "draft"
                              ? t("sync.draft")
                              : result.outcome === "updated"
                                ? t("sync.updated")
                                : t("sync.unchanged"),
                    }),
                )
              }
            >
              <RefreshCw size={14} aria-hidden="true" className={pending ? "animate-spin" : ""} />
              {pending ? t("refreshing") : t("refresh")}
            </Button>
            {state.status === "draft" && kit.status !== "invoiced" ? (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirmUnlink(true)}>
                <Link2Off size={14} aria-hidden="true" />
                {t("unlink")}
              </Button>
            ) : null}
          </div>
        </>
      ) : blocker === null ? (
        <div className="flex flex-col gap-2">
          <Button
            size="sm"
            variant="primary"
            className="self-start"
            disabled={pending}
            onClick={() =>
              act(
                () => createLexwareDraftAction(kit.id),
                (result) =>
                  toast.show({
                    message: result.totalsMatch === false ? t("createdMismatch") : t("created"),
                    tone: result.totalsMatch === false ? "error" : "default",
                  }),
              )
            }
          >
            <FileUp size={14} aria-hidden="true" />
            {pending ? t("creating") : t("create")}
          </Button>
          <p className="text-xs text-text-tertiary">{t("createHint")}</p>
        </div>
      ) : (
        <p className="text-[0.8125rem] text-text-tertiary">
          {t(`blocked.${blocker as Exclude<LexwareBlocker, "invoiced">}`)}{" "}
          {blocker === "noContact" ? (
            <Link href={{ pathname: "/clients/[id]", params: { id: kit.clientId } }} className="text-link">
              {t("toClient")}
            </Link>
          ) : null}
        </p>
      )}

      <ConfirmDialog
        open={confirmUnlink}
        onClose={() => setConfirmUnlink(false)}
        title={t("unlinkTitle")}
        confirmLabel={t("unlinkConfirm")}
        pending={pending}
        onConfirm={() =>
          act(
            () => unlinkLexwareDraftAction(kit.id),
            () => {
              setConfirmUnlink(false);
              toast.show({ message: t("unlinked") });
            },
          )
        }
      >
        {t("unlinkBody")}
      </ConfirmDialog>
    </section>
  );
}

function LexwareStatus({ status }: { status: string | null }) {
  const t = useTranslations("kit.lexware.status");
  if (!status) return null;
  const known = ["draft", "open", "paid", "paidoff", "voided"].includes(status);
  const tone = isLexwarePaid(status) ? "success" : status === "voided" ? "warning" : status === "draft" ? "info" : "default";
  return <TagPill tone={tone}>{known ? t(status as "draft") : status}</TagPill>;
}
