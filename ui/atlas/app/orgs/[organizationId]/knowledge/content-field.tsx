"use client";

import { useRef, useState } from "react";

import { inputClass, secondaryButtonClass } from "@aether-os/harmonia";

/** Episteme takes at most 1 MiB. */
const MAX_BYTES = 1024 * 1024;

/** What a version says, in Markdown: typed, or read from a file in the browser. */
export function ContentField({ initial = "" }: { initial?: string }) {
  const [content, setContent] = useState(initial);
  const [error, setError] = useState<string>();
  const file = useRef<HTMLInputElement>(null);

  const read = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > MAX_BYTES) {
      setError("That file is larger than 1 MB.");
      return;
    }
    setError(undefined);
    setContent(await chosen.text());
  };

  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label htmlFor="content">
          What it says <span className="text-zinc-500">(Markdown)</span>
        </label>
        <input
          ref={file}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          aria-label="A Markdown file to read the text from"
          className="hidden"
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => file.current?.click()}
          className={secondaryButtonClass}
        >
          Use a Markdown file
        </button>
      </div>
      <textarea
        id="content"
        name="content"
        required
        rows={22}
        maxLength={MAX_BYTES}
        value={content}
        onChange={(event) => setContent(event.target.value)}
        className={`${inputClass} font-mono text-xs leading-relaxed`}
      />
      {error ? (
        <p role="alert" className="mt-1 text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
