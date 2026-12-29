import { z } from 'zod';

import { zAuthEnv, zRateLimitEnv } from '@aether-os/krepis';

/** Synaxis's environment, validated at startup; see `.env.example`. */
export const zEnv = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3021),
  /** Synaxis's own Postgres database: meetings and their settings. */
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** RabbitMQ: Synaxis's events go out to it, Polis's arrive from it. */
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  /** How often the relay publishes waiting events; 0 turns it off. */
  OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
  /** Pistis, whose access tokens every request needs. */
  ...zAuthEnv.shape,
  /**
   * Rate limits (`../docs/api.md`, Rate limiting): `RATE_LIMITS` changes
   * them by name, `TRUST_PROXY` says whose `X-Forwarded-For` to believe.
   */
  ...zRateLimitEnv.shape,
  /** Requests per caller and minute; 0 turns it off. */
  RATE_LIMIT_DEFAULT: z.coerce.number().int().min(0).default(600),
  /** Polis's API: organizations, projects, persons, departments and teams (with Synaxis's own token). */
  POLIS_URL: z.url({ protocol: /^https?$/ }),
  /**
   * Proxenos's API: the meeting bots Synaxis sends (Recall.ai), with its own
   * token (`platform:read`, `platform:manage`). Without it no bot is sent
   * (`MEETING_PROVIDER_UNAVAILABLE`).
   */
  PROXENOS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Loculus's API: recordings and transcripts as the organization's own
   * files (its own token, `files:manage`). Without it bots' media isn't
   * fetched.
   */
  LOCULUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Hephaestus's API: meetings' conversations with agents, in its sessions
   * (its own token, `platform:read`, `platform:manage`). Without it a meeting
   * has no `aether_text` channel.
   */
  HEPHAESTUS_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Synaxis's own address as the internet reaches it (no path), for
   * Recall.ai's live transcripts (`…/v1/recall/realtime/{botId}/`); Recall
   * only calls `https`. Without it no bot has a live transcript
   * (`MEETING_LIVE_TRANSCRIPT_UNAVAILABLE`).
   */
  SYNAXIS_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * LiveKit, where `aether_room` channels' rooms are (docs/synaxis.md, Live
   * transcripts and rooms): its address as browsers reach it (`wss://`,
   * `ws://` locally; the server API is the same address over HTTP) and
   * Synaxis's API key and secret, which also sign its webhooks. Without
   * them a meeting has no room.
   */
  LIVEKIT_URL: z.url({ protocol: /^wss?$/ }).optional(),
  LIVEKIT_API_KEY: z.string().min(1).optional(),
  LIVEKIT_API_SECRET: z.string().min(32).optional(),
  /**
   * Echo, the rooms' transcriber (docs/synaxis.md, Live transcripts and
   * rooms; its own token, `platform:manage`): asked to transcribe each live
   * room, it sends what it hears back as live segments. Without it rooms
   * have no transcript.
   */
  ECHO_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * Rooms' recordings (LiveKit's egress): the S3-compatible bucket egress
   * writes them to (its own configuration), read here once and moved into
   * Loculus. Without the bucket, rooms aren't recorded.
   */
  ROOM_RECORDINGS_S3_BUCKET: z.string().min(1).optional(),
  /** The bucket's S3 endpoint as Synaxis reaches it; AWS's own without it. */
  ROOM_RECORDINGS_S3_ENDPOINT: z.url().optional(),
  ROOM_RECORDINGS_S3_REGION: z.string().min(1).default('us-east-1'),
  ROOM_RECORDINGS_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  ROOM_RECORDINGS_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /** How often each instance's dispatcher looks at bots due (ms); 0 turns it off (tests). */
  BOT_DISPATCH_POLL_MS: z.coerce.number().int().nonnegative().default(5000),
  /** The largest recording or transcript fetched from a provider, in bytes. */
  MEETING_MEDIA_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(4 * 1024 * 1024 * 1024),
  /** Synaxis's own client at Pistis (client credentials: `platform:read`, `platform:manage`, `files:manage`). */
  PISTIS_CLIENT_ID: z.string().min(1).default('synaxis'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  /** How often each instance reads new meeting changes for its streams (ms); 0 turns the poller off (tests). */
  MEETING_STREAM_POLL_MS: z.coerce.number().int().nonnegative().default(500),
  /** How long a meeting's changes are kept for its stream, in hours. */
  MEETING_CHANGES_RETENTION_HOURS: z.coerce
    .number()
    .int()
    .positive()
    .default(24),
});

export type Env = z.infer<typeof zEnv>;
