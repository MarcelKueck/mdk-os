import { describe, expect, it } from "vitest";
import { authErrorKey, safeNextPath } from "./auth-errors";

describe("safeNextPath", () => {
  const fallback = "/de/zeiten";

  it.each([
    ["/de/kunden", "/de/kunden"],
    ["/en/time?from=2026-12-01#today", "/en/time?from=2026-12-01#today"],
  ])("keeps the same-site path %s", (value, expected) => {
    expect(safeNextPath(value, fallback)).toBe(expected);
  });

  it.each([
    undefined,
    "",
    "de/kunden",
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
  ])("falls back for %j", (value) => {
    expect(safeNextPath(value, fallback)).toBe(fallback);
  });

  it("uses the first of repeated parameters", () => {
    expect(safeNextPath(["/de/projekte", "//evil.example"], fallback)).toBe("/de/projekte");
  });
});

describe("authErrorKey", () => {
  it("maps Better Auth codes and our hook messages", () => {
    expect(authErrorKey({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 })).toBe("INVALID_EMAIL_OR_PASSWORD");
    expect(authErrorKey({ message: "SIGN_UP_CLOSED", status: 403 })).toBe("SIGN_UP_CLOSED");
  });

  it("treats status 429 as rate limiting", () => {
    expect(authErrorKey({ status: 429 })).toBe("TOO_MANY_REQUESTS");
  });

  it("falls back to a generic message", () => {
    expect(authErrorKey({ code: "SOMETHING_NEW", status: 500 })).toBe("generic");
    expect(authErrorKey(null)).toBe("generic");
  });
});
