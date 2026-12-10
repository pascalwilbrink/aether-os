import "server-only";

import { unstable_rethrow } from "next/navigation";

import { listAgents } from "@/lib/api/agora";
import { orUnavailable } from "@/lib/api/http";
import { listPersons } from "@/lib/api/polis";
import { assigneeValue } from "@/lib/work";

/**
 * Who work can be assigned to, and everyone's name by `kind:id`: the
 * organization's persons (Polis; none when the role can't read them) and its
 * agents (Agora; offered when active with a published version). Neither
 * failing fails the page.
 */
export async function loadAssignees(token: string, organizationId: string) {
  const [persons, agents] = await Promise.all([
    orUnavailable(listPersons(token, organizationId)).catch((error) => {
      unstable_rethrow(error);
      return { items: [], unavailable: true };
    }),
    orUnavailable(listAgents(token, organizationId)).catch((error) => {
      unstable_rethrow(error);
      return { items: [], unavailable: true };
    }),
  ]);
  const names = new Map<string, string>();
  for (const person of persons.items) {
    names.set(assigneeValue({ kind: "person", id: person.id }), person.name);
  }
  for (const agent of agents.items) {
    names.set(assigneeValue({ kind: "agent", id: agent.id }), agent.name);
  }
  return {
    names,
    persons: persons.items.map((person) => ({
      value: assigneeValue({ kind: "person", id: person.id }),
      label: `${person.name} (${person.email})`,
    })),
    agents: agents.items
      .filter((agent) => agent.status === "active" && agent.latestVersionId)
      .map((agent) => ({
        value: assigneeValue({ kind: "agent", id: agent.id }),
        label: agent.name,
      })),
  };
}
