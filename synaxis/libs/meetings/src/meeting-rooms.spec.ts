import { createHash } from 'node:crypto';

import { AccessToken, TokenVerifier } from 'livekit-server-sdk';
import { describe, expect, it } from 'vitest';

import { LiveKitRooms, RoomWebhookRefusedError } from './meeting-rooms.js';

const KEY = 'APItest';
const SECRET = 'a-secret-of-at-least-thirty-two-characters';

/** A webhook as LiveKit signs it: a JWT whose `sha256` is the body's. */
async function signed(body: string, secret = SECRET) {
  const token = new AccessToken(KEY, secret);
  token.sha256 = createHash('sha256').update(body).digest('base64');
  return token.toJwt();
}

describe('LiveKitRooms', () => {
  const rooms = new LiveKitRooms('ws://localhost:7880', KEY, SECRET);

  it('signs a join token for one identity in one room', async () => {
    const jwt = await rooms.joinToken('synaxis-r', 'participant:p', 'Ada', 60);
    const claims = await new TokenVerifier(KEY, SECRET).verify(jwt);
    expect(claims).toMatchObject({
      sub: 'participant:p',
      name: 'Ada',
      video: {
        room: 'synaxis-r',
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
      },
    });
  });

  it('reads joins and leaves from signed webhooks only', async () => {
    const body = JSON.stringify({
      event: 'participant_joined',
      id: 'EV_1',
      createdAt: '1798538400',
      room: { name: 'synaxis-r' },
      participant: { identity: 'participant:p', name: 'Ada' },
    });
    expect(await rooms.webhook(body, await signed(body))).toEqual({
      kind: 'presence',
      eventId: 'EV_1',
      action: 'joined',
      roomName: 'synaxis-r',
      identity: 'participant:p',
      name: 'Ada',
      at: new Date(1798538400 * 1000),
    });
    await expect(
      rooms.webhook(body, await signed(body, `${SECRET}-other`)),
    ).rejects.toBeInstanceOf(RoomWebhookRefusedError);
    await expect(
      rooms.webhook(body, await signed(`${body} `)),
    ).rejects.toBeInstanceOf(RoomWebhookRefusedError);
    await expect(rooms.webhook(body, undefined)).rejects.toBeInstanceOf(
      RoomWebhookRefusedError,
    );
    const started = JSON.stringify({ event: 'room_started', id: 'EV_2' });
    expect(await rooms.webhook(started, await signed(started))).toBeNull();
    const ended = JSON.stringify({
      event: 'egress_ended',
      id: 'EV_3',
      egressInfo: { egressId: 'EG_1', roomName: 'synaxis-r' },
    });
    expect(await rooms.webhook(ended, await signed(ended))).toEqual({
      kind: 'recording_ended',
      egressId: 'EG_1',
    });
  });
});
