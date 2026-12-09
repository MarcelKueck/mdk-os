"use server";

import { runMutation } from "@/lib/actions";
import { resetTemplate, saveTemplate, type TemplateInput, type TemplateRef } from ".";

/** Server actions for the template editor in settings. */

export async function saveTemplateAction(input: TemplateInput) {
  return runMutation(async (ctx) => {
    await saveTemplate(ctx, input);
  });
}

export async function resetTemplateAction(ref: TemplateRef) {
  return runMutation((ctx) => resetTemplate(ctx, ref));
}
