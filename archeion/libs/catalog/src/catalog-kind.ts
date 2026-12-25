import type { PackageKind } from '@archeion/packages';

/** What the catalog holds: templates and starter kits, in the same tables. */
export type CatalogKind = 'template' | 'starter_kit';

export interface CatalogKindInfo {
  /** For messages: `Template`, `Starter kit`. */
  label: string;
  /** The events' prefix (`template.created`, `starter-kit-version.published`). */
  events: 'template' | 'starter-kit';
  /** The manifest's `kind`. */
  manifest: PackageKind;
  /** A dependency's `ref` prefix. */
  ref: 'template' | 'starter-kit';
}

export const CATALOG_KINDS: Readonly<Record<CatalogKind, CatalogKindInfo>> = {
  template: {
    label: 'Template',
    events: 'template',
    manifest: 'Template',
    ref: 'template',
  },
  starter_kit: {
    label: 'Starter kit',
    events: 'starter-kit',
    manifest: 'StarterKit',
    ref: 'starter-kit',
  },
};

/** The kind a dependency's `ref` names. */
export function kindOfRef(ref: 'template' | 'starter-kit'): CatalogKind {
  return ref === 'template' ? 'template' : 'starter_kit';
}
