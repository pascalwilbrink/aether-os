"use client";

import { slugify } from "@/lib/onboarding";

import { FIELD, LABEL } from "./styles";

export interface Named {
  name: string;
  slug: string;
}

/** The next name and slug: the slug follows the name until it's changed itself. */
export const renamed = (before: Named, name: string): Named => ({
  name,
  slug: before.slug === slugify(before.name) ? slugify(name) : before.slug,
});

/** A name and its slug, side by side. */
export function NameFields({
  what,
  placeholder,
  value,
  onChange,
}: {
  what: string;
  placeholder: string;
  value: Named;
  onChange: (value: Named) => void;
}) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <label className={LABEL}>
        {what} name <span className="text-violet-500">*</span>
        <input
          autoFocus
          required
          value={value.name}
          onChange={(event) => onChange(renamed(value, event.target.value))}
          maxLength={200}
          placeholder={placeholder}
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        Slug <span className="text-violet-500">*</span>
        <input
          required
          value={value.slug}
          onChange={(event) =>
            onChange({ ...value, slug: event.target.value.toLowerCase() })
          }
          maxLength={63}
          spellCheck={false}
          className={`${FIELD} font-mono`}
        />
      </label>
    </div>
  );
}
