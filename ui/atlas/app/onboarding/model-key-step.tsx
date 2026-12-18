"use client";

import { useState } from "react";

import type { ModelKeyRequest } from "@/lib/api/initium";
import { MODEL_PROVIDERS, modelKeyError } from "@/lib/onboarding";

import { modelKeyAction } from "./actions";
import { StepForm, type StepProps } from "./step-form";
import { FIELD, LABEL } from "./styles";

export function ModelKeyStep({ id, back, maySkip }: StepProps) {
  const [provider, setProvider] =
    useState<ModelKeyRequest["provider"]>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const request: ModelKeyRequest =
    provider === "ollama"
      ? { provider, baseUrl: baseUrl.trim() }
      : { provider, apiKey: apiKey.trim() };
  return (
    <StepForm
      check={() => modelKeyError(request)}
      submit={() => modelKeyAction(id, request)}
      back={back}
      skip={maySkip ? { id, step: "modelKey" } : undefined}
    >
      <fieldset>
        <legend className={LABEL}>Provider</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {MODEL_PROVIDERS.map(({ value, label, detail }) => (
            <label
              key={value}
              className="flex cursor-pointer items-center gap-4 rounded-xl border border-zinc-300 p-4 hover:border-zinc-400 has-checked:border-violet-500 has-checked:bg-violet-500/5 has-focus-visible:ring-2 has-focus-visible:ring-violet-500/40 dark:border-zinc-800 dark:hover:border-zinc-700 dark:has-checked:border-violet-500"
            >
              <span
                aria-hidden
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 font-semibold text-violet-700 dark:text-violet-300"
              >
                {label[0]}
              </span>
              <span className="flex-1">
                <span className="block font-medium">{label}</span>
                <span className="block text-sm text-zinc-500">{detail}</span>
              </span>
              <input
                type="radio"
                name="provider"
                value={value}
                checked={provider === value}
                onChange={() => {
                  setProvider(value);
                  setApiKey("");
                }}
                className="size-4 accent-violet-600"
              />
            </label>
          ))}
        </div>
      </fieldset>
      {provider === "ollama" ? (
        <label className={LABEL}>
          Server URL <span className="text-violet-500">*</span>
          <input
            type="url"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            maxLength={2000}
            placeholder="http://localhost:11434"
            className={`${FIELD} font-mono`}
          />
        </label>
      ) : (
        <label className={LABEL}>
          API key <span className="text-violet-500">*</span>
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            maxLength={1000}
            className={`${FIELD} font-mono`}
          />
          <span className="mt-2 block font-normal text-zinc-500">
            Kept in the platform&apos;s secret store and never shown again.
          </span>
        </label>
      )}
    </StepForm>
  );
}
