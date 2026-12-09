import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

/**
 * The AI client: the Anthropic SDK behind a small interface. Callers send a
 * system prompt, a prompt and a Zod schema and get back a validated object,
 * or an AiError with a reason. The key stays in ANTHROPIC_API_KEY; the model
 * comes from the settings page, else from AI_MODEL set at deploy.
 *
 * Requests opt into the API's server-side fallback: if the model declines a
 * request for policy reasons, the API retries it on a substitute model in the
 * same call. A request that is still declined ends as "refused".
 */

export type AiErrorReason = "not_configured" | "refused" | "invalid_output" | "rate_limited" | "unavailable" | "failed";

export class AiError extends Error {
  readonly reason: AiErrorReason;
  constructor(reason: AiErrorReason, message?: string, options?: { cause?: unknown }) {
    super(message ?? reason, options);
    this.name = "AiError";
    this.reason = reason;
  }
}

export type StructuredRequest<T> = {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
};

export interface AiClient {
  readonly model: string;
  structured<T>(request: StructuredRequest<T>): Promise<T>;
}

/** True when a key is set. The settings page shows this as "connected". */
export function aiKeyConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/** The model to use: the setting, else AI_MODEL from the environment. Empty when neither is set. */
export function effectiveModel(setting: string): string {
  return setting.trim() || process.env.AI_MODEL?.trim() || "";
}

/** A client for the model, or null when no key or no model is configured. */
export function createAiClient(model: string): AiClient | null {
  if (!aiKeyConfigured() || !model) return null;
  const anthropic = new Anthropic({ timeout: 120_000, maxRetries: 2 });
  return {
    model,
    async structured<T>({ system, prompt, schema, maxTokens = 16_000 }: StructuredRequest<T>): Promise<T> {
      let response;
      try {
        response = await anthropic.beta.messages.parse({
          model,
          max_tokens: maxTokens,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system,
          messages: [{ role: "user", content: prompt }],
          output_config: { format: betaZodOutputFormat(schema) },
        });
      } catch (error) {
        throw toAiError(error);
      }
      if (response.stop_reason === "refusal") throw new AiError("refused");
      if (response.stop_reason === "max_tokens" || response.parsed_output == null) {
        throw new AiError("invalid_output", `No valid output (stop reason ${response.stop_reason})`);
      }
      return response.parsed_output as T;
    },
  };
}

function toAiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AiError("not_configured", error.message, { cause: error });
  }
  if (error instanceof Anthropic.RateLimitError) return new AiError("rate_limited", error.message, { cause: error });
  if (error instanceof Anthropic.NotFoundError || error instanceof Anthropic.BadRequestError) {
    return new AiError("failed", error.message, { cause: error });
  }
  if (error instanceof Anthropic.InternalServerError || error instanceof Anthropic.APIConnectionError) {
    return new AiError("unavailable", error.message, { cause: error });
  }
  if (error instanceof Anthropic.APIError) return new AiError("failed", error.message, { cause: error });
  // The output did not match the schema.
  if (error instanceof Anthropic.AnthropicError) return new AiError("invalid_output", error.message, { cause: error });
  return new AiError("failed", error instanceof Error ? error.message : String(error), { cause: error });
}
