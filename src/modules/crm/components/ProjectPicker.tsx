"use client";

import { Check, ChevronDown, FolderKanban, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ColorDot } from "@/components/ui/ColorDot";
import type { ProjectOptionGroup } from "../service";

type Item = { kind: "none" } | { kind: "project"; id: string };

type Variant = "field" | "inline" | "bar";

function findSelected(groups: ProjectOptionGroup[], value: string | null) {
  for (const group of groups) {
    const project = group.projects.find((p) => p.id === value);
    if (project) return { project, group };
  }
  return null;
}

/**
 * Project picker grouped by client, with each client's colour dot. Type to
 * filter by project or client name; arrow keys, Enter and Escape work as in
 * a select. Archived projects are hidden unless one is the current value.
 */
export function ProjectPicker({
  groups,
  value,
  onChange,
  label,
  variant = "field",
  disabled = false,
  allowNone = true,
  id,
  className = "",
}: {
  groups: ProjectOptionGroup[];
  value: string | null;
  onChange: (projectId: string | null) => void;
  /** Accessible name, e.g. "Projekt". */
  label: string;
  variant?: Variant;
  disabled?: boolean;
  allowNone?: boolean;
  id?: string;
  className?: string;
}) {
  const t = useTranslations("picker");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState({ up: false, right: false });
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const selected = findSelected(groups, value);
  const q = query.trim().toLocaleLowerCase("de");
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      projects: group.projects.filter(
        (p) =>
          (!p.archived || p.id === value) &&
          (!q || p.name.toLocaleLowerCase("de").includes(q) || group.clientName.toLocaleLowerCase("de").includes(q)),
      ),
    }))
    .filter((group) => group.projects.length > 0);
  const items: Item[] = allowNone && !q ? [{ kind: "none" }] : [];
  for (const group of visibleGroups) for (const p of group.projects) items.push({ kind: "project", id: p.id });
  const indexOf = new Map<string | null, number>(items.map((item, i) => [item.kind === "none" ? null : item.id, i]));

  function openList() {
    if (disabled) return;
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setPlacement({
        up: spaceBelow < 340 && rect.top > spaceBelow,
        right: rect.left + 300 > window.innerWidth,
      });
    }
    setQuery("");
    setActive(Math.max(0, allowNone ? (value === null ? 0 : (indexOf.get(value) ?? 0)) : (indexOf.get(value) ?? 0)));
    setOpen(true);
  }

  function close({ focusButton = true } = {}) {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }

  function choose(item: Item | undefined) {
    if (!item) return;
    const next = item.kind === "none" ? null : item.id;
    close();
    if (next !== value) onChange(next);
  }

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // optionId only depends on baseId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(items[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close({ focusButton: false });
    }
  }

  const currentName = selected ? `${selected.project.name} · ${selected.group.clientName}` : t("noProject");

  const trigger = {
    field:
      "field flex h-10 items-center gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60",
    inline:
      "inline-field flex h-8 max-w-full items-center gap-2 text-left text-sm disabled:cursor-not-allowed hover:border-border-strong",
    bar: "flex h-9 max-w-full items-center gap-2 rounded-full border border-transparent px-3 text-left text-sm transition-colors hover:border-border-strong focus-visible:border-text-secondary disabled:cursor-not-allowed disabled:opacity-60",
  }[variant];

  return (
    <div ref={wrapperRef} className={`relative min-w-0 ${className}`}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${currentName}`}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openList();
          }
        }}
        className={`${trigger} w-full`}
      >
        {selected ? (
          <>
            <ColorDot color={selected.project.color} />
            <span className="min-w-0 truncate">
              <span className={variant === "inline" ? "text-text-primary" : ""}>{selected.project.name}</span>
              <span className={`text-text-tertiary ${variant === "bar" ? "hidden lg:inline" : ""}`}> · {selected.group.clientName}</span>
            </span>
          </>
        ) : (
          <>
            {variant === "bar" ? <FolderKanban size={15} aria-hidden="true" className="shrink-0 text-text-tertiary" /> : null}
            <span className="truncate text-text-tertiary">{variant === "field" ? t("choose") : t("noProject")}</span>
          </>
        )}
        {variant === "field" ? <ChevronDown size={16} aria-hidden="true" className="ml-auto shrink-0 text-text-tertiary" /> : null}
      </button>

      {open ? (
        <div
          className={`absolute z-50 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border-strong bg-bg-elevated shadow-2xl shadow-black/50 ${
            placement.up ? "bottom-full mb-1" : "top-full mt-1"
          } ${placement.right ? "right-0" : "left-0"}`}
        >
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search size={15} aria-hidden="true" className="shrink-0 text-text-tertiary" />
            <input
              ref={searchRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={items.length > 0 ? optionId(active) : undefined}
              aria-label={t("search")}
              placeholder={t("search")}
              value={query}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onSearchKeyDown}
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-text-tertiary"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
            {items[0]?.kind === "none" ? (
              <Option
                id={optionId(0)}
                active={active === 0}
                selected={value === null}
                onHover={() => setActive(0)}
                onChoose={() => choose(items[0])}
              >
                <span className="text-text-secondary">{t("noProject")}</span>
              </Option>
            ) : null}
            {visibleGroups.map((group) => {
              const headingId = `${baseId}-group-${group.clientId}`;
              return (
                <li key={group.clientId} role="presentation">
                  <div id={headingId} className="mono-label flex items-center gap-2 px-3 pb-1 pt-2.5 text-text-tertiary">
                    <ColorDot color={group.clientColor} className="h-2 w-2" />
                    <span className="truncate">{group.clientName}</span>
                  </div>
                  <ul role="group" aria-labelledby={headingId}>
                    {group.projects.map((project) => {
                      const index = indexOf.get(project.id) ?? -1;
                      return (
                        <Option
                          key={project.id}
                          id={optionId(index)}
                          active={active === index}
                          selected={value === project.id}
                          onHover={() => setActive(index)}
                          onChoose={() => choose(items[index])}
                        >
                          <ColorDot color={project.color} />
                          <span className="truncate">{project.name}</span>
                          {project.archived ? <span className="text-xs text-text-tertiary">({t("archived")})</span> : null}
                        </Option>
                      );
                    })}
                  </ul>
                </li>
              );
            })}
            {items.length === 0 ? <li className="px-3 py-3 text-sm text-text-tertiary">{t("empty")}</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Option({
  id,
  active,
  selected,
  onHover,
  onChoose,
  children,
}: {
  id: string;
  active: boolean;
  selected: boolean;
  onHover: () => void;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      // Keep focus in the search field while clicking.
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={onHover}
      onClick={onChoose}
      className={`mx-1 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${
        active ? "bg-bg-tertiary text-text-primary" : "text-text-secondary"
      }`}
    >
      {children}
      {selected ? <Check size={14} aria-hidden="true" className="ml-auto shrink-0 text-text-primary" /> : null}
    </li>
  );
}
