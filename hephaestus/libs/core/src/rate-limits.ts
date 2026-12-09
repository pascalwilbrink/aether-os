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
} satisfies Record<string, RateLimitRule[]>;
