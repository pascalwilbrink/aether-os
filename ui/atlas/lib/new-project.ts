/**
 * A new project from the Projects page's form: its fields checked before
 * Polis sees them, and the automation it starts with. Tested
 * (`new-project.test.ts`).
 */
import type { AutomationRequest } from "./api/kairos";

/** Polis's slug rule: lowercase letters, digits and single hyphens, 3 to 63 characters. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface NewProject {
  name: string;
  slug: string;
  description: string;
  departmentId: string | null;
}

/** The form's fields, trimmed, or what's wrong with them. */
export function newProjectFrom(fields: {
  name: string;
  slug: string;
  description: string;
  departmentId: string;
}): { project: NewProject } | { error: string } {
  const name = fields.name.trim();
  const slug = fields.slug.trim();
  const description = fields.description.trim();
  if (!name) return { error: "Give the project a name." };
  if (name.length > 200)
    return { error: "The name is too long (200 characters at most)." };
  if (slug.length < 3 || slug.length > 63 || !SLUG_PATTERN.test(slug)) {
    return {
      error:
        "The slug needs 3 to 63 lowercase letters, digits and single dashes.",
    };
  }
  if (description.length > 2000) {
    return { error: "The description is too long (2,000 characters at most)." };
  }
  return {
    project: {
      name,
      slug,
      description,
      departmentId: fields.departmentId.trim() || null,
    },
  };
}

/**
 * The automation a new project starts with, when asked: agents start on the
 * work items they're made responsible for (Kairos's `ergon.work-assigned`),
 * one task per work item at a time, everything they produce waiting for a
 * person's approval. Iris's automation form makes the same one.
 */
export const NEW_PROJECT_AUTOMATION: AutomationRequest = {
  name: "Start agents on assigned work",
  description: "Made with the project.",
  trigger: {
    type: "ergon.work-assigned",
    agentId: null,
    repositoryLinkId: null,
  },
  action: {
    reviewArtifactKinds: ["*"],
    concurrency: { key: "{{workItem.id}}", policy: "queue" },
  },
};
