import "server-only";

import { unstable_rethrow } from "next/navigation";

import { listAgents, listCouncils } from "@/lib/api/agora";
import { orUnavailable } from "@/lib/api/http";
import { listPersons, listTeams } from "@/lib/api/polis";
import { assigneeValue } from "@/lib/work";

/** A list that may fail without failing the page: then it's empty. */
const settled = <T>(promise: Parameters<typeof orUnavailable<T>>[0]) =>
  orUnavailable(promise).catch((error) => {
    unstable_rethrow(error);
    return { items: [] as T[], unavailable: true };
  });

/**
 * Who work can be assigned to, and everyone's name by `kind:id`: the
 * organization's persons and active teams (Polis; none when the role can't
 * read them), its agents (Agora; offered when active with a published
 * version) and councils (offered when active with a version). None failing
 * fails the page.
 */
export async function loadAssignees(token: string, organizationId: string) {
  const [persons, teams, agents, councils] = await Promise.all([
    settled(listPersons(token, organizationId)),
    settled(listTeams(token, organizationId)),
    settled(listAgents(token, organizationId)),
    settled(listCouncils(token, organizationId)),
  ]);
  const names = new Map<string, string>();
  const option = (
    kind: "person" | "team" | "agent" | "council",
    id: string,
    label: string,
  ) => ({ value: assigneeValue({ kind, id }), label });
  for (const person of persons.items) {
    names.set(assigneeValue({ kind: "person", id: person.id }), person.name);
    // Comments and handoffs name their author by Pistis user (`actorName`).
    if (person.userId) names.set(`user:${person.userId}`, person.name);
  }
  for (const team of teams.items) {
    names.set(assigneeValue({ kind: "team", id: team.id }), team.name);
  }
  for (const agent of agents.items) {
    names.set(assigneeValue({ kind: "agent", id: agent.id }), agent.name);
  }
  for (const council of councils.items) {
    names.set(assigneeValue({ kind: "council", id: council.id }), council.name);
  }
  return {
    names,
    /** The persons by their Pistis user, e.g. to find the signed-in person's own. */
    personOfUser: new Map(
      persons.items
        .filter((person) => person.userId)
        .map((person) => [person.userId as string, person.id]),
    ),
    persons: persons.items.map((person) =>
      option("person", person.id, `${person.name} (${person.email})`),
    ),
    teams: teams.items
      .filter((team) => team.status === "active")
      .map((team) => option("team", team.id, team.name)),
    agents: agents.items
      .filter((agent) => agent.status === "active" && agent.latestVersionId)
      .map((agent) => option("agent", agent.id, agent.name)),
    councils: councils.items
      .filter(
        (council) => council.status === "active" && council.latestVersionId,
      )
      .map((council) => option("council", council.id, council.name)),
  };
}
