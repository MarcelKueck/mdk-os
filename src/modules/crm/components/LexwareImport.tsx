"use client";

import { Download, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TagPill } from "@/components/ui/TagPill";
import { useToast } from "@/components/ui/Toast";
import { useErrorMessage } from "@/components/ui/use-action";
import type { ActionError, ActionResult } from "@/lib/action-result";
import { importLexwareContactAction, searchLexwareContactsAction } from "../actions";
import type { LexwareContactOption } from "../lexware";
import type { Client } from "../schema";

type ImportClient = Pick<Client, "id" | "name" | "customerNumber" | "lexwareContactId">;

/** "Import from Lexware" on the client page: find the customer in Lexware Office and take over its data. */
export function LexwareImportButton({ client }: { client: ImportClient }) {
  const t = useTranslations("clients.lexware");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Download size={14} aria-hidden="true" />
        {t("button")}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("title")} description={t("description")} size="lg">
        <ImportForm client={client} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function useLexwareMessage() {
  const message = useErrorMessage();
  const t = useTranslations("clients.lexware");
  return (error: ActionError) => {
    if (error.code === "LEXWARE_FAILED") {
      if (error.details?.reason === "unauthorized") return t("unauthorized");
      const detail = error.details?.message;
      return typeof detail === "string" && detail ? `${message(error)} ${detail}` : message(error);
    }
    if (error.code === "VALIDATION" && error.field === "query") return t("queryTooShort");
    return message(error);
  };
}

async function call<T>(action: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await action();
  } catch {
    return { ok: false, error: { code: "UNKNOWN" } };
  }
}

function ImportForm({ client, onDone }: { client: ImportClient; onDone: () => void }) {
  const t = useTranslations("clients.lexware");
  const toast = useToast();
  const errorMessage = useLexwareMessage();
  const inputId = useId();
  const [query, setQuery] = useState(client.customerNumber ?? client.name);
  const [results, setResults] = useState<LexwareContactOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [importing, startImport] = useTransition();

  function search(text: string) {
    startSearch(async () => {
      const result = await call(() => searchLexwareContactsAction(text));
      if (result.ok) {
        setResults(result.data);
        setError(null);
      } else {
        setResults(null);
        setError(errorMessage(result.error));
      }
    });
  }

  // The first search runs right away, with the customer number if there is one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => search(query), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(query);
  }

  function take(contact: LexwareContactOption) {
    startImport(async () => {
      const result = await call(() => importLexwareContactAction(client.id, contact.id));
      if (result.ok) {
        toast.show({ message: t("imported", { name: contact.name }) });
        onDone();
      } else {
        setError(errorMessage(result.error));
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-[0.8125rem] font-medium text-text-secondary">
          {t("search")}
        </label>
        <div className="flex gap-2">
          <input
            id={inputId}
            className="field min-w-0 flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
          />
          <Button type="submit" variant="secondary" size="sm" className="h-10" disabled={searching || importing}>
            <Search size={14} aria-hidden="true" />
            {searching ? t("searching") : t("searchButton")}
          </Button>
        </div>
        <p className="text-xs text-text-tertiary">{t("searchHint")}</p>
      </form>

      {error ? (
        <p role="alert" className="text-[0.8125rem] text-warning">
          {error}
        </p>
      ) : null}

      {results && results.length === 0 ? <p className="text-sm text-text-tertiary">{t("none")}</p> : null}
      {results && results.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border" aria-label={t("results")}>
          {results.map((contact) => (
            <li key={contact.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {contact.name}
                  {contact.customerNumber ? <TagPill tone="info">{t("customerNumber", { number: contact.customerNumber })}</TagPill> : null}
                  {contact.id === client.lexwareContactId ? <TagPill tone="success">{t("linked")}</TagPill> : null}
                </span>
                {contact.address ? <span className="whitespace-pre-line text-text-secondary">{contact.address}</span> : null}
                {contact.vatId ? <span className="num text-xs text-text-tertiary">{t("vatId", { vatId: contact.vatId })}</span> : null}
              </div>
              <Button size="sm" variant="secondary" disabled={importing || searching} onClick={() => take(contact)}>
                {importing ? t("importing") : t("take")}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-text-tertiary">{t("takeHint")}</p>
    </div>
  );
}
