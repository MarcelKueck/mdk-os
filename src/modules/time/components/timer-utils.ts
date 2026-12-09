"use client";

import { useSyncExternalStore } from "react";
import type { ProjectOption, ProjectOptionGroup } from "@/modules/crm/service";

export function findProject(groups: ProjectOptionGroup[], id: string | null): { project: ProjectOption; group: ProjectOptionGroup } | null {
  if (!id) return null;
  for (const group of groups) {
    const project = group.projects.find((p) => p.id === id);
    if (project) return { project, group };
  }
  return null;
}

// One shared one-second clock for every running display (timer bar, tab title).
let now = Date.now();
let interval: number | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (interval === undefined) {
    now = Date.now();
    interval = window.setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(interval);
      interval = undefined;
    }
  };
}

const idle = () => () => {};

/** The current time, updated every second while `active`. */
export function useNow(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribe : idle,
    () => now,
    () => 0,
  );
}
