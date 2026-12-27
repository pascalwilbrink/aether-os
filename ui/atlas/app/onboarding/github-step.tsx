"use client";

import { useState, useTransition } from "react";

import { connectGitHubAction, githubAction } from "./actions";
import { StepForm, type StepProps } from "./step-form";
import { LABEL, QUIET } from "./styles";

/** An installation the organization may choose (an active one). */
export interface InstallationOption {
  id: string;
  login: string;
  type: "Organization" | "User";
}

/**
 * Connecting GitHub (Proxenos's GitHub App, installed on GitHub and brought
 * back here with `?github=`), then choosing the installation the first
 * project's repository goes in. A kit's project can then link one of its
 * repositories or, on a GitHub organization, get a new one.
 */
export function GitHubStep({
  id,
  back,
  maySkip,
  organizationId,
  installations,
  returned,
}: StepProps & {
  organizationId: string;
  /** Null when Proxenos doesn't answer. */
  installations: InstallationOption[] | null;
  /** What GitHub's return said, or null on an ordinary visit. */
  returned: { ok: boolean; message: string } | null;
}) {
  const [chosen, setChosen] = useState(
    installations?.length === 1 ? installations[0].id : "",
  );
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connecting, startConnecting] = useTransition();
  const connect = () =>
    startConnecting(async () => {
      setConnectError(null);
      const { error } = await connectGitHubAction(organizationId);
      if (error) setConnectError(error);
    });

  return (
    <StepForm
      check={() =>
        chosen ? null : "Connect GitHub and choose where, or skip this step."
      }
      submit={() => githubAction(id, chosen)}
      back={back}
      skip={maySkip ? { id, step: "github" } : undefined}
    >
      {returned ? (
        <p
          role={returned.ok ? "status" : "alert"}
          className={`rounded-xl border px-4 py-3 text-sm ${
            returned.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
          }`}
        >
          {returned.message}
        </p>
      ) : null}
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Aether-os works in GitHub through its GitHub App. Install it on your
        GitHub organization (or your own account), choose which repositories it
        may use, and you&apos;re brought back here. On an organization, a
        starter kit can also create the project&apos;s repository.
      </p>
      {installations === null ? (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          GitHub connections can&apos;t be shown right now. Skip this step and
          connect GitHub later on the Integrations page.
        </p>
      ) : installations.length > 0 ? (
        <fieldset>
          <legend className={LABEL}>
            Where the project&apos;s repository goes
          </legend>
          <div className="mt-2 space-y-2">
            {installations.map((installation) => (
              <label
                key={installation.id}
                className="flex cursor-pointer items-center gap-4 rounded-xl border border-zinc-300 p-4 hover:border-zinc-400 has-checked:border-violet-500 has-checked:bg-violet-500/5 dark:border-zinc-800 dark:hover:border-zinc-700 dark:has-checked:border-violet-500"
              >
                <span className="flex-1">
                  <span className="block font-medium">
                    {installation.login}
                  </span>
                  <span className="block text-sm text-zinc-500">
                    {installation.type === "Organization"
                      ? "GitHub organization: kits can create repositories here"
                      : "Personal account: kits can use its repositories"}
                  </span>
                </span>
                <input
                  type="radio"
                  name="installation"
                  value={installation.id}
                  checked={chosen === installation.id}
                  onChange={() => setChosen(installation.id)}
                  className="size-4 accent-violet-600"
                />
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {installations !== null ? (
        <div>
          <button
            type="button"
            onClick={connect}
            disabled={connecting}
            className={`${QUIET} border border-zinc-300 dark:border-zinc-700`}
          >
            {connecting
              ? "Opening GitHub…"
              : installations.length > 0
                ? "Connect another GitHub account"
                : "Connect GitHub"}
          </button>
          {connectError ? (
            <p
              role="alert"
              className="mt-2 text-sm text-rose-700 dark:text-rose-300"
            >
              {connectError}
            </p>
          ) : null}
        </div>
      ) : null}
    </StepForm>
  );
}
