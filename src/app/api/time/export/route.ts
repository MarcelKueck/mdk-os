import type { NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { getSession, isFullyAuthenticated } from "@/lib/auth/session";
import { today } from "@/lib/time-zone";
import { entriesToCsv, entryFilter, listEntries } from "@/modules/time/service";

/**
 * CSV export of the filtered entry list. Takes the same query parameters as
 * the Zeiten page (from, to, clientId, projectId, billable) plus lang for the
 * column names and number format.
 */
export async function GET(request: NextRequest) {
  if (!isFullyAuthenticated(await getSession())) {
    return new Response("Unauthorized", { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const parsed = entryFilter.safeParse({
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    clientId: params.get("clientId") ?? undefined,
    projectId: params.get("projectId") ?? undefined,
    billable: params.get("billable") ?? undefined,
  });
  if (!parsed.success) return new Response("Invalid filter", { status: 400 });

  const lang = params.get("lang") === "en" ? "en" : "de";
  const rows = await listEntries(getDb(), parsed.data);
  const prefix = lang === "de" ? "zeiten" : "time";
  const name = `${prefix}_${parsed.data.from ?? "start"}_${parsed.data.to ?? today()}.csv`;

  return new Response(entriesToCsv(rows, lang), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
