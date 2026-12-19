import { Suspense } from "react";

import { myMemberships } from "@/lib/api/polis";
import { requireSession } from "@/lib/auth/current";

import { Notice, SignOutButton } from "@aether-os/harmonia";
import { PublicShell } from "../components/public-shell";
import { CreateOrganizationForm } from "./create-organization-form";

/** Choosing an organization: each is a sign-in for a token scoped to it. */
export default function Organizations({ searchParams }: PageProps<"/orgs">) {
  return (
    <PublicShell>
      <section className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Your organizations</h1>
        <Suspense fallback={<p>Loading your organizations…</p>}>
          <OrganizationList searchParams={searchParams} />
        </Suspense>
      </section>
    </PublicShell>
  );
}

async function OrganizationList({
  searchParams,
}: Pick<PageProps<"/orgs">, "searchParams">) {
  const session = await requireSession("/orgs");
  const [{ error }, memberships] = await Promise.all([
    searchParams,
    myMemberships(session.accessToken, session.sub),
  ]);

  return (
    <>
      <Notice error={typeof error === "string" ? error : undefined} />
      <div className="flex items-center justify-between text-sm text-zinc-600 dark:text-zinc-400">
        <span>Signed in as {session.name}</span>
        <SignOutButton />
      </div>
      {memberships.items.length === 0 ? (
        <p className="text-zinc-600 dark:text-zinc-400">
          You&apos;re not in an organization yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:bg-panel dark:divide-zinc-800 dark:border-zinc-800">
          {memberships.items.map((membership) => (
            <li key={membership.id}>
              <a
                href={`/auth/sign-in?organization=${membership.organizationId}`}
                className="flex items-center justify-between px-6 py-4 hover:bg-zinc-50 dark:hover:bg-white/[0.02]"
              >
                <span>
                  <span className="font-medium">
                    {membership.organization.name}
                  </span>{" "}
                  <span className="text-sm text-zinc-500">
                    {membership.organization.slug}
                  </span>
                </span>
                <span className="text-sm text-zinc-500">
                  {membership.roles.join(", ")}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <CreateOrganizationForm />
    </>
  );
}
