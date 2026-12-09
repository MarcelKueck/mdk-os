import { describe, expect, it } from "vitest";
import { forPostgresJs } from "./url";

describe("forPostgresJs", () => {
  it("drops channel_binding and keeps the other parameters", () => {
    expect(forPostgresJs("postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require")).toBe(
      "postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require",
    );
    expect(forPostgresJs("postgres://u:p@h/db?channel_binding=prefer&sslmode=require&application_name=mdk")).toBe(
      "postgres://u:p@h/db?sslmode=require&application_name=mdk",
    );
  });

  it("drops the question mark when nothing else is left", () => {
    expect(forPostgresJs("postgres://u:p@h/db?channel_binding=require")).toBe("postgres://u:p@h/db");
  });

  it("returns every other URL exactly as given", () => {
    for (const url of [
      "postgres://mdk:mdk@localhost:5432/mdk_os",
      "postgres://u:p%40ss@h:5432/db?sslmode=require",
      "postgres://u:p@h/db?options=-c%20search_path%3Dpublic",
    ]) {
      expect(forPostgresJs(url)).toBe(url);
    }
  });
});
