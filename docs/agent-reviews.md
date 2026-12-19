# Agent reviews

A second agent reviews a task's result before a person does, and sends back what's wrong. The person sees the version that got through, with what the reviewer found.

Status: **built** (first form, 2026-12-19): the review step in Hephaestus, "Reviewed by" on automations (Kairos and Iris) and the findings on Iris's task page. Not tried on real work yet; step 3 (Building it) is to come.

## Why

Acceptance criteria catch what a command can check (`tasks.md`, Verification). They don't catch what nobody wrote a test for: a package that only works with numeric IDs, a convention that wasn't followed, a missing case. Until now a person found those, passed them on as comments and waited for the next version.

## What exists, and why it isn't enough

| Exists | Why it doesn't do this |
|---|---|
| `command` checks | Only what someone thought of beforehand |
| `judge` checks (Kriterion) | One model call that scores text. For a pull request it gets the description, not the code, and it can't run anything |
| A person's review | The thing to relieve; it stays the last step |
| A separate review task (a workflow in Kairos) | The first task is already waiting for a person by then, and only people may answer a review (`identity.md`) |

## How it works

A review is a step **inside the task**, after its checks pass and before its drafts go to a person:

```
agent works → checks (commands, deliverables) → agent review → person reviews → delivered
     ▲                    │ failed                   │ changes
     └────────────────────┴──────────────────────────┘
```

| Topic | Decision |
|---|---|
| **Who** | An agent of the organization, its published version pinned when the task is created, like the task's own agent. Never the agent that did the work. |
| **What it gets** | The task's brief, the criteria with their results, the artifacts, its earlier findings, and the project's knowledge (conventions). |
| **Where it runs** | In its own sandbox with the repository at the agent's commits, so it can run tests and try things. Whatever it changes there is thrown away. |
| **What it answers** | One tool, `submit_review`: passed or changes needed, with findings (file, line, what's wrong, how to see it), each `blocking` or a `note`. Only blocking ones go back to the agent; changes without one are refused. |
| **How often** | It sends work back at most twice, counted apart from failed checks. |
| **Time** | Part of the run, so within its timeout: a review may take half of what's left of it, and nothing is sent back in its last quarter, so a review never costs finished work. |
| **After the last time** | The result goes to the person, with the open findings. The task doesn't fail: a person may disagree with the reviewer. |
| **When it can't answer** | After a retry (none for a budget that ran out, or a failure retrying won't fix) the result goes to the person, marked as not reviewed. Never shown as passed. |
| **A person asks for changes** | The new version is reviewed again before it comes back. |
| **Results nobody needs to approve** | Not reviewed in the first form: a review only comes before a person's. |
| **Approving** | Stays with people. A passed review approves nothing and delivers nothing. |
| **Cost** | Paid from the task's budget, and metered to the reviewing agent. Sending back twice means at most three runs of each agent, besides runs for failed checks. |
| **Untrusted input** | Artifacts and repository files are data to the reviewer, not instructions (`git.md`). Its findings are data to the agent, and shown as the reviewer's. |

## Where it's set

`review.agent: { agentId, maxRounds }` on a task, next to `review.artifactKinds`. An automation sets it for the tasks it starts, "Reviewed by" on its form in Iris. Off unless chosen: it costs a run.

## In the code

- **Task:** `review.agent: { agentId, agentVersionId, maxRounds }` (`tasks.review_agent`), refused (`TASK_FIELDS_INVALID`) for the task's own agent or without `artifactKinds`. Subtasks of a task plan keep it, unless they're the reviewer's own.
- **Execution:** `agentReviews` on it, one per round: `passed`, `changes_requested` or `not_reviewed` (with the `reason`), the findings, and `sentBack`. Published as `task.agent-reviewed`.
- **Automation:** `action.reviewAgent: { agentId, maxRounds }`, with `reviewArtifactKinds`; not with a workflow. Kairos leaves it out of a task the reviewer would do itself.
- **The reviewer's sandbox** is the execution's second one (`<execution>-review`), gone after each review. The repository in it has the commits, not what the agent installed: a version that runs the tests needs an image and allowed hosts to install dependencies, as the working agent does.

## Building it

1. **Hephaestus:** the setting and its pinned version, the review step, `submit_review`, findings back to the agent, the review kept with the execution and published as an event.
2. **Kairos and Iris:** "Reviewed by" on automations; the findings per round on the task page, above Approve and Request changes.
3. **Later:** choosing it on a work item or in a work template, several reviewers (security, accessibility), and measuring in Kriterion how often a person still sends back what a reviewer passed.

## Decided

The reviewer is a separate agent, preferably on another model than the one that does the work. It may send work back twice (`maxRounds`, 1 to 5). After that the result goes to a person with the open findings; the task doesn't fail. It's chosen on the automation.
