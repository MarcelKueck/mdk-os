import { describe, expect, it } from "vitest";
import de from "./de.json";
import en from "./en.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else flatten(value, path, out);
  }
  return out;
}

/** Top-level ICU arguments such as {created} or {count, plural, …}. Throws on unbalanced braces. */
function icuArguments(message: string): string[] {
  const names: string[] = [];
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    const ch = message[i];
    if (ch === "{") {
      if (depth === 0) {
        const match = /^\{\s*(\w+)\s*[,}]/.exec(message.slice(i));
        if (match?.[1]) names.push(match[1]);
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth < 0) throw new Error(`Unbalanced braces in "${message}"`);
    }
  }
  if (depth !== 0) throw new Error(`Unbalanced braces in "${message}"`);
  return names.sort();
}

const german = flatten(de);
const english = flatten(en);

describe("messages", () => {
  it("have the same keys in German and English", () => {
    expect([...english.keys()].sort()).toEqual([...german.keys()].sort());
  });

  it("are never empty", () => {
    for (const [key, value] of [...german, ...english]) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it("use the same placeholders in both languages", () => {
    for (const [key, value] of german) {
      expect(icuArguments(english.get(key) ?? ""), key).toEqual(icuArguments(value));
    }
  });
});
