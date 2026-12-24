import Link from "next/link";

import type { Concept } from "@/lib/api";
import type { ConceptFields } from "@/lib/episteme";

type Ref = Concept["broader"][number];

/** A concept's meaning: its term, other labels, definition and examples; with its neighbours when published. */
export function ConceptView({
  fields,
  neighbours,
  base,
}: {
  fields: ConceptFields;
  /** The published concept's broader, narrower and related concepts (`getConcept`). */
  neighbours?: Pick<Concept, "broader" | "narrower" | "related"> | null;
  base: string;
}) {
  const examples = (fields.examples ?? []).filter((e) => !e.counterexample);
  const counterexamples = (fields.examples ?? []).filter(
    (e) => e.counterexample,
  );
  const list = (title: string, refs: Ref[]) =>
    refs.length ? (
      <>
        <dt className="text-zinc-500">{title}</dt>
        <dd>
          <ul className="space-y-1">
            {refs.map((ref) => (
              <li key={ref.resourceId}>
                <Link href={`${base}/${ref.resourceId}`} className="underline">
                  {ref.prefLabel}
                </Link>
                <span className="text-zinc-600 dark:text-zinc-400">
                  {" "}
                  — {ref.definition}
                </span>
              </li>
            ))}
          </ul>
        </dd>
      </>
    ) : null;
  return (
    <div className="space-y-2 rounded-md border border-zinc-200 p-4 text-sm dark:border-zinc-800">
      <p>
        <span className="font-medium">{fields.prefLabel}</span>:{" "}
        {fields.definition}
      </p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
        {fields.altLabels?.length ? (
          <>
            <dt className="text-zinc-500">Also called</dt>
            <dd>{fields.altLabels.join(", ")}</dd>
          </>
        ) : null}
        {examples.length ? (
          <>
            <dt className="text-zinc-500">For example</dt>
            <dd>
              <ul className="list-disc pl-4">
                {examples.map((e) => (
                  <li key={e.text}>{e.text}</li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        {counterexamples.length ? (
          <>
            <dt className="text-zinc-500">Not</dt>
            <dd>
              <ul className="list-disc pl-4">
                {counterexamples.map((e) => (
                  <li key={e.text}>{e.text}</li>
                ))}
              </ul>
            </dd>
          </>
        ) : null}
        {neighbours ? (
          <>
            {list("A kind or part of", neighbours.broader)}
            {list("Narrower", neighbours.narrower)}
            {list("Related", neighbours.related)}
          </>
        ) : fields.broader?.length || fields.related?.length ? (
          <>
            <dt className="text-zinc-500">Names</dt>
            <dd>
              {fields.broader?.length ?? 0} broader and{" "}
              {fields.related?.length ?? 0} related concepts
            </dd>
          </>
        ) : null}
        {[...(fields.exactMatch ?? []), ...(fields.closeMatch ?? [])].length ? (
          <>
            <dt className="text-zinc-500">Elsewhere</dt>
            <dd className="break-all">
              {[
                ...(fields.exactMatch ?? []),
                ...(fields.closeMatch ?? []),
              ].join(", ")}
            </dd>
          </>
        ) : null}
        {fields.schemaRef ? (
          <>
            <dt className="text-zinc-500">Its data</dt>
            <dd className="break-all">{fields.schemaRef}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}
