import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import {
  CheckCircleIcon,
  CloseIcon,
  LogoIcon,
  ThemeSwitch,
} from "@aether-os/design";

import { onboardingKits } from "@/lib/api/archeion";
import { currentOnboarding } from "@/lib/api/initium";
import { listInstallations, listRepositories } from "@/lib/api/proxenos";
import { connectResult } from "@/lib/github";
import { kitModelChoices } from "@/lib/kit-models";
import { parameterFields } from "@/lib/kits";
import { requireSession } from "@/lib/auth/current";
import {
  mayOpen,
  ONBOARDING_STEPS,
  statusOf,
  stepToShow,
  type Onboarding,
  type StepKey,
} from "@/lib/onboarding";
import { THEME_KEY } from "@/lib/theme";

import { GitHubStep, type InstallationOption } from "./github-step";
import { InvitationsStep } from "./invitations-step";
import { ModelKeyStep } from "./model-key-step";
import { OrganizationStep } from "./organization-step";
import {
  ProjectStep,
  type KitOption,
  type RepositoryChoices,
} from "./project-step";
import { Finished, Review } from "./review";
import { StructureStep } from "./structure-step";

export const metadata: Metadata = { title: "New organization · Atlas" };

/**
 * Setting up a new organization with Initium, step by step. Every step is
 * saved when it's sent, and the page shows what Initium has: leaving and
 * coming back goes on where the person was.
 */
export default function OnboardingPage({
  searchParams,
}: PageProps<"/onboarding">) {
  return (
    <div className="mx-auto flex min-h-screen max-w-4xl flex-col px-4 pb-12 sm:px-6">
      <header className="flex items-center justify-between py-6">
        <span className="flex items-center gap-2 font-semibold">
          <LogoIcon className="size-6 text-violet-600 dark:text-violet-400" />
          Atlas
        </span>
        <ThemeSwitch storageKey={THEME_KEY} />
      </header>
      <main className="rounded-2xl border border-zinc-200 bg-white shadow-2xl shadow-zinc-900/5 dark:border-zinc-800 dark:bg-[#141418] dark:shadow-black/40">
        <Suspense
          fallback={
            <p className="px-6 py-16 text-center text-zinc-500 sm:px-10">
              Loading…
            </p>
          }
        >
          <Wizard searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

async function Wizard({
  searchParams,
}: Pick<PageProps<"/onboarding">, "searchParams">) {
  const session = await requireSession("/onboarding");
  const onboarding = await currentOnboarding(session.accessToken);
  // The steps after the first need a token for the organization it made.
  if (
    onboarding?.organizationId &&
    session.organizationId !== onboarding.organizationId
  ) {
    redirect(
      `/auth/sign-in?organization=${onboarding.organizationId}&returnTo=${encodeURIComponent("/onboarding")}`,
    );
  }

  const query = await searchParams;
  const shown = stepToShow(onboarding, query.step);
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  const returned = connectResult(one(query.github), one(query.reason));
  const index = ONBOARDING_STEPS.findIndex((step) => step.key === shown);
  const { title, description } = ONBOARDING_STEPS[index];

  return (
    <>
      <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-6 py-8 sm:px-10 dark:border-zinc-800">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-violet-600 uppercase dark:text-violet-400">
            New organization
          </p>
          <h1 className="mt-3 text-3xl font-bold">{title}</h1>
          <p className="mt-2 text-zinc-600 dark:text-zinc-400">{description}</p>
        </div>
        <Link
          href="/orgs"
          aria-label={onboarding ? "Close: you can go on later" : "Close"}
          title={onboarding ? "Go on later" : undefined}
          className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <CloseIcon width={22} height={22} />
        </Link>
      </div>
      <Stepper onboarding={onboarding} shown={shown} />
      <Step
        key={shown}
        shown={shown}
        onboarding={onboarding}
        token={session.accessToken}
        back={
          index > 0
            ? `/onboarding?step=${ONBOARDING_STEPS[index - 1].key}`
            : undefined
        }
        next={`/onboarding?step=${ONBOARDING_STEPS[index + 1]?.key}`}
        returned={
          returned?.ok
            ? {
                ok: true,
                message:
                  "GitHub is connected. Choose where the project's repository goes.",
              }
            : returned
        }
      />
    </>
  );
}

function Stepper({
  onboarding,
  shown,
}: {
  onboarding: Onboarding | null;
  shown: StepKey;
}) {
  return (
    <nav
      aria-label="Steps"
      className="border-b border-zinc-200 px-6 py-5 sm:px-10 dark:border-zinc-800"
    >
      <ol className="flex flex-wrap justify-between gap-x-4 gap-y-3">
        {ONBOARDING_STEPS.map((step, index) => {
          const status = statusOf(onboarding, step.key);
          const active = step.key === shown;
          const content = (
            <>
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-full border text-sm ${
                  active
                    ? "border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-200"
                    : status === "done"
                      ? "border-emerald-600/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "border-zinc-300 text-zinc-500 dark:border-zinc-700"
                }`}
              >
                {status === "done" && !active ? (
                  <CheckCircleIcon width={16} height={16} />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={`text-sm ${
                  active
                    ? "font-medium"
                    : status === "done"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-zinc-500"
                }`}
              >
                {step.label}
                {status === "done" || status === "skipped" ? (
                  <span className="sr-only"> ({status})</span>
                ) : null}
              </span>
            </>
          );
          return (
            <li key={step.key} aria-current={active ? "step" : undefined}>
              {!active && mayOpen(onboarding, step.key) ? (
                <Link
                  href={`/onboarding?step=${step.key}`}
                  className="flex items-center gap-2.5 rounded-md hover:opacity-80"
                >
                  {content}
                </Link>
              ) : (
                <span className="flex items-center gap-2.5">{content}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Step({
  shown,
  onboarding,
  token,
  back,
  next,
  returned,
}: {
  shown: StepKey;
  onboarding: Onboarding | null;
  token: string;
  back?: string;
  next: string;
  returned: { ok: boolean; message: string } | null;
}) {
  if (!onboarding || shown === "organization") {
    const step = onboarding?.steps.organization;
    return onboarding && step?.status === "done" ? (
      <Finished step="organization" onboarding={onboarding} next={next} />
    ) : (
      <OrganizationStep name={step?.name ?? ""} slug={step?.slug ?? ""} />
    );
  }
  if (shown === "review") {
    return <Review onboarding={onboarding} back={back} />;
  }
  const { steps, id } = onboarding;
  const status = steps[shown].status;
  if (status === "done" || status === "skipped") {
    return (
      <Finished step={shown} onboarding={onboarding} back={back} next={next} />
    );
  }
  const common = { id, back, maySkip: status === "pending" };
  const departments =
    steps.structure.status === "done"
      ? steps.structure.departments.map(({ key, name }) => ({ key, name }))
      : [];
  switch (shown) {
    case "structure":
      return <StructureStep {...common} saved={steps.structure} />;
    case "project":
      return (
        <ProjectChoices
          token={token}
          organizationId={onboarding.organizationId!}
          github={steps.github}
          step={(kits, models, repositories) => (
            <ProjectStep
              {...common}
              departments={departments}
              kits={kits}
              models={models}
              repositories={repositories}
            />
          )}
        />
      );
    case "github":
      return (
        <GitHubChoices
          token={token}
          organizationId={onboarding.organizationId!}
          step={(installations) => (
            <GitHubStep
              {...common}
              organizationId={onboarding.organizationId!}
              installations={installations}
              returned={returned}
            />
          )}
        />
      );
    case "modelKey":
      return <ModelKeyStep {...common} />;
    case "invitations":
      return (
        <InvitationsStep
          {...common}
          departments={departments}
          saved={steps.invitations.invitations}
        />
      );
  }
}

/**
 * The project step with the kits it may start from and Pylon's models for
 * their model field; without Archeion or Pylon it goes on without them.
 */
async function ProjectChoices({
  token,
  organizationId,
  github,
  step,
}: {
  token: string;
  organizationId: string;
  github: Onboarding["steps"]["github"];
  step: (
    kits: KitOption[] | null,
    models: Awaited<ReturnType<typeof kitModelChoices>>,
    repositories: RepositoryChoices | null,
  ) => ReactNode;
}) {
  const [kits, models, repositories] = await Promise.all([
    onboardingKits(token, organizationId).then(
      (found) =>
        found.map(
          ({ kit, version, needsSetupAgent }): KitOption => ({
            needsSetupAgent,
            versionId: version.id,
            name: kit.displayName,
            version: version.version,
            description: kit.description,
            shared: kit.organizationId === null,
            fields: parameterFields(version.parametersSchema),
          }),
        ),
      (error: unknown) => {
        unstable_rethrow(error);
        return null;
      },
    ),
    kitModelChoices(token),
    repositoryChoices(token, organizationId, github),
  ]);
  return step(kits, models, repositories);
}

/**
 * The repositories a kit's project may get, from the GitHub step's
 * installation: its repositories, and a new one on a GitHub organization.
 * Null without the step (or Proxenos).
 */
async function repositoryChoices(
  token: string,
  organizationId: string,
  github: Onboarding["steps"]["github"],
): Promise<RepositoryChoices | null> {
  if (github.status !== "done" || !github.installationId) return null;
  const installationId = github.installationId;
  const existing = await listRepositories(token, organizationId).then(
    (found) =>
      found
        .filter((repository) => repository.installationId === installationId)
        .map(({ id, fullName }) => ({ id, fullName })),
    (error: unknown) => {
      unstable_rethrow(error);
      return [];
    },
  );
  return {
    account: github.account ?? "",
    mayCreate: github.accountType === "Organization",
    existing,
  };
}

/** The organization's active installations; null when Proxenos doesn't answer. */
async function GitHubChoices({
  token,
  organizationId,
  step,
}: {
  token: string;
  organizationId: string;
  step: (installations: InstallationOption[] | null) => ReactNode;
}) {
  const installations = await listInstallations(token, organizationId).then(
    (found) =>
      found
        .filter((installation) => installation.status === "active")
        .map(
          ({ id, account }): InstallationOption => ({
            id,
            login: account.login,
            type: account.type,
          }),
        ),
    (error: unknown) => {
      unstable_rethrow(error);
      return null;
    },
  );
  return step(installations);
}
