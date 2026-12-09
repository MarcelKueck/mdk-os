"use client";

import { Pipette } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { COLOR_NAMES, COLOR_PRESETS } from "../colors";

const isPreset = (value: string): value is (typeof COLOR_PRESETS)[number] =>
  (COLOR_PRESETS as readonly string[]).includes(value);

/**
 * Colour choice: the presets as a radio group, plus a free colour. For
 * projects, `inheritColor` adds "same as client", which stores no colour.
 */
export function ColorField({
  name,
  defaultValue,
  inheritColor,
}: {
  name: string;
  defaultValue: string | null;
  inheritColor?: string;
}) {
  const t = useTranslations("colors");
  const [value, setValue] = useState(defaultValue ?? "");
  const group = useId();
  const custom = value !== "" && !isPreset(value);

  return (
    <fieldset>
      <legend className="mb-1.5 text-[0.8125rem] font-medium text-text-secondary">{t("label")}</legend>
      <input type="hidden" name={name} value={value} />
      <div className="flex flex-wrap items-center gap-2">
        {inheritColor !== undefined ? (
          <Swatch group={group} color={inheritColor} label={t("inherit")} checked={value === ""} onSelect={() => setValue("")} inherit />
        ) : null}
        {COLOR_PRESETS.map((color) => (
          <Swatch key={color} group={group} color={color} label={t(COLOR_NAMES[color])} checked={value === color} onSelect={() => setValue(color)} />
        ))}
        <label
          title={t("custom")}
          className={`relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border-strong text-text-tertiary transition-colors hover:text-text-primary ${
            custom ? "ring-2 ring-text-primary ring-offset-2 ring-offset-bg-secondary" : ""
          }`}
          style={custom ? { backgroundColor: value } : undefined}
        >
          {custom ? null : <Pipette size={13} aria-hidden="true" />}
          <input
            type="color"
            aria-label={t("custom")}
            value={custom ? value : "#5b7bd5"}
            onChange={(event) => setValue(event.target.value.toLowerCase())}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </fieldset>
  );
}

function Swatch({
  group,
  color,
  label,
  checked,
  onSelect,
  inherit = false,
}: {
  group: string;
  color: string;
  label: string;
  checked: boolean;
  onSelect: () => void;
  inherit?: boolean;
}) {
  return (
    <label title={label} className="relative inline-flex cursor-pointer">
      <input type="radio" name={group} aria-label={label} checked={checked} onChange={onSelect} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`h-7 w-7 rounded-full transition-shadow peer-checked:ring-2 peer-checked:ring-text-primary peer-checked:ring-offset-2 peer-checked:ring-offset-bg-secondary peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-text-primary ${
          inherit ? "border-2 border-dashed border-text-tertiary" : ""
        }`}
        style={inherit ? { backgroundColor: `color-mix(in srgb, ${color} 45%, transparent)` } : { backgroundColor: color }}
      />
    </label>
  );
}
