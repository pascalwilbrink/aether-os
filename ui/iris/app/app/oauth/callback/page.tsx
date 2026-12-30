import Link from "next/link";

/**
 * Where the Android app's sign-in comes back (`lib/app-links.ts`): on a
 * phone with the app, Android opens the app instead of this page. Shown in a
 * browser without it, or before the link is verified. The code in the
 * address is useless here (only the app holds its PKCE verifier), so it's
 * neither shown nor used.
 */
export default function AppSignInCallback() {
  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-xl font-semibold">Open the Aether-os app</h1>
      <p className="mt-4">
        This link finishes signing in to the Aether-os app on Android. Open it
        on the phone where the app is installed, or sign in from the app again.
      </p>
      <p className="mt-4">
        <Link href="/" className="underline">
          Go to Iris
        </Link>
      </p>
    </main>
  );
}
