"use client";

import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { TagPill } from "@/components/ui/TagPill";
import { useRunAction } from "@/components/ui/use-action";
import { LANGUAGES, type Language } from "@/lib/languages";
import { resetTemplateAction, saveTemplateAction } from "@/lib/templates/actions";
import { DEFAULT_TEMPLATES, TEMPLATE_KEYS, TEMPLATE_PLACEHOLDERS, type TemplateKey } from "@/lib/templates/defaults";

export type TemplateRow = {
  id: string;
  key: TemplateKey;
  language: Language;
  body: string;
  clientId: string | null;
  projectId: string | null;
};

export type ScopeChoice = { id: string; kind: "client" | "project"; label: string };

type Scope = { clientId?: string | null; projectId?: string | null };

/** One text in one language: edit, save, and go back to the broader text. */
export function TemplateText({
  templateKey,
  language,
  scope,
  stored,
  fallback,
  removeLabel,
}: {
  templateKey: TemplateKey;
  language: Language;
  scope: Scope;
  /** The stored text for this scope, if any. */
  stored: string | null;
  /** What applies without it: the default, or for an override the global text. */
  fallback: string;
  removeLabel: string;
}) {
  const t = useTranslations("templates");
  const te = useTranslations("enums");
  const run = useRunAction();
  const id = useId();
  const [text, setText] = useState(stored ?? fallback);
  const [pending, startTransition] = useTransition();
  const saved = stored ?? fallback;
  const dirty = text.trim() !== saved.trim();

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[0.8125rem] font-medium text-text-secondary">
          {te(`language.${language}`)}
        </label>
        {stored !== null ? <TagPill tone="info">{t("custom")}</TagPill> : <TagPill>{t("standard")}</TagPill>}
      </div>
      <textarea
        id={id}
        className="field min-h-0 py-2 text-sm leading-relaxed"
        rows={Math.min(10, Math.max(3, text.split("\n").length + Math.ceil(text.length / 70)))}
        maxLength={5000}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={!dirty || !text.trim() || pending}
          onClick={() =>
            startTransition(async () => {
              await run(saveTemplateAction({ key: templateKey, language, body: text, ...scope }), { success: t("saved") });
            })
          }
        >
          {pending ? t("saving") : t("save")}
        </Button>
        {dirty ? (
          <Button size="sm" variant="ghost" onClick={() => setText(saved)}>
            {t("discard")}
          </Button>
        ) : null}
        {stored !== null ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                if (await run(resetTemplateAction({ key: templateKey, language, ...scope }), { success: t("removed") })) setText(fallback);
              })
            }
          >
            <RotateCcw size={14} aria-hidden="true" />
            {removeLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The global texts, one block per template with German and English side by side. */
export function GlobalTemplates({ rows }: { rows: TemplateRow[] }) {
  const t = useTranslations("templates");
  const global = rows.filter((r) => !r.clientId && !r.projectId);
  return (
    <div className="flex flex-col divide-y divide-border">
      {TEMPLATE_KEYS.map((key) => (
        <section key={key} aria-labelledby={`template-${key}`} className="flex flex-col gap-3 px-5 py-4">
          <div className="flex flex-col gap-1">
            <h3 id={`template-${key}`} className="font-semibold">
              {t(`keys.${key}.title`)}
            </h3>
            <p className="text-[0.8125rem] text-text-tertiary">{t(`keys.${key}.hint`)}</p>
            {TEMPLATE_PLACEHOLDERS[key].length > 0 ? (
              <p className="text-xs text-text-tertiary">
                {t("placeholders")}{" "}
                {TEMPLATE_PLACEHOLDERS[key].map((p) => (
                  <code key={p} className="mr-1.5 rounded bg-bg-tertiary px-1 py-0.5 font-mono text-[0.6875rem] text-text-secondary">
                    {`{${p}}`}
                  </code>
                ))}
              </p>
            ) : null}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {LANGUAGES.map((language) => {
              const stored = global.find((r) => r.key === key && r.language === language)?.body ?? null;
              return (
                <TemplateText
                  key={`${language}:${stored ?? ""}`}
                  templateKey={key}
                  language={language}
                  scope={{}}
                  stored={stored}
                  fallback={DEFAULT_TEMPLATES[key][language]}
                  removeLabel={t("restoreDefault")}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Texts a client or project overrides, and a form to add one. */
export function TemplateOverrides({ rows, scopes }: { rows: TemplateRow[]; scopes: ScopeChoice[] }) {
  const t = useTranslations("templates");
  const te = useTranslations("enums");
  const overrides = rows.filter((r) => r.clientId || r.projectId);
  const global = rows.filter((r) => !r.clientId && !r.projectId);
  const globalText = (key: TemplateKey, language: Language) =>
    global.find((r) => r.key === key && r.language === language)?.body ?? DEFAULT_TEMPLATES[key][language];
  const scopeLabel = (row: TemplateRow) =>
    scopes.find((s) => s.id === (row.projectId ?? row.clientId))?.label ?? t("overrides.unknown");

  return (
    <div className="flex flex-col divide-y divide-border">
      {overrides.length === 0 ? <p className="px-5 py-4 text-sm text-text-tertiary">{t("overrides.empty")}</p> : null}
      {overrides
        .toSorted((a, b) => scopeLabel(a).localeCompare(scopeLabel(b)) || a.key.localeCompare(b.key) || a.language.localeCompare(b.language))
        .map((row) => (
          <section key={row.id} className="flex flex-col gap-2 px-5 py-4">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{scopeLabel(row)}</span>
              <span className="text-text-tertiary">·</span>
              <span>{t(`keys.${row.key}.title`)}</span>
              <TagPill>{te(`language.${row.language}`)}</TagPill>
            </p>
            <TemplateText
              key={`${row.id}:${row.body}`}
              templateKey={row.key}
              language={row.language}
              scope={{ clientId: row.clientId, projectId: row.projectId }}
              stored={row.body}
              fallback={globalText(row.key, row.language)}
              removeLabel={t("overrides.remove")}
            />
          </section>
        ))}
      <NewOverride scopes={scopes} globalText={globalText} />
    </div>
  );
}

function NewOverride({
  scopes,
  globalText,
}: {
  scopes: ScopeChoice[];
  globalText: (key: TemplateKey, language: Language) => string;
}) {
  const t = useTranslations("templates");
  const te = useTranslations("enums");
  const run = useRunAction();
  const ids = { scope: useId(), key: useId(), language: useId(), body: useId() };
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState(scopes[0]?.id ?? "");
  const [key, setKey] = useState<TemplateKey>("introduction");
  const [language, setLanguage] = useState<Language>("de");
  const [body, setBody] = useState(() => globalText("introduction", "de"));
  const [pending, startTransition] = useTransition();
  const clientScopes = scopes.filter((s) => s.kind === "client");
  const projectScopes = scopes.filter((s) => s.kind === "project");

  if (!open) {
    return (
      <div className="px-5 py-3">
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} disabled={scopes.length === 0}>
          <Plus size={14} aria-hidden="true" />
          {t("overrides.add")}
        </Button>
      </div>
    );
  }

  const choose = (nextKey: TemplateKey, nextLanguage: Language) => {
    setKey(nextKey);
    setLanguage(nextLanguage);
    setBody(globalText(nextKey, nextLanguage));
  };

  return (
    <form
      className="flex flex-col gap-3 px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        const choice = scopes.find((s) => s.id === scope);
        if (!choice) return;
        startTransition(async () => {
          const result = await run(
            saveTemplateAction({
              key,
              language,
              body,
              clientId: choice.kind === "client" ? choice.id : null,
              projectId: choice.kind === "project" ? choice.id : null,
            }),
            { success: t("saved") },
          );
          if (result) setOpen(false);
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("overrides.scope")} htmlFor={ids.scope}>
          <select id={ids.scope} className="field h-10" value={scope} onChange={(event) => setScope(event.target.value)}>
            <optgroup label={t("overrides.clients")}>
              {clientScopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("overrides.projects")}>
              {projectScopes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
        <Field label={t("overrides.text")} htmlFor={ids.key}>
          <select
            id={ids.key}
            className="field h-10"
            value={key}
            onChange={(event) => choose(event.target.value as TemplateKey, language)}
          >
            {TEMPLATE_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`keys.${k}.title`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("overrides.language")} htmlFor={ids.language}>
          <select
            id={ids.language}
            className="field h-10"
            value={language}
            onChange={(event) => choose(key, event.target.value as Language)}
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {te(`language.${l}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={t("overrides.body")} htmlFor={ids.body}>
        <textarea
          id={ids.body}
          className="field min-h-0 py-2 text-sm leading-relaxed"
          rows={4}
          maxLength={5000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="secondary" disabled={pending || !body.trim() || !scope}>
          {pending ? t("saving") : t("overrides.create")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          <Trash2 size={14} aria-hidden="true" />
          {t("discard")}
        </Button>
      </div>
    </form>
  );
}
