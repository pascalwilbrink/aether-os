# An agent for the project's work

A starter kit with three templates, applied in this order:

1. `project-agent-skill`: an Agora skill, `<agent name>-work-items`, on how
   the agent works through a work item of Ergon's (the brief, the
   criteria, artifacts, what it hands back).
2. `project-agent-agent`: the agent and its first version, published: its
   instructions from the purpose and instructions given, the model chosen,
   the skill pinned (version 1), with or without a sandbox.
3. `project-agent-automation` (unless `startOnAssignedWork` is false): a
   Kairos automation in the project starting the agent on work it's made
   responsible for (`ergon.work-assigned`).

It writes no files, so its plan has no setup task: a new organization's
onboarding can make its first project from it. The agent runs once the
organization has a key for its model's provider.
