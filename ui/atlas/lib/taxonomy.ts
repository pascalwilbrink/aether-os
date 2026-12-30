import type { KnowledgeCategory, KnowledgeMetadataField } from "./api/episteme";

/**
 * The Taxonomy page's logic (Episteme's categories and metadata schemas,
 * `../../episteme/CLAUDE.md`): the category tree, the field editor's checks
 * and labels. Episteme checks everything again.
 */

export interface CategoryNode {
  category: KnowledgeCategory;
  children: KnowledgeCategory[];
}

/** Top-level categories by name, each with its children by name; orphans on top. */
export function categoryTree(categories: KnowledgeCategory[]): CategoryNode[] {
  const ids = new Set(categories.map((category) => category.id));
  const byName = (a: KnowledgeCategory, b: KnowledgeCategory) =>
    a.name.localeCompare(b.name);
  return categories
    .filter((category) => !category.parentId || !ids.has(category.parentId))
    .sort(byName)
    .map((category) => ({
      category,
      children: categories
        .filter((child) => child.parentId === category.id)
        .sort(byName),
    }));
}

/** A category's resources with its children's, as Episteme's filter counts them. */
export const totalResources = (node: CategoryNode) =>
  node.category.resourceCount +
  node.children.reduce((sum, child) => sum + child.resourceCount, 0);

export const FIELD_TYPES: {
  value: KnowledgeMetadataField["type"];
  label: string;
}[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "boolean", label: "Yes or no" },
  { value: "select", label: "One of a list" },
  { value: "url", label: "Link" },
];

export const fieldTypeLabel = (type: string) =>
  FIELD_TYPES.find((entry) => entry.value === type)?.label ?? type;

/** One row of the field editor, as the form sends it. */
export interface FieldRow {
  key: string;
  label: string;
  type: string;
  required: boolean;
  /** Comma-separated, for a select. */
  options: string;
  description: string;
}

export const rowOf = (field: KnowledgeMetadataField): FieldRow => ({
  key: field.key,
  label: field.label,
  type: field.type,
  required: field.required ?? false,
  options: (field.options ?? []).join(", "),
  description: field.description ?? "",
});

const KEY = /^[a-z][A-Za-z0-9]{0,39}$/;

/** A key from a label: `Effective from` → `effectiveFrom`. */
export function keyFromLabel(label: string): string {
  const words = label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const key = words
    .map((word, index) =>
      index === 0
        ? word.toLowerCase()
        : word[0].toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join("")
    .replace(/^[0-9]+/, "");
  return key.slice(0, 40);
}

/** The editor's rows (JSON) as fields, or the first thing wrong with them. */
export function fieldsFrom(
  json: string,
): { fields: KnowledgeMetadataField[] } | { error: string } {
  let rows: FieldRow[];
  try {
    rows = JSON.parse(json) as FieldRow[];
  } catch {
    return {
      error: "The fields couldn't be read. Reload the page and try again.",
    };
  }
  if (!Array.isArray(rows)) return { error: "The fields couldn't be read." };
  const filled = rows.filter((row) => row.label.trim() || row.key.trim());
  if (filled.length > 30) return { error: "A kind has at most 30 fields." };
  const keys = new Set<string>();
  const fields: KnowledgeMetadataField[] = [];
  for (const [index, row] of filled.entries()) {
    const label = row.label.trim();
    const key = row.key.trim() || keyFromLabel(label);
    const where = `Field ${index + 1}`;
    if (!label) return { error: `${where} needs a label.` };
    if (!KEY.test(key)) {
      return {
        error: `${where}'s key "${key}" must start with a small letter and hold only letters and digits (at most 40).`,
      };
    }
    if (keys.has(key)) return { error: `Two fields have the key "${key}".` };
    keys.add(key);
    if (!FIELD_TYPES.some((type) => type.value === row.type)) {
      return { error: `${where} has no type.` };
    }
    const options = [
      ...new Set(
        row.options
          .split(",")
          .map((option) => option.trim())
          .filter(Boolean),
      ),
    ];
    if (row.type === "select" && options.length === 0) {
      return {
        error: `${where} is a list: give its choices, separated by commas.`,
      };
    }
    fields.push({
      key,
      label,
      description: row.description.trim() || null,
      type: row.type as KnowledgeMetadataField["type"],
      required: row.required,
      options: row.type === "select" ? options : null,
    });
  }
  return { fields };
}

/** A kind's review rules in words: "Two approvals, not the author's; agents may not draft." */
export function reviewRulesSummary(rules: {
  approvalsRequired: number;
  authorMayApprove: boolean;
  agentsMayDraft: boolean;
}): string {
  const counts = [
    "Published when submitted",
    "One approval",
    "Two approvals",
    "Three approvals",
  ];
  const approvals =
    counts[rules.approvalsRequired] ?? `${rules.approvalsRequired} approvals`;
  const author =
    rules.approvalsRequired > 0 && !rules.authorMayApprove
      ? ", not the author's"
      : "";
  const agents = rules.agentsMayDraft
    ? "agents may draft"
    : "agents may not draft";
  return `${approvals}${author}; ${agents}.`;
}
