import { z } from "zod";
import { AiError, type AiClient } from "@/lib/ai";
import type { Period } from "@/lib/time-zone";
import { monthLabel } from "./format";

/**
 * Brick 6, the position description, is the only text the AI writes: two to
 * four focus areas of a project's month, in German and English from the same
 * call. The month and the closing sentence come from the template, so the AI
 * never touches dates, hours or amounts.
 */

export type DescriptionInput = {
  period: Period;
  /** The position title, e.g. "Weiterentwicklung KI-Chatbot- und RAG-System". */
  projectTitle: string;
  scopeNote: string | null;
  /** Last month's final text for the project, else the scope note. */
  styleReference: string | null;
  styleNotes: string;
  entries: { description: string; minutes: number }[];
};

export type DescriptionResult = { de: string[]; en: string[] };

export type DescriptionWriter = (input: DescriptionInput) => Promise<DescriptionResult>;

/** All German focus areas together, with their separators. */
export const MAX_DESCRIPTION_LENGTH = 300;
const MAX_FOCUS_LENGTH = 150;

export const descriptionSchema = z.object({
  focusDe: z.array(z.string()).min(1).max(4).describe("Focus areas in formal German, nominal style, most time first"),
  focusEn: z.array(z.string()).min(1).max(4).describe("The same focus areas in English, same order"),
});

const SYSTEM = `You write the description of one position on a monthly invoice of a German freelance software engineer. The position bills the hours of one project for one month. Your text is inserted into a fixed sentence: "Leistungen im <Monat>: <your focus areas>. Abrechnung nach Aufwand gemäß Zeiterfassung."

Return two to four focus areas (one is fine if the entries show only one kind of work):
- focusDe: German, formal, nominal style, e.g. "Konzeption und Umsetzung der Produktsuche". No full sentences, no "ich", no trailing full stop.
- focusEn: the same focus areas in plain professional English, in the same order.
- Order the focus areas by the time spent: the theme with the most minutes first. Group many small entries into themes.
- Mention only work that appears in the time entries. Do not invent features, results, tools or technologies.
- No hours, minutes, amounts, prices or dates: the month is already in the sentence.
- No marketing language, no superlatives, no judgements about quality.
- Each focus area at most ${MAX_FOCUS_LENGTH} characters. All German focus areas joined with ", " at most ${MAX_DESCRIPTION_LENGTH} characters.
- Follow the tone and terms of the scope note and the style reference, but describe this month's work.`;

/** Entries with the same description are merged and sorted by time, so the prompt shows where the hours went. */
export function groupEntries(entries: DescriptionInput["entries"]): { description: string; minutes: number; count: number }[] {
  const groups = new Map<string, { description: string; minutes: number; count: number }>();
  for (const entry of entries) {
    const description = entry.description.trim().replace(/\s+/g, " ");
    if (!description) continue;
    const key = description.toLowerCase();
    const group = groups.get(key) ?? { description, minutes: 0, count: 0 };
    group.minutes += entry.minutes;
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()].toSorted((a, b) => b.minutes - a.minutes || a.description.localeCompare(b.description));
}

export function descriptionPrompt(input: DescriptionInput): { system: string; prompt: string } {
  const grouped = groupEntries(input.entries).slice(0, 300);
  const withoutDescription = input.entries.filter((e) => !e.description.trim()).reduce((sum, e) => sum + e.minutes, 0);
  const lines = [
    `Projekt (Positionstitel): ${input.projectTitle}`,
    `Monat: ${monthLabel(input.period, "de")}`,
    "",
    "Stehende Leistungsbeschreibung:",
    input.scopeNote?.trim() || "(keine)",
    "",
    "Stilreferenz (Text des Vormonats):",
    input.styleReference?.trim() || "(keine)",
  ];
  if (input.styleNotes.trim()) lines.push("", "Zusätzliche Stilhinweise:", input.styleNotes.trim());
  lines.push("", "Zeiteinträge des Monats (Beschreibung: Minuten, Anzahl Einträge):");
  for (const g of grouped) lines.push(`- ${g.description}: ${g.minutes} min, ${g.count}×`);
  if (withoutDescription > 0) lines.push(`- (ohne Beschreibung): ${withoutDescription} min`);
  return { system: SYSTEM, prompt: lines.join("\n") };
}

function clean(items: string[]): string[] {
  return items.map((item) => item.trim().replace(/\s+/g, " ").replace(/[.;,]+$/, "")).filter(Boolean);
}

/** Checks what the schema cannot express. A text that breaks a rule is not stored. */
export function checkDescription(output: z.output<typeof descriptionSchema>): DescriptionResult {
  const de = clean(output.focusDe);
  const en = clean(output.focusEn);
  if (de.length === 0 || de.length !== en.length) throw new AiError("invalid_output", "German and English focus areas differ");
  if ([...de, ...en].some((item) => item.length > MAX_FOCUS_LENGTH)) throw new AiError("invalid_output", "Focus area too long");
  if (de.join(", ").length > MAX_DESCRIPTION_LENGTH) throw new AiError("invalid_output", "Description too long");
  if ([...de, ...en].some((item) => /\d+(?:[.,]\d+)?\s*(?:(?:h|std|stunden?|hours?|eur|euro)\b|€)/i.test(item))) {
    throw new AiError("invalid_output", "Description mentions hours or amounts");
  }
  return { de, en };
}

export function createDescriptionWriter(ai: AiClient): DescriptionWriter {
  return async (input) => {
    if (groupEntries(input.entries).length === 0) throw new AiError("invalid_output", "No entry descriptions to work from");
    const { system, prompt } = descriptionPrompt(input);
    const output = await ai.structured({ system, prompt, schema: descriptionSchema, maxTokens: 16_000 });
    return checkDescription(output);
  };
}
