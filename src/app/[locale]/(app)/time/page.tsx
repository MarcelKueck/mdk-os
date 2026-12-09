import type { Metadata } from "next";
import { Download, Timer, Upload } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { getDb } from "@/db/client";
import { Link } from "@/i18n/navigation";
import { localeFrom, type LocaleParams } from "@/i18n/locale";
import { requirePageSession } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { addDays, startOfWeek, today } from "@/lib/time-zone";
import { listClients, projectOptions } from "@/modules/crm/service";
import { EntryFilters, type FilterValues } from "@/modules/time/components/EntryFilters";
import { EntryList } from "@/modules/time/components/EntryList";
import { ManualEntryButton } from "@/modules/time/components/ManualEntryButton";
import { formatDuration } from "@/modules/time/duration";
import { entryFilter, findOverlaps, groupByWeek, listEntries } from "@/modules/time/service";

type Props = LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const locale = await localeFrom(params);
  const t = await getTranslations({ locale, namespace: "time" });
  return { title: t("metaTitle") };
}

const single = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

export default async function TimePage({ params, searchParams }: Props) {
  const locale = await localeFrom(params);
  await requirePageSession();
  const t = await getTranslations("time");
  const raw = await searchParams;
  const parsed = entryFilter.safeParse({
    from: single(raw.from),
    to: single(raw.to),
    clientId: single(raw.clientId),
    projectId: single(raw.projectId),
    billable: single(raw.billable),
  });
  const filter: FilterValues = parsed.success ? parsed.data : {};

  const db = getDb();
  const weekStartsOn = await getSetting(db, "timer.weekStartsOn");
  // Without a start date the list shows the current week and the three before it.
  const defaultFrom = addDays(startOfWeek(filter.to ?? today(), weekStartsOn), -21);
  const effective = { ...filter, from: filter.from ?? defaultFrom };
  const entries = await listEntries(db, effective);
  const [options, clients] = await Promise.all([
    projectOptions(db, { include: [...new Set(entries.map((e) => e.projectId)), filter.projectId ?? null] }),
    listClients(db, { includeArchived: true }),
  ]);

  const total = entries.reduce((sum, e) => sum + (e.durationMinutes ?? 0), 0);
  const billable = entries.reduce((sum, e) => sum + (e.billable ? (e.durationMinutes ?? 0) : 0), 0);
  const filtered = Boolean(filter.clientId || filter.projectId || filter.billable || filter.from || filter.to);

  const exportQuery = new URLSearchParams({ lang: locale });
  for (const [key, value] of Object.entries(effective)) if (value) exportQuery.set(key, value);
  const olderQuery: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...filter, from: addDays(effective.from, -28) })) if (value) olderQuery[key] = value;

  return (
    <>
      <PageHeader
        label={t("label")}
        title={t("title")}
        actions={
          <>
            <Link href="/time/import" className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-[0.8125rem] font-semibold text-text-secondary hover:text-text-primary">
              <Upload size={14} aria-hidden="true" />
              {t("import")}
            </Link>
            <a
              href={`/api/time/export?${exportQuery.toString()}`}
              download
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-[0.8125rem] font-semibold text-text-secondary hover:text-text-primary"
            >
              <Download size={14} aria-hidden="true" />
              {t("export")}
            </a>
            <ManualEntryButton />
          </>
        }
      />
      <EntryFilters
        clients={clients.filter((c) => !c.archived || c.id === filter.clientId)}
        options={options}
        filter={filter}
        defaultFrom={defaultFrom}
      />
      {entries.length === 0 ? (
        <EmptyState
          icon={<Timer size={28} />}
          title={filtered ? t("emptyFilteredTitle") : t("emptyTitle")}
          body={filtered ? t("emptyFilteredBody") : t("emptyBody")}
          action={
            <Link href={{ pathname: "/time", query: olderQuery }} scroll={false} className="text-link text-sm">
              {t("list.older")}
            </Link>
          }
        />
      ) : (
        <>
          <p className="mb-4 px-1 text-[0.8125rem] text-text-tertiary">
            {t("list.summary", { count: entries.length })}
            {" · "}
            <span className="num text-text-secondary">{formatDuration(total)} h</span>
            {" · "}
            {t("list.billableTotal")} <span className="num text-text-secondary">{formatDuration(billable)} h</span>
          </p>
          <EntryList
            weeks={groupByWeek(entries, weekStartsOn)}
            overlaps={[...findOverlaps(entries)]}
            options={options}
            weekStartsOn={weekStartsOn}
          />
          <div className="mt-6 flex justify-center">
            <Link
              href={{ pathname: "/time", query: olderQuery }}
              scroll={false}
              className="inline-flex h-9 items-center rounded-full border border-border-strong px-4 text-sm text-text-secondary transition-colors hover:border-text-secondary hover:text-text-primary"
            >
              {t("list.older")}
            </Link>
          </div>
        </>
      )}
    </>
  );
}
