import "server-only";
import { aiKeyConfigured, effectiveModel } from "@/lib/ai";
import { mailTransport, type MailTransport } from "@/lib/mailer";
import type { Settings } from "@/lib/settings";

/**
 * Connection status for the settings page. Keys stay in the server
 * environment; the page only learns whether each one is set, which model the
 * AI uses and how email goes out.
 */
export type ConnectionStatus = {
  lexware: { connected: boolean };
  claude: { connected: boolean; keySet: boolean; model: string; modelFrom: "settings" | "environment" | null };
  email: { connected: boolean; transport: MailTransport | null; from: string | null };
};

export function connectionStatus(settings: Settings, env: Record<string, string | undefined> = process.env): ConnectionStatus {
  const model = effectiveModel(settings["ai.model"]);
  const keySet = aiKeyConfigured();
  const transport = mailTransport(env);
  return {
    lexware: { connected: Boolean(env.LEXWARE_API_KEY?.trim()) },
    claude: {
      connected: keySet && Boolean(model),
      keySet,
      model,
      modelFrom: settings["ai.model"].trim() ? "settings" : model ? "environment" : null,
    },
    email: {
      connected: transport !== null,
      transport,
      from: transport ? (env.MAIL_FROM?.trim() || env.SMTP_USER?.trim() || null) : null,
    },
  };
}
