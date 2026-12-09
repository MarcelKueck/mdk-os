import { handleCron } from "@/lib/cron";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleCron("evening", request);
}

export const POST = GET;
