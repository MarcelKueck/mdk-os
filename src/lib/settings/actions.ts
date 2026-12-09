"use server";

import { runAction, runMutation, type ActionResult } from "@/lib/actions";
import { LANGUAGES, type Language } from "@/lib/languages";
import { createLexwareClient, lexwareFailure, requireLexware } from "@/lib/lexware";
import { ServiceError } from "@/lib/service";
import { parseSettingsForm, updateSettings, type SettingKey } from "./index";

/** Saves the settings a form shows. `keys` lists them, so unticked boxes count as off. */
export async function saveSettingsAction(keys: string[], form: Record<string, string>): Promise<ActionResult<SettingKey[]>> {
  return runMutation((ctx) => updateSettings(ctx, parseSettingsForm(keys, form)));
}

/** Remembers the language of the interface, so emails use it too. */
export async function saveInterfaceLanguageAction(language: Language): Promise<ActionResult<SettingKey[]>> {
  return runAction(async (ctx) => {
    if (!LANGUAGES.includes(language)) throw new ServiceError("VALIDATION");
    return updateSettings(ctx, { "language.interface": language });
  });
}

/** Asks Lexware who the key belongs to, so the setup can be checked from the settings page. */
export async function checkLexwareAction(): Promise<ActionResult<{ companyName: string | null }>> {
  return runAction(async () => {
    const lexware = requireLexware(createLexwareClient());
    try {
      const profile = await lexware.profile();
      return { companyName: profile.companyName?.trim() || null };
    } catch (error) {
      throw lexwareFailure(error);
    }
  });
}
