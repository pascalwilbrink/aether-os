/**
 * A council version's form (Atlas's Versions tab on a council's page): its
 * fields as text, the request Agora takes from them, what's wrong with them,
 * and the next version's fields from the latest. Tested
 * (`council-form.test.ts`).
 */
import type { components } from "./api/generated/agora-api";

type Schemas = components["schemas"];
export type CouncilVersionRequest = Schemas["CreateCouncilVersionRequest"];
type CouncilVersion = Schemas["CouncilVersionResponse"];
type CouncilMode = Schemas["CouncilMode"];
type Participation = Schemas["CouncilParticipation"];

/** The form's fields, as text. */
export type CouncilFields = Record<string, string | undefined>;

/** A row of the members editor, sent as JSON in `members`. */
export interface MemberRow {
  agentId: string;
  participation: Participation;
  when: string;
  role: string;
}

export const PARTICIPATION: {
  value: Participation;
  label: string;
  hint: string;
}[] = [
  { value: "required", label: "Required", hint: "always takes part" },
  {
    value: "conditional",
    label: "Conditional",
    hint: "when the facilitator judges it applies",
  },
  { value: "optional", label: "Optional", hint: "only when invited" },
];

/** The modes, and the setting that allows each (facilitated always is). */
export const MODES: { value: CouncilMode; label: string; setting?: string }[] =
  [
    { value: "facilitated", label: "Facilitated" },
    { value: "direct", label: "Direct", setting: "allowDirectInteraction" },
    { value: "discussion", label: "Deliberation", setting: "allowDiscussion" },
    { value: "planning", label: "Planning", setting: "allowPlanning" },
    { value: "delegation", label: "Delegation", setting: "allowDelegation" },
  ];

/** What the settings checkboxes say. */
export const SETTINGS = [
  ["allowDirectInteraction", "People can address one member directly"],
  ["allowDiscussion", "Deliberation rounds"],
  ["allowPlanning", "Planning (plans are always reviewed by a person)"],
  ["allowDelegation", "Delegation (approved plans become tasks)"],
  ["requireSynthesis", "The facilitator writes a synthesis"],
] as const;

/** The most members and rounds Agora accepts. */
export const COUNCIL_LIMITS = { members: 12, maxRounds: 10 };

/** A council's key: lowercase letters, digits and hyphens, starting with a letter. */
export const KEY_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;

/** A key suggested from a council's name: `Software Architecture` → `software-architecture`. */
export function keyFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 63)
    .replace(/-+$/, "");
}

const checked = (fields: CouncilFields, name: string) => fields[name] === "on";

/**
 * A version's request from its form, or what's wrong: the facilitator, the
 * members (empty rows left out), the settings and the deliberation limits.
 * Agora checks the agents themselves (they exist, are active and published).
 */
export function councilVersionFromForm(
  fields: CouncilFields,
): { request: CouncilVersionRequest } | { error: string } {
  const facilitator = (fields.facilitator ?? "").trim();
  if (!facilitator) return { error: "Choose the facilitator." };
  let rows: Partial<MemberRow>[];
  try {
    rows = JSON.parse(fields.members || "[]") as Partial<MemberRow>[];
    if (!Array.isArray(rows)) throw new Error("not a list");
  } catch {
    return { error: "The members couldn't be read." };
  }
  const members: CouncilVersionRequest["members"] = [];
  for (const row of rows) {
    const agentId = String(row.agentId ?? "").trim();
    if (!agentId) continue;
    if (agentId === facilitator)
      return { error: "The facilitator can't also be a member." };
    if (members.some((member) => member.agentId === agentId)) {
      return { error: "Each agent is a member once." };
    }
    const participation = PARTICIPATION.some(
      (p) => p.value === row.participation,
    )
      ? (row.participation as Participation)
      : "required";
    const when = String(row.when ?? "").trim();
    const role = String(row.role ?? "").trim();
    if (participation === "conditional" && !when) {
      return { error: "Say when each conditional member takes part." };
    }
    members.push({
      agentId,
      participation,
      ...(participation === "conditional" ? { when } : {}),
      ...(role ? { role } : {}),
    });
  }
  if (members.length === 0) return { error: "Add at least one member." };
  if (members.length > COUNCIL_LIMITS.members) {
    return { error: `At most ${COUNCIL_LIMITS.members} members.` };
  }
  const settings = {
    allowDirectInteraction: checked(fields, "allowDirectInteraction"),
    allowDiscussion: checked(fields, "allowDiscussion"),
    allowPlanning: checked(fields, "allowPlanning"),
    allowDelegation: checked(fields, "allowDelegation"),
    requireSynthesis: checked(fields, "requireSynthesis"),
  };
  const mode = MODES.find(
    (entry) => entry.value === (fields.defaultMode || "facilitated"),
  );
  if (!mode) return { error: "Choose a default mode." };
  if (mode.setting && !settings[mode.setting as keyof typeof settings]) {
    return { error: `The default mode (${mode.label}) has to be allowed.` };
  }
  const maxRounds = Number(fields.maxRounds || 3);
  if (
    !Number.isInteger(maxRounds) ||
    maxRounds < 1 ||
    maxRounds > COUNCIL_LIMITS.maxRounds
  ) {
    return {
      error: `A deliberation has 1 to ${COUNCIL_LIMITS.maxRounds} rounds.`,
    };
  }
  return {
    request: {
      facilitator: { agentId: facilitator },
      members,
      settings: { defaultMode: mode.value, ...settings },
      discussion: {
        maxRounds,
        allowAgentResponses: checked(fields, "allowAgentResponses"),
        requireFacilitatorConclusion: checked(
          fields,
          "requireFacilitatorConclusion",
        ),
      },
    },
  };
}

/** The form's fields for a version (the next one starts from the latest), or the defaults. */
export function fieldsFromVersion(version?: CouncilVersion): CouncilFields {
  const on = (value: boolean) => (value ? "on" : "");
  if (!version) {
    return {
      facilitator: "",
      members: "[]",
      defaultMode: "facilitated",
      allowDirectInteraction: "on",
      allowDiscussion: "on",
      allowPlanning: "on",
      allowDelegation: "",
      requireSynthesis: "on",
      maxRounds: "3",
      allowAgentResponses: "on",
      requireFacilitatorConclusion: "on",
    };
  }
  return {
    facilitator: version.facilitator.agentId,
    members: JSON.stringify(
      version.members.map(
        (member): MemberRow => ({
          agentId: member.agentId,
          participation: member.participation,
          when: member.when ?? "",
          role: member.role ?? "",
        }),
      ),
    ),
    defaultMode: version.settings.defaultMode,
    allowDirectInteraction: on(version.settings.allowDirectInteraction),
    allowDiscussion: on(version.settings.allowDiscussion),
    allowPlanning: on(version.settings.allowPlanning),
    allowDelegation: on(version.settings.allowDelegation),
    requireSynthesis: on(version.settings.requireSynthesis),
    maxRounds: String(version.discussion.maxRounds),
    allowAgentResponses: on(version.discussion.allowAgentResponses),
    requireFacilitatorConclusion: on(
      version.discussion.requireFacilitatorConclusion,
    ),
  };
}
