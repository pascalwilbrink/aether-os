import { describe, expect, it } from "vitest";

import { androidApp, assetLinks } from "./app-links";

const PRINT = Array.from({ length: 32 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
).join(":");

describe("Android App Links", () => {
  it("claim no app until both the package and a fingerprint are set", () => {
    expect(androidApp({})).toBeNull();
    expect(androidApp({ ANDROID_APP_PACKAGE: "dev.aetheros.app" })).toBeNull();
    expect(androidApp({ ANDROID_APP_CERT_FINGERPRINTS: PRINT })).toBeNull();
  });

  it("vouch for the app's package and certificates", () => {
    const app = androidApp({
      ANDROID_APP_PACKAGE: "dev.aetheros.app",
      ANDROID_APP_CERT_FINGERPRINTS: ` ${PRINT.toLowerCase()} , ${PRINT}`,
    })!;
    expect(assetLinks(app)).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "dev.aetheros.app",
          sha256_cert_fingerprints: [PRINT],
        },
      },
    ]);
  });

  it("refuse a malformed package or fingerprint", () => {
    expect(() =>
      androidApp({
        ANDROID_APP_PACKAGE: "aetheros",
        ANDROID_APP_CERT_FINGERPRINTS: PRINT,
      }),
    ).toThrow(/package name/);
    expect(() =>
      androidApp({
        ANDROID_APP_PACKAGE: "dev.aetheros.app",
        ANDROID_APP_CERT_FINGERPRINTS: "AB:CD",
      }),
    ).toThrow(/SHA-256/);
  });
});
