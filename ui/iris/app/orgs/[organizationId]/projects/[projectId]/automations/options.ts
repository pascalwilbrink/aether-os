import "server-only";

import { listAgents } from "@/lib/api/agora";
import { listAutomationEvents, listWorkflows } from "@/lib/api/kairos";
import { listTaskTemplates } from "@/lib/api/hephaestus";
import { ApiError } from "@/lib/api/http";
import { listServiceAccounts } from "@/lib/api/pistis";
import { listProjectMemberships } from "@/lib/api/polis";
import { listRepositoryLinks, orUnavailable } from "@/lib/api/proxenos";
import { listKnowledgeItems } from "@/lib/api/seshat";
import { repositoryChoices } from "@/lib/github";
import { runnableServiceAccounts } from "@/lib/members";

import type { AutomationOptions } from "./automation-form";

/**
 * What an automation's form offers: agents with a published version,
 * service accounts with a role in the project, the project's active
 * templates and repository links (none when Proxenos can't answer), its
 * workflows, Kairos's catalogue of events and the time zones.
 */
export async function automationOptions(
  token: string,
  organizationId: string,
  projectId: string,
): Promise<AutomationOptions & { repositoriesUnavailable: boolean }> {
  const [
    agents,
    templates,
    serviceAccounts,
    grants,
    links,
    knowledge,
    workflows,
    events,
  ] = await Promise.all([
      listAgents(token, organizationId),
      listTaskTemplates(token, organizationId, projectId),
      listServiceAccounts(token, organizationId).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 403)
          return { items: [], nextCursor: null };
        throw error;
      }),
      listProjectMemberships(token, organizationId, projectId),
      orUnavailable(listRepositoryLinks(token, organizationId, projectId)),
      orUnavailable(
        listKnowledgeItems(token, organizationId, projectId, {
          status: "accepted",
        }),
      ),
      listWorkflows(token, organizationId, projectId).then(
        (page) => page.items.filter((workflow) => workflow.status !== "archived"),
      ),
      // Kairos's catalogue: none when it can't be read (the form says so).
      listAutomationEvents(token).then(
        (list) => list.items,
        () => [],
      ),
    ]);
  return {
    agents: agents.items
      .filter((agent) => agent.status === "active" && agent.latestVersionId)
      .map(({ id, name }) => ({ id, name })),
    serviceAccounts: runnableServiceAccounts(
      serviceAccounts.items,
      grants.items,
    ).map(({ id, name }) => ({ id, name })),
    templates: templates.items
      .filter((template) => template.status === "active")
      .map(({ id, name }) => ({ id, name })),
    repositories: repositoryChoices(links.items),
    repositoriesUnavailable: links.unavailable,
    knowledge: knowledge.items.map(({ id, title, type }) => ({
      id,
      title,
      type,
    })),
    workflows: workflows.map(({ id, name, publishedVersionId }) => ({
      id,
      name: publishedVersionId ? name : `${name} (nothing published yet)`,
    })),
    events,
    timezones: Intl.supportedValuesOf("timeZone"),
  };
}
