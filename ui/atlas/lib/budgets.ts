import type { components } from "./api/generated/pylon-api";

/**
 * Budgets for model calls (Pylon, docs/models.md): the organization's,
 * each project's and each agent's per calendar month (UTC). Limits are
 * strings of US dollars, as the API takes them.
 */
export type Budget = components["schemas"]["BudgetResponse"];

/** US dollars as the API takes them: up to 9 digits, up to 6 decimals. */
const USD = /^\d{1,9}(\.\d{1,6})?$/;

/**
 * A limit from a form field: empty means no limit; `$`, spaces and
 * thousands separators are allowed (`$1,000.50`). Otherwise what's wrong.
 */
export function parseLimit(
  text: string | undefined,
): { limitUsd: string | null } | { error: string } {
  const value = (text ?? "").replace(/[\s$,]/g, "");
  if (!value) return { limitUsd: null };
  if (!USD.test(value)) {
    return {
      error:
        "A limit is an amount in US dollars, like 25 or 12.50 (at most 6 decimals).",
    };
  }
  return { limitUsd: value };
}

/** What a form field starts from: the limit without trailing zeros, or empty for none. */
export function limitField(budget: Pick<Budget, "limitUsd">): string {
  if (budget.limitUsd === null) return "";
  return budget.limitUsd.includes(".")
    ? budget.limitUsd.replace(/\.?0+$/, "")
    : budget.limitUsd;
}

/** "$1.25", "$0.0031" (small amounts keep four decimals), "$0". */
export function dollars(amount: string): string {
  const value = Number(amount);
  if (value === 0) return "$0";
  if (value < 0.0001) return "< $0.0001";
  return `$${value.toFixed(value >= 1 ? 2 : 4)}`;
}

export type BudgetTone = "none" | "ok" | "warning" | "exceeded";

/**
 * A budget as people read it: what was spent, against what, how much of it
 * (a whole percentage, capped at 100 for the bar), and whether it's close
 * (the threshold) or used up.
 */
export function budgetSummary(budget: Budget): {
  spent: string;
  limit: string;
  percent: number | null;
  tone: BudgetTone;
} {
  const spent = dollars(budget.spentUsd);
  if (budget.limitUsd === null) {
    return { spent, limit: "No limit", percent: null, tone: "none" };
  }
  const limit = Number(budget.limitUsd);
  const used = Number(budget.spentUsd);
  const percent =
    limit === 0 ? 100 : Math.min(100, Math.floor((used / limit) * 100));
  const tone =
    used >= limit
      ? "exceeded"
      : percent >= budget.thresholdPercent
        ? "warning"
        : "ok";
  return { spent, limit: dollars(budget.limitUsd), percent, tone };
}

/** Rows of a spend table, the most spent first (then by name). */
export function spendRows<T extends { name: string; budget: Budget }>(
  rows: T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.budget.spentUsd) - Number(a.budget.spentUsd) ||
      a.name.localeCompare(b.name),
  );
}
