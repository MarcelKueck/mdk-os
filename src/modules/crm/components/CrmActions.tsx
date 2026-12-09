"use client";

import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useRunAction } from "@/components/ui/use-action";
import { useRouter } from "@/i18n/navigation";
import { deleteClientAction, deleteProjectAction, setClientArchivedAction, setProjectArchivedAction } from "../actions";
import type { Client, Project } from "../schema";
import { ClientFormDialog, type InvoicingDefaults } from "./ClientForm";
import { type ClientChoice, ProjectFormDialog } from "./ProjectForm";

/** "New client" on the client list. */
export function NewClientButton({ defaults, nextColor }: { defaults: InvoicingDefaults; nextColor: string }) {
  const t = useTranslations("clients");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="accent" size="sm" onClick={() => setOpen(true)}>
        <Plus size={15} aria-hidden="true" />
        {t("new")}
      </Button>
      {open ? <ClientFormDialog open onClose={() => setOpen(false)} defaults={defaults} nextColor={nextColor} /> : null}
    </>
  );
}

/** Edit, archive and delete on the client page. */
export function ClientActions({ client, defaults, hasProjects }: { client: Client; defaults: InvoicingDefaults; hasProjects: boolean }) {
  const t = useTranslations("clients.actions");
  const tt = useTranslations("clients.toast");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pending, startTransition] = useTransition();
  const run = useRunAction();
  const router = useRouter();

  function toggleArchived() {
    startTransition(async () => {
      await run(setClientArchivedAction(client.id, !client.archived), {
        success: client.archived ? tt("unarchived") : tt("archived"),
      });
    });
  }

  function remove() {
    startTransition(async () => {
      const done = await run(deleteClientAction(client.id), { success: tt("deleted") });
      setDeleting(false);
      if (done) router.replace("/clients");
    });
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
        <Pencil size={14} aria-hidden="true" />
        {t("edit")}
      </Button>
      <Button variant="ghost" size="sm" onClick={toggleArchived} disabled={pending}>
        {client.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}
        {client.archived ? t("unarchive") : t("archive")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setDeleting(true)}
        disabled={hasProjects || pending}
        title={hasProjects ? t("deleteInUse") : undefined}
      >
        <Trash2 size={15} aria-hidden="true" />
        {t("delete")}
      </Button>
      {editing ? <ClientFormDialog open onClose={() => setEditing(false)} client={client} defaults={defaults} /> : null}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={remove}
        pending={pending}
        title={t("deleteTitle")}
        confirmLabel={t("delete")}
      >
        {t("deleteBody", { name: client.name })}
      </ConfirmDialog>
    </>
  );
}

/** "New project" on the project list and the client page. */
export function NewProjectButton({
  clients,
  clientId,
  openAfterCreate = false,
  variant = "accent",
}: {
  clients: ClientChoice[];
  clientId?: string;
  openAfterCreate?: boolean;
  variant?: "accent" | "ghost";
}) {
  const t = useTranslations("projects");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)} disabled={clients.every((c) => c.archived)}>
        <Plus size={15} aria-hidden="true" />
        {t("new")}
      </Button>
      {open ? (
        <ProjectFormDialog open onClose={() => setOpen(false)} clients={clients} clientId={clientId} openAfterCreate={openAfterCreate} />
      ) : null}
    </>
  );
}

/** Edit, archive and delete on the project page. */
export function ProjectActions({ project, clients }: { project: Project; clients: ClientChoice[] }) {
  const t = useTranslations("projects.actions");
  const tt = useTranslations("projects.toast");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pending, startTransition] = useTransition();
  const run = useRunAction();
  const router = useRouter();

  function toggleArchived() {
    startTransition(async () => {
      await run(setProjectArchivedAction(project.id, !project.archived), {
        success: project.archived ? tt("unarchived") : tt("archived"),
      });
    });
  }

  function remove() {
    startTransition(async () => {
      const done = await run(deleteProjectAction(project.id), { success: tt("deleted") });
      setDeleting(false);
      if (done) router.replace("/projects");
    });
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
        <Pencil size={14} aria-hidden="true" />
        {t("edit")}
      </Button>
      <Button variant="ghost" size="sm" onClick={toggleArchived} disabled={pending}>
        {project.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}
        {project.archived ? t("unarchive") : t("archive")}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setDeleting(true)} disabled={pending}>
        <Trash2 size={15} aria-hidden="true" />
        {t("delete")}
      </Button>
      {editing ? <ProjectFormDialog open onClose={() => setEditing(false)} project={project} clients={clients} /> : null}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={remove}
        pending={pending}
        title={t("deleteTitle")}
        confirmLabel={t("delete")}
      >
        {t("deleteBody", { name: project.name })}
      </ConfirmDialog>
    </>
  );
}
