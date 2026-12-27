import type {
  CatalogShare,
  CatalogStarterKit,
  CatalogTemplate,
  ExecutionScaffold,
  TaskScaffold,
} from "./api";

/**
 * Where a scaffold's version is read (its parameters' schema): the
 * organization's own catalog, the platform's shared one, or a share another
 * organization made and this one accepted.
 */
export type ScaffoldSource =
  | { from: "own" | "shared"; kind: "template" | "starter-kit"; itemId: string }
  | { from: "share"; kind: "template" | "starter-kit"; shareId: string };

/** A template or starter kit a task can be scaffolded from: its latest published version. */
export interface ScaffoldOption {
  versionId: string;
  label: string;
  description: string;
  source: ScaffoldSource;
}

/**
 * What can scaffold a task, in the order Archeion resolves names
 * (docs/archeion.md, Sharing between organizations): published file
 * templates, then starter kits, by name; then what other organizations
 * shared and this one accepted, marked with who shared it; then the shared
 * catalog's (the platform's own), marked "shared". An item is left out when
 * one before it has its kind and name.
 */
export function scaffoldOptions(
  templates: CatalogTemplate[],
  kits: CatalogStarterKit[],
  shared: { templates: CatalogTemplate[]; kits: CatalogStarterKit[] } = {
    templates: [],
    kits: [],
  },
  accepted: CatalogShare[] = [],
): ScaffoldOption[] {
  const of = (
    kind: string,
    item: CatalogTemplate | CatalogStarterKit,
  ): ScaffoldOption[] =>
    item.status === "active" && item.latestVersion
      ? [
          {
            versionId: item.latestVersion.id,
            label: `${item.displayName} (${kind} ${item.name}@${item.latestVersion.version})`,
            description: item.description,
            source: {
              from: kind.startsWith("shared") ? "shared" : "own",
              kind: kind.endsWith("starter kit") ? "starter-kit" : "template",
              itemId: item.id,
            },
          },
        ]
      : [];
  const byLabel = (a: ScaffoldOption, b: ScaffoldOption) =>
    a.label.localeCompare(b.label);
  const own = (names: { name: string }[]) =>
    new Set(names.map((item) => item.name));
  const ownTemplates = own(templates);
  const ownKits = own(kits);
  // Accepted shares whose item can still scaffold: active, published, and
  // for a template, a file template.
  const usable = accepted.filter(
    (share) =>
      share.status === "accepted" &&
      share.item.status === "active" &&
      share.item.latestVersion &&
      (share.kind === "starter-kit" || share.item.templateType === "files"),
  );
  const fromShare = (share: CatalogShare): ScaffoldOption[] => {
    const kind = share.kind === "starter-kit" ? "starter kit" : "template";
    const latest = share.item.latestVersion!;
    return [
      {
        versionId: latest.id,
        label: `${share.item.displayName} (${kind} ${share.name}@${latest.version}, from ${share.ownerOrganizationName})`,
        description: share.item.description,
        source: { from: "share", kind: share.kind, shareId: share.id },
      },
    ];
  };
  const acceptedTemplates = usable.filter(
    (share) => share.kind === "template" && !ownTemplates.has(share.name),
  );
  const acceptedKits = usable.filter(
    (share) => share.kind === "starter-kit" && !ownKits.has(share.name),
  );
  for (const share of acceptedTemplates) ownTemplates.add(share.name);
  for (const share of acceptedKits) ownKits.add(share.name);
  return [
    ...templates.flatMap((t) => of("template", t)).sort(byLabel),
    ...kits.flatMap((k) => of("starter kit", k)).sort(byLabel),
    ...acceptedTemplates.flatMap(fromShare).sort(byLabel),
    ...acceptedKits.flatMap(fromShare).sort(byLabel),
    ...shared.templates
      .filter((t) => !ownTemplates.has(t.name))
      .flatMap((t) => of("shared template", t))
      .sort(byLabel),
    ...shared.kits
      .filter((k) => !ownKits.has(k.name))
      .flatMap((k) => of("shared starter kit", k))
      .sort(byLabel),
  ];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A scaffold's source as the schema route's query (`scaffoldSourceOf` reads it back). */
export function scaffoldSourceQuery(source: ScaffoldSource): string {
  const query = new URLSearchParams({ from: source.from, kind: source.kind });
  if (source.from === "share") query.set("share", source.shareId);
  else query.set("item", source.itemId);
  return query.toString();
}

/** A scaffold's source from the schema route's query; null unless it's whole and its IDs are UUIDs. */
export function scaffoldSourceOf(
  query: URLSearchParams,
): ScaffoldSource | null {
  const from = query.get("from");
  const kind = query.get("kind");
  if (kind !== "template" && kind !== "starter-kit") return null;
  if (from === "share") {
    const shareId = query.get("share") ?? "";
    return UUID.test(shareId) ? { from, kind, shareId } : null;
  }
  if (from === "own" || from === "shared") {
    const itemId = query.get("item") ?? "";
    return UUID.test(itemId) ? { from, kind, itemId } : null;
  }
  return null;
}

/** A scaffold for a task's request, from the form's fields: none without a version. */
export function scaffoldFromForm(values: {
  scaffoldVersionId?: string;
  scaffoldParameters?: string;
  scaffoldPath?: string;
}):
  | {
      scaffold?: {
        templateVersionId: string;
        parameters?: Record<string, unknown>;
        path?: string;
      };
    }
  | { error: string } {
  const versionId = values.scaffoldVersionId?.trim();
  if (!versionId) return {};
  const raw = values.scaffoldParameters?.trim();
  let parameters: Record<string, unknown> | undefined;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { error: "The scaffold's parameters must be a JSON object." };
      }
      parameters = parsed as Record<string, unknown>;
    } catch {
      return { error: "The scaffold's parameters aren't valid JSON." };
    }
  }
  const path = values.scaffoldPath?.trim().replace(/^\/+|\/+$/g, "");
  if (path && path.split("/").some((part) => part === ".." || part === "")) {
    return { error: "The scaffold's path must be relative, without ..." };
  }
  return {
    scaffold: {
      templateVersionId: versionId,
      ...(parameters ? { parameters } : {}),
      ...(path ? { path } : {}),
    },
  };
}

/** One line on what a task is scaffolded from. */
export const scaffoldLabel = (scaffold: TaskScaffold) =>
  `${scaffold.kind === "template" ? "Template" : "Starter kit"} ${scaffold.name}@${scaffold.version}`;

/** One line on what an execution's scaffold wrote. */
export function scaffoldSummary(written: ExecutionScaffold): string {
  if (written.alreadyApplied) {
    return `Already on the branch${written.commitSha ? ` (${written.commitSha.slice(0, 12)})` : ""}`;
  }
  const parts = [
    `${written.written.length} written`,
    ...(written.replaced.length ? [`${written.replaced.length} replaced`] : []),
    ...(written.skipped.length
      ? [`${written.skipped.length} left as they were`]
      : []),
  ];
  return `${parts.join(", ")} in ${written.directory}${written.commitSha ? `, committed ${written.commitSha.slice(0, 12)}` : ""}`;
}
