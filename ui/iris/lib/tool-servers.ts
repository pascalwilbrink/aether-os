import type { ApiSchema } from "./api";

export type AgentTool = ApiSchema<"AgentToolConfiguration">;

/** The form's fields (see `versionFromForm`): `tool:<server>` checked, `toolNames:<server>` its tools. */
export const TOOL_FIELD = "tool:";
export const TOOL_NAMES_FIELD = "toolNames:";

const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

/** Fields as a form sends them. */
type Fields = Record<string, string | undefined>;

/** The form's fields for a version's tools. */
export function toolFieldsOf(tools: AgentTool[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const tool of tools) {
    if (!tool.enabled) continue;
    fields[`${TOOL_FIELD}${tool.name}`] = "on";
    fields[`${TOOL_NAMES_FIELD}${tool.name}`] = (tool.tools ?? []).join(", ");
  }
  return fields;
}

/**
 * A version's tools from the form: each checked server, with the tools
 * named for it (all of them when none are), or what's wrong.
 */
export function toolsFromForm(
  fields: Fields,
): { tools: AgentTool[] } | { error: string } {
  const tools: AgentTool[] = [];
  for (const [key, checked] of Object.entries(fields)) {
    if (!key.startsWith(TOOL_FIELD) || checked !== "on") continue;
    const name = key.slice(TOOL_FIELD.length);
    const names = [
      ...new Set(
        (fields[`${TOOL_NAMES_FIELD}${name}`] ?? "")
          .split(/[\s,]+/)
          .map((tool) => tool.trim())
          .filter(Boolean),
      ),
    ];
    const invalid = names.find((tool) => !TOOL_NAME.test(tool));
    if (invalid)
      return {
        error: `"${invalid}" isn't a tool name (letters, digits, _ . and -).`,
      };
    tools.push(
      names.length > 0
        ? { name, enabled: true, tools: names }
        : { name, enabled: true },
    );
  }
  return { tools: tools.sort((a, b) => a.name.localeCompare(b.name)) };
}
