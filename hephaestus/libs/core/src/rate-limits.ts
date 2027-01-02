import type { RateLimitRule } from '@aether-os/krepis';

/**
 * Hephaestus's rate limits (`../docs/api.md`, Rate limiting), on what
 * starts paid work: each changeable by name with `RATE_LIMITS`. Routes
 * without one have the default (`RATE_LIMIT_DEFAULT`, per caller).
 */
export const RATE_LIMITS = {
  /** Creating tasks, directly or from a template: they run agents. */
  tasksCreate: [
    { name: 'tasks.create', limit: 120, windowSeconds: 60, per: 'principal' },
    {
      name: 'tasks.create.organization',
      limit: 600,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
  /** Starting sessions. */
  sessionsCreate: [
    { name: 'sessions.create', limit: 30, windowSeconds: 60, per: 'principal' },
  ],
  /** A session's runs: each is a turn of model calls. */
  sessionsRun: [
    { name: 'sessions.run', limit: 30, windowSeconds: 60, per: 'principal' },
    {
      name: 'sessions.run.organization',
      limit: 300,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
  /**
   * Agents called over AG-UI with an API key (docs/agent-calls.md): each
   * call is a turn of model calls, and may open a session.
   */
  agentsInvoke: [
    { name: 'agents.invoke', limit: 60, windowSeconds: 60, per: 'principal' },
    {
      name: 'agents.invoke.organization',
      limit: 300,
      windowSeconds: 60,
      per: 'organization',
    },
  ],
  /** Reports from routines' runs refused (no run, a wrong token), per address. */
  routineReportsRefused: [
    {
      name: 'routine-runs.report.refused',
      limit: 60,
      windowSeconds: 60,
      per: 'address',
      failuresOnly: true,
    },
  ],
  /** Routines' downloads of their files refused, per address. */
  routineInputsRefused: [
    {
      name: 'routine-runs.inputs.refused',
      limit: 60,
      windowSeconds: 60,
      per: 'address',
      failuresOnly: true,
    },
  ],
} satisfies Record<string, RateLimitRule[]>;
