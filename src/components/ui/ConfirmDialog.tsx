"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { Dialog, DialogActions } from "./Dialog";

/** Asks before something that cannot be undone, such as deleting a client. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel,
  pending = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  pending?: boolean;
}) {
  const t = useTranslations("common");
  return (
    <Dialog open={open} onClose={onClose} title={title} size="sm">
      <div className="text-sm text-text-secondary">{children}</div>
      <DialogActions>
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button variant="secondary" size="sm" onClick={onConfirm} disabled={pending}>
          {pending ? t("loading") : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
