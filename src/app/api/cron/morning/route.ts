import { handleCron } from "@/lib/cron";

export const dynamic = "force-dynamic";
// The month-end job writes the AI descriptions of every new invoice kit.
export const maxDuration = 300;

export function GET(request: Request) {
  return handleCron("morning", request);
}

export const POST = GET;
