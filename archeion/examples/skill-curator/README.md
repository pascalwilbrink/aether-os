# Skill curator

A starter kit for the organization's **learning project**
(`docs/skill-evolution.md`, The curator), with three templates, applied in
this order:

1. `skill-curator-skill`: an Agora skill, `extracting-skills`, on reading
   finished tasks and writing a skill from what they show (when a skill is
   worth it, what goes in it, what never does).
2. `skill-curator-agent`: the curator agent and its first version,
   published, with the `skill_curation` capability (Hephaestus's
   `get_task_evidence`, `get_skill` and `propose_skill` tools) and the skill
   pinned.
3. `skill-curator-task`: the task template in the project that Agora's
   extractions start (`curatorTemplateId` in the skill evolution settings),
   with the inputs Agora fills in (`agentId`, `agentName`, `skill`,
   `reason`, `candidateId`, `notes`) and a check that the run's outcome is
   the proposal (a primary `json` artifact).

Apply it as a new project, then in Atlas's Skill evolution settings choose
that project as the learning project, the template as the curator's
template, and a service account with `editor` in the project.
