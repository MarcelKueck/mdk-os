import type { Language } from "@/lib/languages";
import { POSITION_BRICKS, type BrickKey, type InvoiceBrick } from "./constants";

/**
 * The whole kit as plain text in form order: the "copy all" fallback, and
 * the invoice texts the summary email can carry. Each brick gets its label;
 * the bricks of a project are numbered as positions. Empty bricks are left
 * out.
 */
export function kitAsText(
  bricks: InvoiceBrick[],
  language: Language,
  label: (key: BrickKey) => string,
  positionLabel: (index: number) => string,
): string {
  const positions = new Map<string, number>();
  const parts: string[] = [];
  for (const brick of bricks) {
    if (brick.language !== language || !brick.text.trim()) continue;
    let heading = label(brick.key);
    if (brick.projectId && (POSITION_BRICKS as readonly BrickKey[]).includes(brick.key)) {
      if (!positions.has(brick.projectId)) positions.set(brick.projectId, positions.size + 1);
      heading = `${positionLabel(positions.get(brick.projectId)!)} · ${heading}`;
    }
    parts.push(`${heading}\n${brick.text}`);
  }
  return parts.join("\n\n");
}
