import { describe, expect, it } from 'vitest';

import {
  defaultCapabilities,
  dispatchBackoffMs,
  failureFor,
  moveFor,
  retentionNeeded,
} from './bot-transitions.js';

const state = (status: string, subCode: string | null = null) =>
  ({ status, code: status, subCode }) as Parameters<typeof moveFor>[1];

describe('bot transitions', () => {
  it('moves a bot forward only', () => {
    expect(moveFor('requested', state('joining'))?.status).toBe('joining');
    expect(moveFor('dispatching', state('in_call'))?.status).toBe('in_call');
    expect(moveFor('in_call', state('joining'))).toBeNull();
    expect(moveFor('in_call', state('call_ended'))?.status).toBe('left');
    expect(moveFor('left', state('done'))).toBeNull();
    expect(moveFor('failed', state('in_call'))).toBeNull();
    expect(moveFor('joining', state('requested'))).toBeNull();
  });

  it('fails a bot with a reason from the provider', () => {
    expect(
      moveFor('waiting_room', state('failed', 'timeout_exceeded_waiting_room')),
    ).toEqual({
      status: 'failed',
      failure: {
        reason: 'not_admitted',
        detail: 'failed: timeout_exceeded_waiting_room',
      },
    });
    expect(failureFor(state('failed', 'meeting_not_found')).reason).toBe(
      'meeting_not_found',
    );
    expect(failureFor(state('failed', 'bot_kicked_from_call')).reason).toBe(
      'removed',
    );
    expect(failureFor(state('failed', null)).reason).toBe('provider_refused');
  });

  it('asks only for what the retention keeps', () => {
    expect(defaultCapabilities('transcript')).toEqual(['transcribe']);
    expect(defaultCapabilities('video')).toEqual([
      'transcribe',
      'record_audio',
      'record_video',
    ]);
    expect(retentionNeeded(['transcribe', 'record_audio'])).toBe('audio');
    expect(retentionNeeded(['record_video'])).toBe('video');
  });

  it('backs off doubling, at most five minutes', () => {
    expect([1, 2, 3].map(dispatchBackoffMs)).toEqual([10_000, 20_000, 40_000]);
    expect(dispatchBackoffMs(20)).toBe(300_000);
  });
});
