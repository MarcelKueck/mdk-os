"use server";

import { runAction, runMutation } from "@/lib/actions";
import { appBaseUrl } from "@/lib/email";
import { createLexwareClient } from "@/lib/lexware";
import { createMailer } from "@/lib/mailer";
import { createLexwareDraft, syncLexwareInvoice, unlinkLexwareDraft } from "./lexware";
import { sendTestSummary } from "./month-end";
import {
  deleteKit,
  generateKit,
  generateMissingKits,
  markKitInvoiced,
  resetBrick,
  setKitLanguage,
  unlockKit,
  updateBrick,
  writeProjectDescription,
  type BrickRefInput,
} from "./service";

/**
 * Server actions for the month page. Each one checks the session, calls one
 * service function (which validates the input) and refreshes the page.
 */

export async function generateKitAction(clientId: string, period: string) {
  return runMutation(async (ctx) => (await generateKit(ctx, clientId, period)).ai);
}

export async function generateMissingKitsAction(period: string) {
  return runMutation(async (ctx) => {
    const result = await generateMissingKits(ctx, period);
    return {
      generated: result.generated.length,
      aiFailed: result.generated.reduce((sum, g) => sum + g.ai.failed, 0),
      aiSkipped: result.generated.find((g) => g.ai.skipped)?.ai.skipped ?? null,
      missingRate: result.skipped.filter((s) => s.reason === "missingRate").map((s) => s.clientName),
    };
  });
}

export async function writeDescriptionAction(kitId: string, projectId: string) {
  return runMutation((ctx) => writeProjectDescription(ctx, kitId, projectId));
}

export async function updateBrickAction(kitId: string, ref: BrickRefInput, text: string) {
  return runMutation((ctx) => updateBrick(ctx, kitId, ref, text));
}

export async function resetBrickAction(kitId: string, ref: BrickRefInput) {
  return runMutation((ctx) => resetBrick(ctx, kitId, ref));
}

export async function setKitLanguageAction(kitId: string, language: string) {
  return runMutation((ctx) => setKitLanguage(ctx, kitId, language));
}

export async function markKitInvoicedAction(kitId: string, invoiceNumber: string) {
  return runMutation((ctx) => markKitInvoiced(ctx, kitId, invoiceNumber));
}

export async function unlockKitAction(kitId: string) {
  return runMutation((ctx) => unlockKit(ctx, kitId));
}

export async function deleteKitAction(kitId: string) {
  return runMutation((ctx) => deleteKit(ctx, kitId));
}

/** Sends the kit to Lexware Office as a draft invoice. */
export async function createLexwareDraftAction(kitId: string) {
  return runMutation((ctx) => createLexwareDraft(ctx, kitId, { lexware: createLexwareClient() }));
}

/** Fetches the status of the kit's Lexware invoice now instead of at the next cron run. */
export async function syncLexwareInvoiceAction(kitId: string) {
  return runMutation((ctx) => syncLexwareInvoice(ctx, kitId, { lexware: createLexwareClient() }));
}

export async function unlinkLexwareDraftAction(kitId: string) {
  return runMutation((ctx) => unlinkLexwareDraft(ctx, kitId));
}

/** From the settings: sends last month's summary to the recipient, marked as a test. */
export async function sendTestSummaryAction() {
  return runAction((ctx) => sendTestSummary(ctx, { mailer: createMailer(), baseUrl: appBaseUrl() }));
}
