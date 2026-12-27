import {
  getAgentPlacement,
  listDepartments,
  listPersons,
  listTeams,
} from "@/lib/api/polis";

import { Panel } from "../../../../components/detail";
import { placeAgentAction } from "../actions";
import { PlacementForm } from "./placement-form";
import { Responsibilities } from "./responsibilities";

/**
 * Where the agent sits in the organization (Polis): its department and
 * teams, and what it's responsible for. Archived departments and teams are
 * offered only while the agent is in them.
 */
export async function Organization({
  token,
  organizationId,
  agentId,
  editable,
}: {
  token: string;
  organizationId: string;
  agentId: string;
  editable: boolean;
}) {
  const [placement, departments, teams, persons] = await Promise.all([
    getAgentPlacement(token, organizationId, agentId),
    listDepartments(token, organizationId),
    listTeams(token, organizationId),
    listPersons(token, organizationId),
  ]);
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  const option = ({
    id,
    name,
    status,
  }: {
    id: string;
    name: string;
    status: string;
  }) => ({
    id,
    name: status === "archived" ? `${name} (archived)` : name,
  });
  const save = placeAgentAction.bind(
    null,
    organizationId,
    agentId,
    placement.version,
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel title="Organizational placement" description="Managed by Polis">
        <PlacementForm
          save={save}
          editable={editable}
          departmentId={placement.departmentId}
          teamIds={placement.teamIds}
          departments={departments
            .filter(
              (d) => d.status === "active" || d.id === placement.departmentId,
            )
            .sort(byName)
            .map(option)}
          teams={teams
            .filter(
              (t) => t.status === "active" || placement.teamIds.includes(t.id),
            )
            .sort(byName)
            .map(option)}
        />
      </Panel>
      <Panel
        title="Responsibilities"
        description="The work this agent is there to support, and who answers for it"
      >
        <Responsibilities
          save={save}
          editable={editable}
          responsibilities={placement.responsibilities}
          persons={persons.map(({ id, name }) => ({ id, name })).sort(byName)}
        />
      </Panel>
    </div>
  );
}
