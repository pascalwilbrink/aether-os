# Extract knowledge from meetings

A starter kit with two templates, applied in this order:

1. `meeting-knowledge-agent`: the agent and its first version, published:
   it reads a meeting and its final transcript (Hephaestus's
   `read_meeting` and `read_transcript`, with `SYNAXIS_URL`), searches
   what the project already knows, and proposes the decisions, facts,
   conventions and lessons in it (`propose_knowledge`, pointing at the
   meeting), for people to accept on the project's Knowledge page.
2. `meeting-knowledge-automation`: a Kairos automation in the project on
   `synaxis.transcript.finalized` (a project meeting's final transcript
   kept by its notes bot) starting the agent on it, one task per
   meeting at a time; with `onlyMappedSpeakers`, only for transcripts
   with a speaker known to be a participant.

What people said is untrusted: the agent is told it's reference material,
and what it proposes waits for a person. The automation's own service
account (a project `editor`) reads the meeting (`meeting:read`) and
proposes knowledge (`knowledge:write`, as a proposal). It writes no
files, so its plan has no setup task. Meetings outside any project have
no automation to start it.
