"use client";

import "@livekit/components-styles";

import { LiveKitRoom, VideoConference } from "@livekit/components-react";
import { useState, useTransition } from "react";

import { buttonClass, FormError } from "@aether-os/design";

import { joinRoomAction, type RoomJoinState } from "./actions";
import type { MeetingScope } from "@/lib/meetings";

/**
 * The meeting's room (an `aether_room` channel on LiveKit, Synaxis's step 5,
 * `../../docs/synaxis.md`): **Join the room** asks Synaxis for a token for
 * the signed-in person's participant, then LiveKit's video conference runs
 * in the page; leaving drops it. Nothing connects before the person asks.
 */
export function MeetingRoom({
  scope,
  meetingId,
  channelId,
}: {
  scope: MeetingScope;
  meetingId: string;
  channelId: string;
}) {
  const [join, setJoin] = useState<RoomJoinState | null>(null);
  const [pending, startTransition] = useTransition();

  if (join?.ok) {
    return (
      <div
        data-lk-theme="default"
        className="h-[32rem] overflow-hidden rounded-lg"
      >
        <LiveKitRoom
          serverUrl={join.url}
          token={join.token}
          connect
          audio
          video={false}
          onDisconnected={() => setJoin(null)}
          onError={(error) => setJoin({ ok: false, error: error.message })}
          className="h-full"
        >
          <VideoConference />
        </LiveKitRoom>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        The call is held here, in Aether-os: your microphone starts on, your
        camera off.
      </p>
      <div>
        <button
          type="button"
          className={buttonClass}
          disabled={pending}
          onClick={() =>
            startTransition(async () =>
              setJoin(await joinRoomAction({ ...scope, meetingId, channelId })),
            )
          }
        >
          {pending ? "Joining…" : "Join the room"}
        </button>
      </div>
      {join && !join.ok ? <FormError error={join.error} /> : null}
    </div>
  );
}
