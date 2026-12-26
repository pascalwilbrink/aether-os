/**
 * Atlas's server-side configuration, from the environment (`.env.local`
 * locally; see `.env.example`). Only imported on the server: none of these
 * reach the browser (no `NEXT_PUBLIC_` prefix). Read when used (at request
 * time), not at build time, so a build needs no secrets.
 */
const production = () => process.env.NODE_ENV === "production";

function value(name: string, fallback: string): string {
  const configured = process.env[name];
  if (configured) {
    return configured;
  }
  if (!production()) {
    return fallback;
  }
  throw new Error(`${name} is not set (see .env.example)`);
}

export const config = {
  /** Pistis's issuer; Atlas signs people in there. */
  get pistisIssuer() {
    return value("PISTIS_ISSUER", "http://localhost:3003/oidc");
  },
  /** Atlas's client at Pistis: public, code flow with PKCE. */
  get clientId() {
    return value("ATLAS_CLIENT_ID", "atlas");
  },
  /** Where Atlas is reachable; the redirect URIs are built from it. */
  get url() {
    return value("ATLAS_URL", "http://localhost:3012");
  },
  /**
   * Encrypts the session cookie (at least 32 characters). Outside
   * production a fixed development value is used.
   */
  get sessionSecret() {
    const secret = value(
      "ATLAS_SESSION_SECRET",
      "development-only-atlas-session-secret-not-for-production",
    );
    if (secret.length < 32) {
      throw new Error("ATLAS_SESSION_SECRET must be at least 32 characters");
    }
    return secret;
  },
  /** Pistis's API: the issuer's origin unless set. */
  get pistisUrl() {
    return process.env.PISTIS_URL || new URL(this.pistisIssuer).origin;
  },
  /** Organizations, departments, teams, persons, memberships. */
  get polisUrl() {
    return value("POLIS_URL", "http://localhost:3001");
  },
  /** Agents and councils, counted on the dashboard (read only: they're managed in Iris). */
  get agoraUrl() {
    return value("AGORA_URL", "http://localhost:3008");
  },
  /** Work items, for projects' progress (read only). */
  get ergonUrl() {
    return value("ERGON_URL", "http://localhost:3013");
  },
  /** Department knowledge (read only). */
  get seshatUrl() {
    return value("SESHAT_URL", "http://localhost:3009");
  },
  /** Governed knowledge: resources, their stewards, scopes, versions and record. */
  get epistemeUrl() {
    return value("EPISTEME_URL", "http://localhost:3014");
  },
  /** The model catalogue, provider keys and usage (read only). */
  get pylonUrl() {
    return value("PYLON_URL", "http://localhost:3011");
  },
  /** The organization's tool servers, for an agent's tools (read only). */
  get hephaestusUrl() {
    return value("HEPHAESTUS_URL", "http://localhost:3002");
  },
  /** Policy sets, overseen on the Policies page (read only: written in Iris). */
  get themisUrl() {
    return value("THEMIS_URL", "http://localhost:3016");
  },
  /** Workflows and their runs, overseen on the Workflows page (read only). */
  get kairosUrl() {
    return value("KAIROS_URL", "http://localhost:3005");
  },
  /** Evaluators, suites and evaluations, overseen on the Evaluations page. */
  get kriterionUrl() {
    return value("KRITERION_URL", "http://localhost:3018");
  },
  /** The organization's audit log, on the Audit log page. */
  get mnemonUrl() {
    return value("MNEMON_URL", "http://localhost:3019");
  },
  /** The catalog of templates and starter kits, and their provisioning plans. */
  get archeionUrl() {
    return value("ARCHEION_URL", "http://localhost:3020");
  },
  /** Onboarding: creating an organization and setting it up, step by step; applying plans. */
  get initiumUrl() {
    return value("INITIUM_URL", "http://localhost:3015");
  },
  /** Connections to external systems: the GitHub App and its repositories. */
  get proxenosUrl() {
    return value("PROXENOS_URL", "http://localhost:3004");
  },
  /** Iris, where agents are created and managed; the dashboard links there. */
  get irisUrl() {
    return value("IRIS_URL", "http://localhost:3010");
  },
  get secureCookies() {
    return production();
  },
};
