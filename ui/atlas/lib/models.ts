/**
 * The Models & providers page: Pylon's catalogue with each model's price,
 * its usage by the organization (today and this month) and the agents whose
 * published version uses it; the providers with the key their calls use;
 * searching and filtering in the browser. Tested (`models.test.ts`).
 */

type Status = "active" | "deprecated" | "retired";

export interface ModelRow {
  id: string;
  name: string;
  provider: string;
  model: string;
  kind: "chat" | "embedding";
  status: Status;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  /** USD per million tokens; null without a price. */
  inputPrice: string | null;
  outputPrice: string | null;
  /** USD; null without usage (or without a price for it). */
  costToday: number | null;
  costMonth: number | null;
  callsMonth: number;
  agents: { id: string; name: string }[];
}

interface UsageLike {
  group: string | null;
  modelCalls: number;
  costUsd: string | null;
}

const byModel = (usage: UsageLike[]) =>
  new Map(
    usage.flatMap((item) => (item.group ? [[item.group, item] as const] : [])),
  );

export function modelRows(
  models: {
    id: string;
    name: string;
    provider: string;
    model: string;
    kind: "chat" | "embedding";
    status: Status;
    contextWindow: number | null;
    maxOutputTokens: number | null;
    price: { inputPerMTok: string; outputPerMTok: string } | null;
  }[],
  today: UsageLike[],
  month: UsageLike[],
  /** Each active agent's published model. */
  agentModels: {
    agentId: string;
    name: string;
    provider: string;
    model: string;
  }[],
): ModelRow[] {
  const todayBy = byModel(today);
  const monthBy = byModel(month);
  const cost = (item: UsageLike | undefined) =>
    item?.costUsd == null ? null : Number(item.costUsd);
  const order: Record<Status, number> = {
    active: 0,
    deprecated: 1,
    retired: 2,
  };
  return models
    .map((model) => {
      const key = `${model.provider}/${model.model}`;
      return {
        id: model.id,
        name: model.name,
        provider: model.provider,
        model: model.model,
        kind: model.kind,
        status: model.status,
        contextWindow: model.contextWindow,
        maxOutputTokens: model.maxOutputTokens,
        inputPrice: model.price?.inputPerMTok ?? null,
        outputPrice: model.price?.outputPerMTok ?? null,
        costToday: cost(todayBy.get(key)),
        costMonth: cost(monthBy.get(key)),
        callsMonth: monthBy.get(key)?.modelCalls ?? 0,
        agents: agentModels
          .filter(
            (a) => a.provider === model.provider && a.model === model.model,
          )
          .map((a) => ({ id: a.agentId, name: a.name })),
      };
    })
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        a.provider.localeCompare(b.provider) ||
        a.name.localeCompare(b.name),
    );
}

export type ModelStatusFilter = Status | "all";

/** Models matching a search (name, model ID, provider), a provider and a status. */
export function filterModels(
  rows: ModelRow[],
  query: string,
  provider: string,
  status: ModelStatusFilter,
): ModelRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (provider === "all" || row.provider === provider) &&
      (status === "all" || row.status === status) &&
      (needle === "" ||
        [row.name, row.model, row.provider].some((text) =>
          text.toLowerCase().includes(needle),
        )),
  );
}

export interface ProviderRow {
  provider: string;
  models: number;
  /** The organization's own key (its last characters), else the platform's. */
  key:
    | {
        kind: "organization";
        hint: string | null;
        baseUrl: string | null;
        updatedAt: string;
      }
    | { kind: "platform" };
  /** Agents with a key of their own for it. */
  agentKeys: number;
}

export const PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "mistral",
  "ollama",
] as const;

export const PROVIDER_LABEL: Record<string, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  mistral: "Mistral",
  ollama: "Ollama",
};

export const providerLabel = (provider: string) =>
  PROVIDER_LABEL[provider] ?? provider;

/** Each provider Pylon can call: its active models and which key its calls use. */
export function providerRows(
  keys: {
    provider: string;
    scope: "organization" | "agent";
    hint: string | null;
    baseUrl: string | null;
    updatedAt: string;
  }[],
  models: { provider: string; status: Status }[],
): ProviderRow[] {
  return PROVIDERS.map((provider) => {
    const own = keys.find(
      (k) => k.provider === provider && k.scope === "organization",
    );
    return {
      provider,
      models: models.filter(
        (m) => m.provider === provider && m.status === "active",
      ).length,
      key: own
        ? {
            kind: "organization" as const,
            hint: own.hint,
            baseUrl: own.baseUrl,
            updatedAt: own.updatedAt,
          }
        : { kind: "platform" as const },
      agentKeys: keys.filter(
        (k) => k.provider === provider && k.scope === "agent",
      ).length,
    };
  });
}

export function modelTotals(rows: ModelRow[], providers: ProviderRow[]) {
  const sum = (values: (number | null)[]) =>
    values.some((v) => v !== null)
      ? values.reduce<number>((total, v) => total + (v ?? 0), 0)
      : null;
  return {
    active: rows.filter((row) => row.status === "active").length,
    ownKeys: providers.filter((p) => p.key.kind === "organization").length,
    costToday: sum(rows.map((row) => row.costToday)),
    costMonth: sum(rows.map((row) => row.costMonth)),
  };
}

/** "$4.82", "$0.0031" (small amounts keep their digits), or "—". */
export function usd(amount: number | null): string {
  if (amount === null) return "—";
  if (amount > 0 && amount < 0.01) return `$${amount.toPrecision(2)}`;
  return `$${amount.toFixed(2)}`;
}

/** "200K", "1M", "8,192". */
export function tokens(count: number | null): string {
  if (count === null) return "—";
  if (count >= 1_000_000 && count % 1_000_000 === 0)
    return `${count / 1_000_000}M`;
  if (count >= 1000 && count % 1000 === 0) return `${count / 1000}K`;
  return count.toLocaleString("en-US");
}

/** "$3" from "3.000000", "$0.25" from "0.25". */
export const price = (perMTok: string) => `$${Number(perMTok)}`;
