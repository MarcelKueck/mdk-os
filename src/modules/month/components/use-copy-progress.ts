"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * Which values of a kit were copied, kept in the browser so the check marks
 * survive a reload while Marcel works through the Lexware form.
 */

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, ids: Set<string>) {
  try {
    if (ids.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, [...ids].join("\n"));
  } catch {
    // Private mode or full storage: the marks last until the page reloads.
  }
  for (const listener of listeners) listener();
}

export function useCopyProgress(kitId: string) {
  const key = `mdk-os:kit-copied:${kitId}`;
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => "",
  );
  const copied = useMemo(() => new Set(raw ? raw.split("\n") : []), [raw]);
  const mark = useCallback(
    (id: string) => {
      const next = new Set(read(key) ? read(key).split("\n") : []);
      next.add(id);
      write(key, next);
    },
    [key],
  );
  const reset = useCallback(() => write(key, new Set()), [key]);
  return { copied, mark, reset };
}

/** Copies text to the clipboard. False when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
