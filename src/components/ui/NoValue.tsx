/**
 * Stands in for a value that is not set: an em dash in the body font, so it
 * looks the same in monospace number cells as in text.
 */
export function NoValue() {
  return <span className="font-sans text-text-tertiary">—</span>;
}
