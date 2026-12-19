/** Shared form styling, so every form looks the same. */
export const inputClass =
  "mt-1 block w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 outline-none focus:border-violet-400 dark:border-zinc-700 dark:focus:border-violet-500/60";
export const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50";
/** The main thing to do on an overview page. */
export const largeButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-medium text-white shadow-lg shadow-violet-600/25 hover:bg-violet-500 disabled:opacity-60";
export const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-300 px-3.5 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
export const dangerButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 px-3.5 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950";

export function FormError({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {error}
    </p>
  ) : null;
}
