import type { components } from "./api/generated/hephaestus-api";

/**
 * Adding and changing the organization's tool servers (MCP, in Hephaestus):
 * the form's choices and checks. Hephaestus checks again; these say what's
 * wrong before a call.
 */
export type ToolServerAuthType = components["schemas"]["ToolServerAuthType"];
export type ToolServerRequest =
  components["schemas"]["CreateToolServerRequest"];

const SERVER_NAME = /^[a-z][a-z0-9-]{0,29}$/;
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;

export const AUTH_TYPES: {
  value: ToolServerAuthType;
  label: string;
  text: string;
}[] = [
  { value: "none", label: "None", text: "The server needs no credential." },
  {
    value: "header",
    label: "A credential in a header",
    text: "An API key or token, sent in the header you name (Authorization by default: include “Bearer ”).",
  },
  {
    value: "task-token",
    label: "The task's own token",
    text: "For Aether-os's own servers, such as Seshat: each task sends its own token, limited to its project.",
  },
];

/** A tool server's settings from its form, or what's wrong with them. */
export function toolServerFromForm(
  fields: Record<string, string | undefined>,
  { creating }: { creating: boolean },
): { body: ToolServerRequest } | { error: string } {
  const value = (name: string) => (fields[name] ?? "").trim();
  const name = value("name").toLowerCase();
  if (creating && !SERVER_NAME.test(name)) {
    return {
      error:
        "A name is lowercase letters, digits and hyphens, starting with a letter (at most 30): agents see its tools as <name>_<tool>.",
    };
  }
  const url = value("url");
  if (!/^https?:\/\//.test(url)) {
    return {
      error: "The URL is the server's MCP endpoint, starting with https://.",
    };
  }
  try {
    new URL(url);
  } catch {
    return { error: `${url} isn't a URL.` };
  }
  const type = value("authType") as ToolServerAuthType;
  if (!AUTH_TYPES.some((auth) => auth.value === type)) {
    return { error: "Choose how Aether-os signs in to the server." };
  }
  const auth: ToolServerRequest["auth"] = { type };
  if (type === "header") {
    const headerName = value("headerName") || "Authorization";
    if (!HEADER_NAME.test(headerName)) {
      return { error: "A header name is letters, digits and hyphens." };
    }
    auth.headerName = headerName;
  }
  return { body: { name, description: value("description"), url, auth } };
}

/** A credential from its form (an API key or a whole header value), or what's wrong. */
export function credentialFromForm(
  text: string,
): { value: string } | { error: string } {
  const value = text.trim();
  return value.length < 8
    ? {
        error:
          "Paste the whole credential (with “Bearer ” for an Authorization header).",
      }
    : { value };
}
