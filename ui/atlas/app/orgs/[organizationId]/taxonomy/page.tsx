import { Suspense } from "react";

import { LayersIcon } from "@aether-os/design";

import {
  listKnowledgeCategories,
  listKnowledgeReviewRules,
  listKnowledgeTypeSchemas,
  type KnowledgeCategory,
} from "@/lib/api/episteme";
import { requireAdmin } from "@/lib/auth/current";
import { KNOWLEDGE_TYPES } from "@/lib/governance";
import { plural } from "@/lib/lists";
import { orgPath } from "@/lib/pages";
import {
  categoryTree,
  fieldTypeLabel,
  reviewRulesSummary,
  rowOf,
  totalResources,
} from "@/lib/taxonomy";

import {
  DetailSkeleton,
  Empty,
  Panel,
  StatTiles,
} from "../../../components/detail";
import {
  createCategoryAction,
  deleteCategoryAction,
  setReviewRulesAction,
  setSchemaAction,
  updateCategoryAction,
} from "./actions";
import {
  CategoryForm,
  DeleteCategoryButton,
  ReviewRulesForm,
  SchemaForm,
} from "./taxonomy-forms";

type Props = PageProps<"/orgs/[organizationId]/taxonomy">;

/**
 * The organization's taxonomy of knowledge (Episteme,
 * `../../episteme/CLAUDE.md`, Classification): categories, two levels deep,
 * that resources are filed under, and each kind's metadata fields, checked
 * when a resource's metadata changes. Resources are filed and their
 * metadata filled in Iris.
 */
export default function TaxonomyPage({ params }: Props) {
  return (
    <Suspense fallback={<DetailSkeleton label="Loading the taxonomy" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { organizationId } = await params;
  const { accessToken: token } = await requireAdmin(
    organizationId,
    orgPath(organizationId, "/taxonomy"),
  );
  const [categories, schemas, reviewRules] = await Promise.all([
    listKnowledgeCategories(token, organizationId),
    listKnowledgeTypeSchemas(token, organizationId),
    listKnowledgeReviewRules(token, organizationId),
  ]);
  const rulesOf = new Map(
    reviewRules.map((rules) => [rules.knowledgeType, rules]),
  );
  const tree = categoryTree(categories);
  const topLevel = tree.map(({ category }) => ({
    id: category.id,
    name: category.name,
  }));
  const schemaOf = new Map(
    schemas.map((schema) => [schema.knowledgeType, schema]),
  );
  // A concept's structure is its versioned fields (labels, definition), not metadata.
  const kinds = KNOWLEDGE_TYPES.filter((kind) => kind.value !== "concept");
  const filed = tree.reduce((sum, node) => sum + totalResources(node), 0);

  const row = (
    category: KnowledgeCategory,
    count: number,
    parents: typeof topLevel,
    child = false,
  ) => (
    <li
      key={category.id}
      className={
        child ? "border-l border-zinc-200 pl-4 dark:border-zinc-800" : ""
      }
    >
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-2 py-1.5 text-sm">
          <span className="font-medium">{category.name}</span>
          <span className="text-xs text-zinc-500">
            {plural(count, "resource", "resources")}
          </span>
          {category.description ? (
            <span className="text-zinc-500">{category.description}</span>
          ) : null}
          <span className="ml-auto text-xs text-violet-600 group-open:hidden dark:text-violet-400">
            Change
          </span>
        </summary>
        <div className="space-y-3 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-900/50">
          <CategoryForm
            action={updateCategoryAction.bind(
              null,
              organizationId,
              category.id,
              category.version,
            )}
            parents={parents}
            initial={category}
            submit="Save"
          />
          <DeleteCategoryButton
            action={deleteCategoryAction.bind(
              null,
              organizationId,
              category.id,
              category.version,
            )}
            name={category.name}
          />
        </div>
      </details>
    </li>
  );

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-4">
        <span className="grid size-11 place-items-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
          <LayersIcon width={22} height={22} />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Taxonomy</h1>
          <p className="mt-1 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
            How the organization&apos;s knowledge is filed: categories, two
            levels deep, and the metadata each kind of resource carries.
            Resources are filed in Iris, on their settings.
          </p>
        </div>
      </header>

      <StatTiles
        stats={[
          { label: "Categories", value: String(categories.length) },
          { label: "Resources filed", value: String(filed) },
          { label: "Kinds with fields", value: String(schemas.length) },
        ]}
      />

      <Panel
        title="Categories"
        description="A category can hold others, one level down. Only an empty one, with no resources and no categories under it, can be deleted."
      >
        {tree.length === 0 ? (
          <Empty>No categories yet.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {tree.map((node) => (
              <li key={node.category.id} className="px-6 py-2">
                <ul>
                  {row(
                    node.category,
                    totalResources(node),
                    // A category with children stays at the top.
                    node.children.length > 0
                      ? []
                      : topLevel.filter(
                          (parent) => parent.id !== node.category.id,
                        ),
                  )}
                </ul>
                {node.children.length > 0 ? (
                  <ul className="mt-1 space-y-1">
                    {node.children.map((child) =>
                      row(child, child.resourceCount, topLevel, true),
                    )}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <h3 className="mb-2 text-sm font-medium">New category</h3>
          <CategoryForm
            action={createCategoryAction.bind(null, organizationId)}
            parents={topLevel}
            submit="Add category"
          />
        </div>
      </Panel>

      <Panel
        title="Metadata by kind"
        description="Fields a kind of resource carries beside its content, such as a policy's effective date. They aren't versioned: they change in place, recorded in the resource's record."
      >
        <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {kinds.map((kind) => {
            const schema = schemaOf.get(kind.value);
            return (
              <li key={kind.value} className="px-6 py-3">
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-2 text-sm">
                    <span className="font-medium">{kind.label}</span>
                    <span className="text-zinc-500">
                      {schema
                        ? schema.fields
                            .map(
                              (field) =>
                                `${field.label} (${fieldTypeLabel(field.type).toLowerCase()}${field.required ? ", required" : ""})`,
                            )
                            .join(", ")
                        : "No fields"}
                    </span>
                  </summary>
                  <div className="mt-3">
                    <SchemaForm
                      action={setSchemaAction.bind(
                        null,
                        organizationId,
                        kind.value,
                        schema?.version ?? 0,
                      )}
                      initial={schema?.fields.map(rowOf) ?? []}
                    />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel
        title="Reviews by kind"
        description="How many people approve a version before it can be published, whether its author may be one of them, and whether agents may draft it. A review already open keeps the approvals it started with."
      >
        <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {KNOWLEDGE_TYPES.map((kind) => {
            const rules = rulesOf.get(kind.value);
            const initial = {
              approvalsRequired: rules?.approvalsRequired ?? 1,
              authorMayApprove: rules?.authorMayApprove ?? true,
              agentsMayDraft: rules?.agentsMayDraft ?? true,
            };
            return (
              <li key={kind.value} className="px-6 py-3">
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-2 text-sm">
                    <span className="font-medium">{kind.label}</span>
                    <span className="text-zinc-500">
                      {reviewRulesSummary(initial)}
                    </span>
                    {rules && !rules.isDefault ? null : (
                      <span className="text-xs text-zinc-500">(default)</span>
                    )}
                  </summary>
                  <div className="mt-3">
                    <ReviewRulesForm
                      action={setReviewRulesAction.bind(
                        null,
                        organizationId,
                        kind.value,
                        rules?.version ?? 0,
                      )}
                      initial={initial}
                      isDefault={rules?.isDefault ?? true}
                    />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}
