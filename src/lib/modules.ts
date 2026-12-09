import type { LucideIcon } from "lucide-react";
import { Building2, CalendarCheck2, FolderKanban, Settings2, Timer } from "lucide-react";

/**
 * Module registry. Every tool registers its navigation entry here: name (the
 * key in the "nav" message namespace), icon, route and feature flag. The
 * sidebar and the phone's bottom navigation are built from this list, and the
 * localised URL segments (for example /de/zeiten and /en/time) are read from it
 * by src/i18n/routing.ts.
 *
 * Adding a tool: create src/modules/<module>/, add its pages under
 * src/app/[locale]/(app)/<route>/ and add one entry below.
 */

type Locales = "de" | "en";
type Path = `/${string}`;

export type ModuleEntry = {
  /** Navigation id, also the key in the "nav" message namespace. */
  id: string;
  /** Folder under src/modules/ that owns the screen. */
  module: string;
  icon: LucideIcon;
  /** Canonical route the navigation entry opens. */
  href: Path;
  /** Canonical route → localised URL per locale, for every route of the entry. */
  pathnames: Record<Path, Record<Locales, Path>>;
  /** Feature flag. Disabled entries are hidden from navigation. */
  enabled: boolean;
};

export const modules = [
  {
    id: "time",
    module: "time",
    icon: Timer,
    href: "/time",
    pathnames: {
      "/time": { de: "/zeiten", en: "/time" },
      "/time/import": { de: "/zeiten/import", en: "/time/import" },
    },
    enabled: true,
  },
  {
    id: "month",
    module: "month",
    icon: CalendarCheck2,
    href: "/month",
    pathnames: {
      "/month": { de: "/monat", en: "/month" },
      "/month/[period]": { de: "/monat/[period]", en: "/month/[period]" },
    },
    enabled: true,
  },
  {
    id: "clients",
    module: "crm",
    icon: Building2,
    href: "/clients",
    pathnames: {
      "/clients": { de: "/kunden", en: "/clients" },
      "/clients/[id]": { de: "/kunden/[id]", en: "/clients/[id]" },
    },
    enabled: true,
  },
  {
    id: "projects",
    module: "crm",
    icon: FolderKanban,
    href: "/projects",
    pathnames: {
      "/projects": { de: "/projekte", en: "/projects" },
      "/projects/[id]": { de: "/projekte/[id]", en: "/projects/[id]" },
    },
    enabled: true,
  },
  {
    id: "settings",
    module: "settings",
    icon: Settings2,
    href: "/settings",
    pathnames: {
      "/settings": { de: "/einstellungen", en: "/settings" },
      "/settings/texts": { de: "/einstellungen/texte", en: "/settings/texts" },
    },
    enabled: true,
  },
] as const satisfies readonly ModuleEntry[];

export type ModuleId = (typeof modules)[number]["id"];

/** Entries shown in navigation, in registry order. */
export const navigation = modules.filter((m) => m.enabled);

type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (
  x: infer I,
) => void
  ? I
  : never;

type ModulePathnames = UnionToIntersection<(typeof modules)[number]["pathnames"]>;

/** All module routes, merged into one object for next-intl's `pathnames`. */
export const modulePathnames = Object.assign(
  {},
  ...modules.map((m) => m.pathnames),
) as ModulePathnames;
