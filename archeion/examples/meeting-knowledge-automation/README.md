# Extract knowledge when a transcript is final

A Kairos automation on `synaxis.transcript.finalized` starting the
`meeting-knowledge` kit's agent on the meeting, one task per meeting at a
time (a later transcript of the same meeting waits for the earlier task).
Meetings a council took part in are left out: the council records its own
decisions and syntheses (`docs/synaxis.md`, Agent meetings on Hephaestus).
Used by the `meeting-knowledge` kit.
