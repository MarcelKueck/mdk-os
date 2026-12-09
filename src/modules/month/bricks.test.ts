import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATES } from "@/lib/templates/defaults";
import { buildBricks, bricksIn, findBrick, freshBricks, invoiceDateFor, salutationText, surnameOf, type BrickInputs } from "./bricks";
import { invoiceTotals } from "./calc";
import type { InvoiceBrick } from "./constants";
import { kitAsText } from "./text";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";

/** RE0005: 4motionsports, August 2026, 21 hours at 80 €. */
function re0005(overrides: Partial<BrickInputs> = {}): BrickInputs {
  return {
    period: "2026-08",
    client: { name: "4motionsports GmbH", customerNumber: "10002", taxCase: "domestic" },
    contact: { name: "Lucas Brunner", salutation: "mr" },
    positions: [
      {
        projectId: PROJECT,
        title: { de: "Weiterentwicklung KI-Chatbot- und RAG-System", en: "Further development of the AI chatbot and RAG system" },
        scopeNote: { de: "Weiterentwicklung des KI-Chatbots", en: "Further development of the AI chatbot" },
        closingNote: {
          de: "Die Leistungen betreffen die Erweiterung des mit Rechnung RE0002 abgeschlossenen Projekts und wurden bisher nicht abgerechnet.",
          en: null,
        },
        quantity: "21.00",
        rate: "80.00",
        vatRatePercent: "19",
      },
    ],
    totals: invoiceTotals([{ net: "1680.00", vatRatePercent: "19" }]),
    invoiceDate: "2026-09-01",
    paymentTermDays: 14,
    unitLabel: { de: "Stunde", en: "hour" },
    templates: DEFAULT_TEMPLATES,
    invoiceNumber: null,
    ...overrides,
  };
}

const text = (bricks: InvoiceBrick[], key: InvoiceBrick["key"], language: "de" | "en" = "de") =>
  bricks.find((b) => b.key === key && b.language === language)?.text;

describe("fresh bricks", () => {
  it("follow the Lexware form with the texts of RE0005", () => {
    const bricks = freshBricks(re0005(), "de");
    expect(bricks.map((b) => b.key)).toEqual([
      "customer",
      "invoiceDate",
      "servicePeriod",
      "introduction",
      "positionTitle",
      "positionDescription",
      "positionQuantity",
      "paymentTerms",
      "closingText",
      "projectNote",
      "controlTotals",
      "emailSubject",
      "emailBody",
    ]);
    expect(text(bricks, "customer")).toBe("4motionsports GmbH, Kundennr. 10002");
    expect(text(bricks, "invoiceDate")).toBe("01.09.2026");
    expect(text(bricks, "servicePeriod")).toBe("01.08.2026 bis 31.08.2026");
    expect(text(bricks, "introduction")).toBe(
      "Vielen Dank für die vertrauensvolle Zusammenarbeit. Für meine im August 2026 erbrachten Leistungen stelle ich Ihnen folgende Positionen in Rechnung:",
    );
    expect(text(bricks, "positionQuantity")).toBe("21 · Stunde · 80,00 · 19 %");
    expect(text(bricks, "paymentTerms")).toBe("Zahlbar innerhalb von 14 Tagen ohne Abzug.");
    expect(text(bricks, "closingText")).toBe(
      "Bitte überweisen Sie den Rechnungsbetrag bis zum 15.09.2026 auf das unten genannte Konto. Bei Rückfragen zur Rechnung melden Sie sich gerne jederzeit.",
    );
    expect(text(bricks, "controlTotals")).toBe("Netto 1.680,00 · USt 319,20 · Brutto 1.999,20");
    expect(text(bricks, "emailSubject")).toBe("Rechnung [Rechnungsnummer] für August 2026");
    expect(text(bricks, "emailBody")).toMatch(/^Sehr geehrter Herr Brunner,\n\nanbei erhalten Sie meine Rechnung \[Rechnungsnummer\]/);
  });

  it("carry the single form values in German format, whatever the language", () => {
    const bricks = freshBricks(re0005(), "en");
    expect(text(bricks, "positionQuantity", "en")).toBe("21 · hour · 80.00 · 19%");
    expect(text(bricks, "invoiceDate", "en")).toBe("1 September 2026");
    expect(text(bricks, "closingText", "en")).toContain("by 15 September 2026");
    expect(bricks.find((b) => b.key === "positionQuantity")!.fields).toEqual([
      { key: "quantity", value: "21" },
      { key: "unit", value: "hour" },
      { key: "unitPrice", value: "80,00" },
      { key: "vatRate", value: "19 %" },
    ]);
    expect(bricks.find((b) => b.key === "servicePeriod")!.fields).toEqual([
      { key: "from", value: "01.08.2026" },
      { key: "to", value: "31.08.2026" },
    ]);
    // No English closing note on the project: no brick.
    expect(bricks.some((b) => b.key === "projectNote")).toBe(false);
  });

  it("add the tax note for clients outside Germany", () => {
    const eu = freshBricks(re0005({ client: { name: "ACME BV", customerNumber: null, taxCase: "eu_reverse_charge" } }), "de");
    expect(text(eu, "taxNote")).toBe("Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge).");
    expect(text(eu, "customer")).toBe("ACME BV");
    const thirdCountry = freshBricks(re0005({ client: { name: "ACME Inc.", customerNumber: null, taxCase: "third_country" } }), "en");
    expect(text(thirdCountry, "taxNote", "en")).toBe("Service not taxable in Germany under Section 3a UStG.");
  });

  it("repeat the position bricks per project and fill the invoice number once known", () => {
    const inputs = re0005({ invoiceNumber: "RE0006" });
    inputs.positions.push({ ...inputs.positions[0]!, projectId: SECOND, title: { de: "Wartung", en: "Maintenance" }, closingNote: { de: null, en: null } });
    const bricks = freshBricks(inputs, "de");
    expect(bricks.filter((b) => b.key === "positionTitle").map((b) => b.text)).toEqual(["Weiterentwicklung KI-Chatbot- und RAG-System", "Wartung"]);
    expect(text(bricks, "emailSubject")).toBe("Rechnung RE0006 für August 2026");
  });

  it("show a dash while a rate is missing", () => {
    const inputs = re0005({ totals: null });
    inputs.positions[0]!.rate = null;
    const bricks = freshBricks(inputs, "de");
    expect(text(bricks, "positionQuantity")).toBe("21 · Stunde · — · 19 %");
    expect(text(bricks, "controlTotals")).toBe("—");
  });
});

describe("stored bricks", () => {
  it("render AI focus areas with the template and keep edited bricks", () => {
    const inputs = re0005();
    const stored: InvoiceBrick[] = [
      { key: "positionDescription", language: "de", projectId: PROJECT, text: "", source: "ai", locked: false, focus: ["Konzeption der Produktsuche", "Anbindung an Shopify"] },
      { key: "introduction", language: "en", text: "Hello.", source: "edited", locked: true, original: { text: "x", source: "fixed" } },
    ];
    const bricks = buildBricks(inputs, stored);
    expect(bricks).toHaveLength(freshBricks(inputs, "de").length + freshBricks(inputs, "en").length);
    const description = findBrick(bricks, { key: "positionDescription", language: "de", projectId: PROJECT })!;
    expect(description.source).toBe("ai");
    expect(description.text).toBe(
      "Leistungen im August 2026: Konzeption der Produktsuche, Anbindung an Shopify. Abrechnung nach Aufwand gemäß Zeiterfassung.",
    );
    // Without an AI text the standing scope note stands in.
    expect(findBrick(bricks, { key: "positionDescription", language: "en", projectId: PROJECT })!.text).toBe("Further development of the AI chatbot");
    expect(text(bricks, "introduction", "en")).toBe("Hello.");
    expect(text(bricks, "introduction", "de")).toMatch(/^Vielen Dank/);
  });

  it("drop the bricks of projects no longer in the month", () => {
    const stored: InvoiceBrick[] = [
      { key: "positionTitle", language: "de", projectId: SECOND, text: "Alt", source: "edited", locked: true },
    ];
    expect(buildBricks(re0005(), stored).some((b) => b.projectId === SECOND)).toBe(false);
  });

  it("copy all as text in form order, with numbered positions", () => {
    const all = kitAsText(bricksIn(buildBricks(re0005(), []), "de"), "de", (key) => key, (n) => `Position ${n}`);
    expect(all.startsWith("customer\n4motionsports GmbH, Kundennr. 10002\n\ninvoiceDate\n01.09.2026")).toBe(true);
    expect(all).toContain("Position 1 · positionQuantity\n21 · Stunde · 80,00 · 19 %");
    expect(all).not.toContain("1 September 2026");
  });
});

describe("helpers", () => {
  it("dates the invoice on the 1st of the following month or the last of the month", () => {
    expect(invoiceDateFor("2026-08", "first_of_next_month")).toBe("2026-09-01");
    expect(invoiceDateFor("2026-12", "first_of_next_month")).toBe("2027-01-01");
    expect(invoiceDateFor("2026-02", "last_of_month")).toBe("2026-02-28");
  });

  it("greets the billing contact by surname", () => {
    expect(salutationText({ name: "Lucas Brunner", salutation: "mr" }, "de")).toBe("Sehr geehrter Herr Brunner");
    expect(salutationText({ name: "Anna Kürschner", salutation: "ms" }, "en")).toBe("Dear Ms Kürschner");
    expect(salutationText({ name: "Team", salutation: "none" }, "de")).toBe("Sehr geehrte Damen und Herren");
    expect(salutationText(null, "en")).toBe("Dear Sir or Madam");
    expect(surnameOf("Ursula von der Leyen")).toBe("von der Leyen");
    expect(surnameOf("Brunner")).toBe("Brunner");
  });
});
