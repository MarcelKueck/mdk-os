"use server";

import { runAction, runMutation } from "@/lib/actions";
import { importClockify, previewClockifyImport, type DateOrder, type ImportOptions } from "./clockify";
import {
  continueEntry,
  createEntry,
  deleteEntry,
  duplicateEntry,
  restoreEntry,
  startTimer,
  stopTimer,
  updateEntry,
  type EntryPatch,
  type ManualEntryInput,
  type StartInput,
} from "./service";

/**
 * Server actions for the timer bar, the entry list and the Clockify import.
 * Each checks the session and calls one service function; changes refresh
 * the page, so the list, the totals and the timer bar stay in step.
 */

export async function startTimerAction(input: StartInput) {
  return runMutation(async (ctx) => {
    await startTimer(ctx, input);
  });
}

export async function stopTimerAction() {
  return runMutation(async (ctx) => {
    await stopTimer(ctx);
  });
}

export async function continueEntryAction(id: string) {
  return runMutation(async (ctx) => {
    await continueEntry(ctx, id);
  });
}

export async function createEntryAction(input: ManualEntryInput) {
  return runMutation(async (ctx) => (await createEntry(ctx, input)).id);
}

export async function updateEntryAction(id: string, patch: EntryPatch) {
  return runMutation(async (ctx) => {
    await updateEntry(ctx, id, patch);
  });
}

export async function deleteEntryAction(id: string) {
  return runMutation((ctx) => deleteEntry(ctx, id));
}

export async function restoreEntryAction(id: string) {
  return runMutation(async (ctx) => {
    await restoreEntry(ctx, id);
  });
}

export async function duplicateEntryAction(id: string) {
  return runMutation(async (ctx) => {
    await duplicateEntry(ctx, id);
  });
}

/** Reads the file and proposes a mapping. Changes nothing. */
export async function previewClockifyAction(text: string, dateOrder?: DateOrder) {
  return runAction((ctx) => previewClockifyImport(ctx.db, text, { dateOrder }));
}

export async function importClockifyAction(text: string, options: ImportOptions) {
  return runMutation((ctx) => importClockify(ctx, text, options));
}
