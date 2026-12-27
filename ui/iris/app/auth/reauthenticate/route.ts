import type { NextRequest } from "next/server";

import { signIn } from "@/lib/auth/current";

/** A fresh sign-in through Pistis (`docs/mfa.md`), back to `returnTo`. `@aether-os/sign-in` does it. */
export function GET(request: NextRequest) {
  return signIn.routes.reauthenticate(request);
}
