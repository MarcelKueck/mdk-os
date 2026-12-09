"use server";

import { runAction, runMutation } from "@/lib/actions";
import { createLexwareClient } from "@/lib/lexware";
import { importLexwareContact, searchLexwareContacts } from "./lexware";
import {
  createClient,
  createContact,
  createProject,
  deleteClient,
  deleteContact,
  deleteProject,
  setClientArchived,
  setProjectArchived,
  updateClient,
  updateContact,
  updateProject,
  type ClientInput,
  type ContactInput,
  type ProjectInput,
} from "./service";

/**
 * Server actions for the CRM screens. Each one checks the session, calls one
 * service function (which validates the input) and refreshes the page.
 */

export async function createClientAction(input: ClientInput) {
  return runMutation(async (ctx) => (await createClient(ctx, input)).id);
}

export async function updateClientAction(id: string, input: ClientInput) {
  return runMutation(async (ctx) => {
    await updateClient(ctx, id, input);
  });
}

export async function setClientArchivedAction(id: string, archived: boolean) {
  return runMutation((ctx) => setClientArchived(ctx, id, archived === true));
}

export async function deleteClientAction(id: string) {
  return runMutation((ctx) => deleteClient(ctx, id));
}

export async function createContactAction(clientId: string, input: ContactInput) {
  return runMutation(async (ctx) => {
    await createContact(ctx, clientId, input);
  });
}

export async function updateContactAction(id: string, input: ContactInput) {
  return runMutation(async (ctx) => {
    await updateContact(ctx, id, input);
  });
}

export async function deleteContactAction(id: string) {
  return runMutation((ctx) => deleteContact(ctx, id));
}

export async function createProjectAction(input: ProjectInput) {
  return runMutation(async (ctx) => (await createProject(ctx, input)).id);
}

export async function updateProjectAction(id: string, input: ProjectInput) {
  return runMutation(async (ctx) => {
    await updateProject(ctx, id, input);
  });
}

export async function setProjectArchivedAction(id: string, archived: boolean) {
  return runMutation((ctx) => setProjectArchived(ctx, id, archived === true));
}

export async function deleteProjectAction(id: string) {
  return runMutation((ctx) => deleteProject(ctx, id));
}

/** Customers in Lexware Office for the import dialog. Reads only. */
export async function searchLexwareContactsAction(query: string) {
  return runAction(() => searchLexwareContacts(query, { lexware: createLexwareClient() }));
}

/** Takes name, address, VAT ID and customer number from the Lexware contact and links the client to it. */
export async function importLexwareContactAction(clientId: string, contactId: string) {
  return runMutation(async (ctx) => {
    await importLexwareContact(ctx, clientId, contactId, { lexware: createLexwareClient() });
  });
}
