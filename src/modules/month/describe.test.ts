import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AiError, type AiClient, type StructuredRequest } from "@/lib/ai";
import { checkDescription, createDescriptionWriter, descriptionPrompt, groupEntries, type DescriptionInput } from "./describe";

const input: DescriptionInput = {
  period: "2026-08",
  projectTitle: "Weiterentwicklung KI-Chatbot- und RAG-System",
  scopeNote: "Weiterentwicklung des KI-Chatbots",
  styleReference:
    "Weiterentwicklung und Erweiterung des integrierten KI-Chatbot- und RAG-Systems für den Shopify-Onlineshop (Konzeption, Entwicklung, Integration)",
  styleNotes: "",
  entries: [
    { description: "Produktsuche", minutes: 120 },
    { description: "Call mit Lucas", minutes: 30 },
    { description: "produktsuche ", minutes: 180 },
    { description: "", minutes: 15 },
  ],
};

/** An AI client that answers with a fixed output and records the request. */
function fakeAi(output: unknown): AiClient & { requests: StructuredRequest<unknown>[] } {
  const requests: StructuredRequest<unknown>[] = [];
  return {
    model: "test-model",
    requests,
    async structured<T>(request: StructuredRequest<T>): Promise<T> {
      requests.push(request as StructuredRequest<unknown>);
      return request.schema.parse(output);
    },
  };
}

describe("AI description", () => {
  it("groups the entries by description and leads with the most time", () => {
    expect(groupEntries(input.entries)).toEqual([
      { description: "Produktsuche", minutes: 300, count: 2 },
      { description: "Call mit Lucas", minutes: 30, count: 1 },
    ]);
  });

  it("gives the model the entries, the scope note and last month's text, never amounts", () => {
    const { system, prompt } = descriptionPrompt(input);
    expect(prompt).toContain("Monat: August 2026");
    expect(prompt).toContain("- Produktsuche: 300 min, 2×");
    expect(prompt).toContain("- (ohne Beschreibung): 15 min");
    expect(prompt).toContain("Shopify-Onlineshop");
    expect(prompt).not.toMatch(/€|80,00/);
    expect(system).toContain("Mention only work that appears in the time entries");
  });

  it("returns cleaned focus areas in both languages", async () => {
    const ai = fakeAi({ focusDe: ["Konzeption der Produktsuche.", " Abstimmung  mit dem Kunden"], focusEn: ["Design of the product search", "Coordination with the client"] });
    const result = await createDescriptionWriter(ai)(input);
    expect(result).toEqual({
      de: ["Konzeption der Produktsuche", "Abstimmung mit dem Kunden"],
      en: ["Design of the product search", "Coordination with the client"],
    });
    expect(ai.requests).toHaveLength(1);
    expect(ai.requests[0]!.schema).toBeInstanceOf(z.ZodObject);
  });

  it("refuses output that breaks the rules", () => {
    expect(() => checkDescription({ focusDe: ["Entwicklung (12 h)"], focusEn: ["Development (12 h)"] })).toThrow(AiError);
    expect(() => checkDescription({ focusDe: ["Beratung für 80 €"], focusEn: ["Consulting"] })).toThrow(AiError);
    expect(() => checkDescription({ focusDe: ["A", "B"], focusEn: ["A"] })).toThrow(/differ/);
    expect(() => checkDescription({ focusDe: ["x".repeat(151)], focusEn: ["x"] })).toThrow(/too long/);
    expect(checkDescription({ focusDe: ["Shopify 2.0 Hooks"], focusEn: ["Shopify 2.0 hooks"] }).de).toEqual(["Shopify 2.0 Hooks"]);
  });

  it("does not call the model without entry descriptions", async () => {
    const ai = fakeAi({ focusDe: ["x"], focusEn: ["x"] });
    await expect(createDescriptionWriter(ai)({ ...input, entries: [{ description: " ", minutes: 60 }] })).rejects.toThrow(AiError);
    expect(ai.requests).toHaveLength(0);
  });
});
