/**
 * Android App Links for the companion app (`../../docs/push.md`, Signing
 * in): Iris's host vouches for the app, so its sign-in redirect
 * (`/app/oauth/callback`) opens the app instead of the browser. Android
 * fetches `/.well-known/assetlinks.json` and checks the app's package name
 * and signing certificate against it.
 */

/** The redirect the app signs in through (Pistis's `aether-android` client). */
export const APP_LINK_CALLBACK_PATH = "/app/oauth/callback";

/** A SHA-256 certificate fingerprint as Android prints it: `AB:CD:…`, 32 bytes. */
const FINGERPRINT = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;

/** A Java package name: `dev.aetheros.app`. */
const PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export interface AndroidApp {
  packageName: string;
  fingerprints: string[];
}

/**
 * The app Iris vouches for, from `ANDROID_APP_PACKAGE` and
 * `ANDROID_APP_CERT_FINGERPRINTS` (comma-separated; the release key's and
 * Play's app signing key's); null when either is unset, so no app is
 * claimed. A malformed value is an error, not a link that silently fails.
 */
export function androidApp(
  env: Record<string, string | undefined> = process.env,
): AndroidApp | null {
  const packageName = env.ANDROID_APP_PACKAGE?.trim();
  const fingerprints = (env.ANDROID_APP_CERT_FINGERPRINTS ?? "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  if (!packageName || !fingerprints.length) {
    return null;
  }
  if (!PACKAGE.test(packageName)) {
    throw new Error(
      `ANDROID_APP_PACKAGE ${packageName} isn't a package name such as dev.aetheros.app`,
    );
  }
  const wrong = fingerprints.find((value) => !FINGERPRINT.test(value));
  if (wrong) {
    throw new Error(
      `ANDROID_APP_CERT_FINGERPRINTS: ${wrong} isn't a SHA-256 fingerprint (32 hex bytes, colon-separated)`,
    );
  }
  return { packageName, fingerprints: [...new Set(fingerprints)] };
}

/** The Digital Asset Links statements: the app may handle Iris's links. */
export function assetLinks(app: AndroidApp) {
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: app.packageName,
        sha256_cert_fingerprints: app.fingerprints,
      },
    },
  ];
}
