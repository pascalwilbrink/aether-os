import Link from "next/link";

import { ArrowRightIcon } from "@aether-os/design";

import { config } from "@/lib/config";

import {
  ONBOARDING_STEPS,
  providerLabel,
  type Onboarding,
  type StepKey,
} from "@/lib/onboarding";

import { FinishForm } from "./finish-form";
import { Footer } from "./step-form";
import { PRIMARY } from "./styles";

type SavedStep = Exclude<StepKey, "review">;

/** A done or skipped step: what it made, read only. */
export function Finished({
  step,
  onboarding,
  back,
  next,
}: {
  step: SavedStep;
  onboarding: Onboarding;
  back?: string;
  next: string;
}) {
  return (
    <>
      <div className="px-6 py-8 sm:px-10">
        <div className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
          <Summary step={step} onboarding={onboarding} />
        </div>
        <p className="mt-4 text-sm text-zinc-500">
          {onboarding.steps[step].status === "skipped"
            ? "You can still do this later, once you've finished here."
            : "This is saved. You can change it once you've finished here."}
        </p>
      </div>
      <Footer back={back}>
        <Link href={next} className={PRIMARY}>
          Continue
          <ArrowRightIcon width={18} height={18} />
        </Link>
      </Footer>
    </>
  );
}

/** Every step with what it made, and the button that finishes. */
export function Review({
  onboarding,
  back,
}: {
  onboarding: Onboarding;
  back?: string;
}) {
  return (
    <FinishForm id={onboarding.id} back={back}>
      <dl className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {ONBOARDING_STEPS.map(({ key, label }) =>
          key === "review" ? null : (
            <div
              key={key}
              className="grid gap-2 px-5 py-4 sm:grid-cols-[9rem_1fr]"
            >
              <dt className="text-sm text-zinc-500">{label}</dt>
              <dd>
                <Summary step={key} onboarding={onboarding} />
              </dd>
            </div>
          ),
        )}
      </dl>
    </FinishForm>
  );
}

const OUTCOMES = {
  pending: "not invited yet",
  invited: "invited",
  member: "has access",
} as const;

function Summary({
  step,
  onboarding: { steps, organizationId },
}: {
  step: SavedStep;
  onboarding: Onboarding;
}) {
  if (steps[step].status === "skipped") {
    return <p className="text-zinc-500">Skipped</p>;
  }
  switch (step) {
    case "organization":
      return (
        <Item name={steps.organization.name} detail={steps.organization.slug} />
      );
    case "structure": {
      const names = new Map(
        steps.structure.departments.map(({ key, name }) => [key, name]),
      );
      return (
        <ul className="space-y-1">
          {steps.structure.departments.map((department) => (
            <li key={department.key}>
              <Item name={department.name} detail="Department" />
            </li>
          ))}
          {steps.structure.teams.map((team) => (
            <li key={team.key}>
              <Item
                name={team.name}
                detail={[
                  "Team",
                  ...team.departmentKeys.map((key) => names.get(key)),
                ].join(" · ")}
              />
            </li>
          ))}
        </ul>
      );
    }
    case "project": {
      const { projectId, starterKit } = steps.project;
      return (
        <>
          <Item
            name={steps.project.name}
            detail={
              starterKit
                ? `${steps.project.slug} · started from a kit`
                : steps.project.slug
            }
          />
          {starterKit?.setupTaskId && projectId && organizationId ? (
            <p className="mt-1 text-sm">
              <a
                href={`${config.irisUrl}/orgs/${organizationId}/projects/${projectId}/tasks/${starterKit.setupTaskId}`}
                className="text-sky-700 underline-offset-2 hover:underline dark:text-sky-400"
              >
                Its setup task, in Iris
              </a>{" "}
              <span className="text-zinc-500">
                writes the kit’s files and finishes the setup.
              </span>
            </p>
          ) : null}
        </>
      );
    }
    case "github":
      return (
        <Item
          name={steps.github.account}
          detail={
            steps.github.accountType === "Organization"
              ? "GitHub organization"
              : "GitHub account"
          }
        />
      );
    case "modelKey":
      return (
        <Item
          name={providerLabel(steps.modelKey.provider)}
          detail="Connected"
        />
      );
    case "invitations":
      return (
        <ul className="space-y-1">
          {steps.invitations.invitations.map((person) => (
            <li key={person.email}>
              <Item
                name={person.name}
                detail={`${person.email} · ${person.role} · ${OUTCOMES[person.outcome]}`}
              />
            </li>
          ))}
        </ul>
      );
  }
}

function Item({
  name,
  detail,
}: {
  name: string | null;
  detail: string | null;
}) {
  return (
    <p>
      <span className="font-medium">{name}</span>{" "}
      <span className="text-sm text-zinc-500">{detail}</span>
    </p>
  );
}
