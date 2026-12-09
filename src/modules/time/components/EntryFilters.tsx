"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { DateField } from "@/components/ui/DatePicker";
import { Link, useRouter } from "@/i18n/navigation";
import type { ProjectOptionGroup } from "@/modules/crm/service";

export type FilterValues = {
  from?: string;
  to?: string;
  clientId?: string;
  projectId?: string;
  billable?: "yes" | "no";
};

const plausibleDate = (value: string) => /^(19|20)\d{2}-\d{2}-\d{2}$/.test(value);

/**
 * Filters for the entry list: client, project, date range and billable. They
 * live in the URL, so a filtered view can be bookmarked and the CSV export
 * uses exactly the same filter.
 */
export function EntryFilters({
  clients,
  options,
  filter,
  defaultFrom,
}: {
  clients: { id: string; name: string; archived: boolean }[];
  options: ProjectOptionGroup[];
  filter: FilterValues;
  /** The start of the range shown when no start date is set. */
  defaultFrom: string;
}) {
  const t = useTranslations("time.filters");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [from, setFrom] = useState(filter.from ?? defaultFrom);
  const [to, setTo] = useState(filter.to ?? "");
  // A new URL (reset, back button) brings its own dates.
  const [seen, setSeen] = useState({ from: filter.from, to: filter.to, defaultFrom });
  if (seen.from !== filter.from || seen.to !== filter.to || seen.defaultFrom !== defaultFrom) {
    setSeen({ from: filter.from, to: filter.to, defaultFrom });
    setFrom(filter.from ?? defaultFrom);
    setTo(filter.to ?? "");
  }

  function apply(next: FilterValues) {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(next)) if (value) query[key] = value;
    startTransition(() => router.replace({ pathname: "/time", query }, { scroll: false }));
  }

  // Typing a date changes the value several times; apply it once it has settled.
  useEffect(() => {
    const changedFrom = from !== (filter.from ?? defaultFrom) && (from === "" || plausibleDate(from));
    const changedTo = to !== (filter.to ?? "") && (to === "" || plausibleDate(to));
    if (!changedFrom && !changedTo) return;
    const timer = window.setTimeout(() => {
      apply({ ...filter, from: from && from !== defaultFrom ? from : undefined, to: to || undefined });
    }, 600);
    return () => window.clearTimeout(timer);
    // apply and filter only change with the URL, which this effect itself updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const projectGroups = filter.clientId ? options.filter((g) => g.clientId === filter.clientId) : options;
  const active = Boolean(filter.from || filter.to || filter.clientId || filter.projectId || filter.billable);
  const select = "field h-9 py-1 text-sm";

  return (
    <div
      role="search"
      aria-label={t("label")}
      aria-busy={pending}
      className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto_auto_auto_auto]"
    >
      <select
        aria-label={t("client")}
        value={filter.clientId ?? ""}
        onChange={(event) => apply({ ...filter, clientId: event.target.value || undefined, projectId: undefined })}
        className={select}
      >
        <option value="">{t("allClients")}</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <select
        aria-label={t("project")}
        value={filter.projectId ?? ""}
        onChange={(event) => apply({ ...filter, projectId: event.target.value || undefined })}
        className={select}
      >
        <option value="">{t("allProjects")}</option>
        {projectGroups.map((group) => (
          <optgroup key={group.clientId} label={group.clientName}>
            {group.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <label className="flex items-center gap-2 text-[0.8125rem] text-text-tertiary">
        <span className="shrink-0">{t("from")}</span>
        <DateField aria-label={t("from")} value={from} onChange={setFrom} size="sm" className="min-w-0 flex-1 lg:w-[8.75rem] lg:flex-none" />
      </label>
      <label className="flex items-center gap-2 text-[0.8125rem] text-text-tertiary">
        <span className="shrink-0">{t("to")}</span>
        <DateField aria-label={t("to")} value={to} onChange={setTo} min={from || undefined} size="sm" className="min-w-0 flex-1 lg:w-[8.75rem] lg:flex-none" />
      </label>
      <select
        aria-label={t("billable")}
        value={filter.billable ?? ""}
        onChange={(event) => apply({ ...filter, billable: (event.target.value || undefined) as FilterValues["billable"] })}
        className={select}
      >
        <option value="">{t("billableAll")}</option>
        <option value="yes">{t("billableYes")}</option>
        <option value="no">{t("billableNo")}</option>
      </select>
      {active ? (
        <Link href="/time" scroll={false} className="inline-flex h-9 items-center gap-1.5 justify-self-start rounded-full px-3 text-sm text-text-secondary hover:text-text-primary">
          <X size={14} aria-hidden="true" />
          {t("reset")}
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}
