import { describe, expect, it } from 'vitest';

import { callLink } from './call-platform.js';

describe('callLink', () => {
  it.each([
    ['https://us02web.zoom.us/j/123?pwd=x', 'zoom'],
    ['https://meet.google.com/abc-defg-hij', 'google_meet'],
    ['https://teams.microsoft.com/l/meetup-join/1', 'microsoft_teams'],
    ['https://teams.live.com/meet/1', 'microsoft_teams'],
    ['https://call.example.com/room', 'other'],
  ])('reads the platform of %s', (url, platform) => {
    expect(callLink(url)?.platform).toBe(platform);
  });

  it.each([
    'http://meet.google.com/abc',
    'https://user:secret@zoom.us/j/1',
    'not a link',
    'javascript:alert(1)',
  ])('refuses %s', (url) => {
    expect(callLink(url)).toBeNull();
  });
});
