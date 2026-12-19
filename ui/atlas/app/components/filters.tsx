"use client";

import { ChevronDownIcon, SearchIcon } from "@aether-os/harmonia";

const FIELD =
  "rounded-xl border border-zinc-200 bg-white text-sm outline-none focus:border-violet-400 dark:border-zinc-800 dark:bg-[#141418] dark:focus:border-violet-500/60";

/** A list's search box (filters as you type). */
export function SearchField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="relative min-w-64 flex-1">
      <span className="sr-only">{label}</span>
      <SearchIcon
        width={18}
        height={18}
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-zinc-400"
      />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className={`${FIELD} w-full py-3 pr-4 pl-11 placeholder:text-zinc-400`}
      />
    </label>
  );
}

/** A list's filter: a select styled like the search box. */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${FIELD} appearance-none py-3 pr-10 pl-4`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon
        width={16}
        height={16}
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-zinc-400"
      />
    </label>
  );
}
