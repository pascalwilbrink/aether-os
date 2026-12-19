# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Harmonia

`@aether-os/harmonia` is Aether-os's design system (see `../../CLAUDE.md`): the shared look of its user interfaces, so Iris (`../iris`) and Atlas (`../atlas`) look alike without copying each other; where they differed, Atlas's look is the reference. It holds only what has nothing to do with any one service:

- `theme.css`: the theme for Tailwind CSS v4, imported after `tailwindcss` (`@import "@aether-os/harmonia/theme.css"`). Dark mode follows the person's choice, a class on `<html>` (`light`, `dark` or `system`, which follows `prefers-color-scheme`), through a redefined `dark:` variant; it also tells Tailwind (`@source`) to read the package's built components for their classes.
- `theme.ts`: `Theme`, `themeOf` (a stored value, or `system`) and `themeScript(storageKey)`, the script an app puts in its `<head>` so the stored theme is on `<html>` before the first paint.
- `theme-switch.tsx`: `ThemeSwitch` (light, dark or the system's, remembered under the app's `storageKey`).
- `stored-value.ts`: `useStoredValue` / `storeValue`, a value remembered in the browser (`localStorage`) as React state that follows other tabs, through `useSyncExternalStore`.
- `form.tsx`: the form styles (`inputClass`, `buttonClass`, `secondaryButtonClass`, `dangerButtonClass`, and `largeButtonClass` for an overview's main action) and `FormError`; `form-status.tsx`: a form's error, or that it was saved.
- `styles.ts`: what isn't worth a component: `cardClass`, `cardLinkClass` (a card that is a link), `pillClass` with `toneClass` (the colours of a status: `neutral`, `active`, `accent`, `waiting`, `good`, `bad`), `tabsClass` and `tabClass`. Violet is the accent; `dark:bg-panel` (`theme.css`) is the surface of cards on a dark page.
- `section-nav.tsx`: `SectionNav`, a long page's sections listed beside the one shown, picked by the address's `#` (`sectionOfHash`, tested); `section-layout.tsx`: `SectionLayout`, the same look for sections that are links (with `sideLinkClass`). `Tabs` (`detail.tsx`) is for a page's main tabs (`?tab=`).
- `page.tsx`: `PageHeader`, `FormPage` (a page of its own for adding something), `CardGrid` (an overview's cards), `FilterChip`, `Section`, `Card`, `LinkList`, `ArchivedBadge`, `Loading`; `detail.tsx`: a detail page's parts (`BackLink`, `DetailHeader`, `StatTiles`, `Tabs`, `Panel`, `Rows`, `Facts`, `Empty`, `DetailSkeleton`, …).
- `overview.tsx`: what an overview page has around its cards or table: `Breadcrumbs` (or `PageHeader`'s `breadcrumbs`), `ListToolbar`, `NoItems`, `Pill`, `ProgressBar`, `OverviewSkeleton`. `table.tsx`: `DataTable` (columns, rows, an empty text, a footer), with `NameCell` (its `href` makes the whole row the link) and `None`; `pager.tsx`: `Pager`, its footer for rows paged in the browser. Never write a `<table>` in an app. `avatar.tsx`: `Avatar`, `AvatarStack`, `IconTile`.
- `sidebar.tsx`: `Sidebar` and its parts (`SidebarGroup`, `SidebarLink`, `OrganizationSwitcher`, `UserMenu`, `SidebarPlaceholder`, …); an app gives it its links, its logo and the `storageKey` it remembers collapsing under.
- `lists.ts`: pure helpers for lists (`pageOf`, `tintOf`, `plural`, `tabFrom`, `initials`, tested). An app's own pure helpers import them from `@aether-os/harmonia/lists`: the main entry needs `next/link`, which tests in Node can't load.
- `markdown.tsx`: `Markdown`, at `@aether-os/harmonia/markdown` so only pages that show Markdown load it: no HTML, no remote images (the text may come from anyone).
- `action-button.tsx` (one button for one Server Function, `variant` primary, secondary or danger, with a confirmation), `create-dialog.tsx`, `filters.tsx` (`SearchField`, `FilterSelect`), `use-dismiss.ts`.
- `public-shell.tsx` (an app's pages outside an organization), `notice.tsx` (the sign-in flow's errors; an app adds its own), `sign-out.tsx`.
- `icons.tsx`: the line icons (24×24, stroked with the current colour), no icon library.

A component that knows what a task, an agent or a department is stays in its app, as do calls to services and permission checks. Signing in is `../sign-in`.

Next is a peer dependency (the components link with `next/link`). Keep the development dependencies that pick its copy (`next`, `react-dom`, `@types/node`) the same as the apps': a different set gives Harmonia a second copy of Next, and its links then miss the app's router. `realpath ui/*/node_modules/next` must print one path.

## Commands

```bash
pnpm install    # from the workspace root (../../); builds the package (`prepare`)
pnpm build      # tsc -> dist/ (ESM + .d.ts; "use client" kept)
pnpm dev        # tsc --watch
pnpm lint       # type-check
pnpm test       # vitest: src/**/*.test.ts
```

Consumers depend on it with `workspace:*` and import the built package (`@aether-os/harmonia`, `dist/`), never `src/`, so it stays publishable like Krepis. After changing it, `pnpm build` here (or `pnpm dev`) before the app sees it. React is a peer dependency (the app's copy).
