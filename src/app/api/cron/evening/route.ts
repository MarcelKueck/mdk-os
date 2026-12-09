import { handleCron } from "@/lib/cron";

export const dynamic = "force-dynamic";
// Room for the Lexware status checks, like the morning run.
export const maxDuration = 300;

export function GET(request: Request) {
  return handleCron("evening", request);
}

export const POST = GET;
