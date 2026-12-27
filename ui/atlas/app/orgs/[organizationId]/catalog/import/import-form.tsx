"use client";

import { useState, useTransition } from "react";
import { unzipSync } from "fflate";

import {
  buttonClass,
  FormError,
  secondaryButtonClass,
} from "@aether-os/design";

import { packageFrom, zipEntries, type PackageFile } from "@/lib/kits";

import type { ImportResult } from "../actions";

/**
 * A package folder, or a zip of one (a version's **Download**, or the
 * folder zipped), chosen in the browser (its `archeion.yaml` at the root,
 * or in the zip's one folder), read here into Archeion's package (`packageFrom`: paths only the browser
 * knows), then **Check** (Archeion's validation, nothing kept) or
 * **Import** (the item found or created, the version added as a draft or
 * replacing the draft, and published when asked). Archeion's problems are
 * listed by file.
 */
export function ImportForm({
  check,
  importPackage,
}: {
  check: (files: PackageFile[]) => Promise<ImportResult>;
  importPackage: (
    files: PackageFile[],
    publish: boolean,
  ) => Promise<ImportResult>;
}) {
  const [files, setFiles] = useState<PackageFile[] | null>(null);
  const [result, setResult] = useState<ImportResult>({});
  const [publish, setPublish] = useState(false);
  const [pending, start] = useTransition();

  async function choose(list: FileList | null) {
    setResult({});
    setFiles(null);
    if (!list || list.length === 0) return;
    const read = await Promise.all(
      [...list].map(async (file) => ({
        path: file.webkitRelativePath || file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })),
    );
    show(packageFrom(read));
  }

  async function chooseZip(list: FileList | null) {
    setResult({});
    setFiles(null);
    const zip = list?.[0];
    if (!zip) return;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    } catch {
      setResult({ error: `${zip.name} isn't a zip that can be read.` });
      return;
    }
    show(packageFrom(zipEntries(entries)));
  }

  function show(made: ReturnType<typeof packageFrom>) {
    if ("error" in made) setResult({ error: made.error });
    else setFiles(made.files);
  }

  const checked = result.check;
  return (
    <div className="space-y-4">
      <label className="block text-sm">
        The package&apos;s folder
        <input
          type="file"
          // A folder, with every file's path in it (webkitRelativePath).
          {...{ webkitdirectory: "", directory: "" }}
          multiple
          onChange={(event) => void choose(event.target.files)}
          className="mt-1 block w-full text-sm"
        />
        <span className="text-xs text-zinc-500">
          The folder with archeion.yaml at its root, as in archeion/examples/.
          At most 500 files and 10 MiB.
        </span>
      </label>
      <label className="block text-sm">
        Or a zip of it
        <input
          type="file"
          accept=".zip,application/zip"
          onChange={(event) => void chooseZip(event.target.files)}
          className="mt-1 block w-full text-sm"
        />
        <span className="text-xs text-zinc-500">
          A package as Download gives it, or its folder zipped.
        </span>
      </label>
      {files ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {files.length} {files.length === 1 ? "file" : "files"} read.
        </p>
      ) : null}
      {checked ? (
        <div className="text-sm">
          <p className="font-medium">
            {checked.kind === "StarterKit"
              ? "A starter kit"
              : checked.kind === "Template"
                ? "A template"
                : "A package"}
            {checked.name ? ` ${checked.name}` : ""}
            {checked.version ? `, version ${checked.version}` : ""}:{" "}
            {checked.valid ? "valid." : "not valid."}
          </p>
          {checked.problems.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-red-700 dark:text-red-300">
              {checked.problems.map((problem, index) => (
                <li key={index}>
                  <span className="font-mono">{problem.path}</span>:{" "}
                  {problem.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={publish}
          onChange={(event) => setPublish(event.target.checked)}
        />
        Publish it once it&apos;s imported (a published version never changes;
        otherwise it stays a draft to publish later)
      </label>
      <FormError error={result.error} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!files || pending}
          className={secondaryButtonClass}
          onClick={() =>
            start(async () => setResult(await check(files as PackageFile[])))
          }
        >
          Check
        </button>
        <button
          type="button"
          disabled={!files || pending}
          className={buttonClass}
          onClick={() =>
            start(async () =>
              setResult(await importPackage(files as PackageFile[], publish)),
            )
          }
        >
          {pending ? "Working…" : "Import"}
        </button>
      </div>
    </div>
  );
}
