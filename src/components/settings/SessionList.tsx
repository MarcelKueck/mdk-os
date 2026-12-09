"use client";

import { Laptop } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TagPill } from "@/components/ui/TagPill";
import { authClient } from "@/lib/auth/client";

export type SessionRow = {
  token: string;
  device: string | null;
  ipAddress: string | null;
  created: string;
  expires: string;
  current: boolean;
};

export function SessionList({ sessions }: { sessions: SessionRow[] }) {
  const t = useTranslations("settings.sessions");
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);

  async function revoke(token: string) {
    setPending(token);
    await authClient.revokeSession({ token });
    setPending(null);
    router.refresh();
  }

  async function revokeOthers() {
    setPending("others");
    await authClient.revokeOtherSessions();
    setPending(null);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-border">
        {sessions.map((s) => (
          <li key={s.token} className="flex items-center justify-between gap-3 py-3 first:pt-0">
            <div className="flex min-w-0 items-start gap-3">
              <Laptop size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-text-tertiary" />
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{s.device ?? t("unknownDevice")}</span>
                  {s.current ? <TagPill tone="info">{t("current")}</TagPill> : null}
                </p>
                <p className="truncate text-xs text-text-tertiary">
                  {t("lastActive", { created: s.created, expires: s.expires })}
                  {s.ipAddress ? ` · ${s.ipAddress}` : ""}
                </p>
              </div>
            </div>
            {s.current ? null : (
              <Button variant="ghost" size="sm" onClick={() => revoke(s.token)} disabled={pending !== null}>
                {t("revoke")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {sessions.length > 1 ? (
        <Button variant="secondary" size="sm" onClick={revokeOthers} disabled={pending !== null} className="self-start">
          {t("revokeOthers")}
        </Button>
      ) : null}
    </div>
  );
}
