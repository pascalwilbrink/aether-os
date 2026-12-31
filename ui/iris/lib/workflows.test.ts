import { describe, expect, it } from "vitest";

import type {
  WorkflowDefinition,
  WorkflowStep,
  WorkflowVersion,
} from "./api/kairos";
import {
  addStepToText,
  conditionText,
  definitionFromText,
  definitionProblemLines,
  definitionText,
  durationText,
  editorStart,
  inputNamesOf,
  inputsFromText,
  inputsTemplate,
  resultEntries,
  runFailureText,
  STARTER_DEFINITION,
  startedByText,
  stepOutline,
  waitingApprovals,
  addStepAfter,
  durationOf,
  durationParts,
  fieldSuggestions,
  removeStep,
  renameStep,
  stepExits,
  withExit,
  stepSummary,
  stepDepths,
  branchesText,
} from "./workflows";

const triage: WorkflowDefinition = {
  start: "triage",
  steps: {
    triage: {
      type: "task",
      task: {
        agentId: "a1",
        title: "Triage {{trigger.input.issue}}",
        instructions: "…",
      },
      next: "decide",
      onFailure: "stop",
    },
    decide: {
      type: "branch",
      cases: [
        {
          when: { field: "steps.triage.outcome", equals: "succeeded" },
          next: "review",
        },
      ],
      otherwise: "stop",
    },
    review: {
      type: "approval",
      title: "Ship it?",
      timeout: "P2D",
      next: null,
      onRejected: "stop",
    },
    stop: { type: "end", outcome: "failed", message: "Not approved" },
    orphan: { type: "wait", duration: "PT1H" },
  },
};

describe("definitionFromText", () => {
  it("takes a definition with a start and known steps", () => {
    expect(definitionFromText(definitionText(triage))).toEqual({
      definition: triage,
    });
  });

  it("says what's wrong with the shape", () => {
    expect(definitionFromText("{")).toMatchObject({
      error: expect.stringContaining("isn't valid JSON"),
    });
    expect(definitionFromText("[]")).toEqual({
      error: "The definition must be a JSON object.",
    });
    expect(definitionFromText('{"steps":{}}')).toMatchObject({
      error: expect.stringContaining("`start`"),
    });
    expect(definitionFromText('{"start":"a"}')).toMatchObject({
      error: expect.stringContaining("`steps`"),
    });
    expect(
      definitionFromText('{"start":"a","steps":{"a":{"type":"loop"}}}'),
    ).toMatchObject({ error: expect.stringContaining("unknown type, loop") });
  });
});

describe("addStepToText", () => {
  it("appends a step under a fresh key, and starts an empty definition at it", () => {
    const first = addStepToText('{"start":"","steps":{}}', "wait");
    expect(first).toMatchObject({ key: "wait" });
    const parsed = JSON.parse((first as { text: string }).text);
    expect(parsed).toEqual({
      start: "wait",
      steps: { wait: { type: "wait", duration: "PT1H" } },
    });
    const second = addStepToText((first as { text: string }).text, "wait");
    expect(second).toMatchObject({ key: "wait-2" });
    expect(JSON.parse((second as { text: string }).text).start).toBe("wait");
  });

  it("gives a task step the agent chosen", () => {
    const added = addStepToText(definitionText(triage), "task", "agent-9");
    const parsed = JSON.parse((added as { text: string }).text);
    expect(parsed.steps.task.task.agentId).toBe("agent-9");
  });

  it("refuses to add to a definition it can't read", () => {
    expect(addStepToText("nope", "end")).toHaveProperty("error");
  });
});

describe("stepOutline", () => {
  it("lists steps in the order they're reached, then the unreachable ones", () => {
    const outline = stepOutline(triage);
    expect(outline.map(({ key, reachable }) => [key, reachable])).toEqual([
      ["triage", true],
      ["decide", true],
      ["stop", true],
      ["review", true],
      ["orphan", false],
    ]);
    expect(outline[0]).toMatchObject({
      summary: "Starts a task: “Triage {{trigger.input.issue}}”.",
      exits: [
        { label: "succeeded", to: "decide" },
        { label: "failed", to: "stop" },
      ],
    });
    expect(outline[1].exits).toEqual([
      { label: "when steps.triage.outcome is succeeded", to: "review" },
      { label: "otherwise", to: "stop" },
    ]);
    expect(outline[3]).toMatchObject({
      summary: "Asks for approval: “Ship it?”, for at most 2 days.",
      exits: [
        { label: "approved", to: null },
        { label: "rejected", to: "stop" },
        { label: "timed out", to: null },
      ],
    });
    expect(outline[2].summary).toBe("Ends the run, failed: “Not approved”.");
  });

  it("sums up work and event steps", () => {
    const outline = stepOutline({
      start: "make",
      steps: {
        make: {
          type: "work",
          create: { type: "bug", title: "Fix it" },
          next: "move",
        },
        move: {
          type: "work",
          transition: { action: "request_changes" },
          next: "hand",
        },
        hand: {
          type: "work",
          assign: {
            assignee: { kind: "team", id: "{{trigger.input.team}}" },
            role: "reviewer",
          },
          next: "merged",
        },
        merged: {
          type: "event",
          event: "proxenos.git.pull-request.updated",
          when: { any: [{ field: "state", in: ["merged", "closed"] }] },
        },
      },
    });
    expect(outline.map(({ summary }) => summary)).toEqual([
      "Creates a bug work item: “Fix it”.",
      "Moves the run's work item: request changes.",
      "Makes a team reviewer for the run's work item.",
      "Waits for proxenos.git.pull-request.updated where any of (state is one of merged, closed).",
    ]);
  });
});

describe("conditionText and durationText", () => {
  it("say conditions and durations in words", () => {
    expect(
      conditionText({
        all: [
          { field: "a", exists: true },
          { not: { field: "b", equals: null } },
        ],
      }),
    ).toBe("all of (a is set; not (b is null))");
    expect(durationText("PT2H30M")).toBe("2 hours 30 minutes");
    expect(durationText("P1D")).toBe("1 day");
    expect(durationText("PT1M")).toBe("1 minute");
    expect(durationText("soon")).toBe("soon");
    expect(durationText("P")).toBe("P");
  });
});

describe("a start by hand's inputs", () => {
  it("finds the inputs a definition uses", () => {
    expect(inputNamesOf(triage)).toEqual(["issue"]);
    expect(inputNamesOf(STARTER_DEFINITION)).toEqual(["topic"]);
    expect(inputsTemplate(["a", "b"])).toBe("a=\nb=");
  });

  it("reads name=value lines", () => {
    expect(inputsFromText("issue = 42\n\ntopic=a=b\n")).toEqual({
      inputs: { issue: "42", topic: "a=b" },
    });
    expect(inputsFromText("1bad=x")).toHaveProperty("error");
    expect(inputsFromText("novalue")).toHaveProperty("error");
    const many = Array.from({ length: 21 }, (_, i) => `n${i}=x`).join("\n");
    expect(inputsFromText(many)).toEqual({
      error: "A run takes at most 20 inputs.",
    });
  });
});

describe("runs", () => {
  it("says who started a run and why it failed", () => {
    expect(
      startedByText(
        { automationId: "x", startedBy: null, workItemId: "w" },
        { automation: "Fix issues" },
      ),
    ).toBe("the automation Fix issues, for work assigned to an agent");
    expect(
      startedByText({ automationId: null, startedBy: "u1", workItemId: null }),
    ).toBe("a person, by hand");
    expect(runFailureText(null)).toBeNull();
    expect(
      runFailureText({
        code: "APPROVAL_REJECTED",
        message: "",
        stepKey: "review",
      }),
    ).toBe("Failed at review: an approval was rejected.");
    expect(
      runFailureText({ code: "NEW_CODE", message: "Why.", stepKey: null }),
    ).toBe("Failed: NEW_CODE. Why.");
  });

  it("orders a result with its outcome first and finds waiting approvals", () => {
    expect(
      resultEntries({ taskId: "t", outcome: "succeeded", failureReason: null }),
    ).toEqual([
      ["outcome", "succeeded"],
      ["taskId", "t"],
    ]);
    const step = (type: string, status: string) =>
      ({ type, status }) as Parameters<typeof waitingApprovals>[0][number];
    expect(
      waitingApprovals([
        step("approval", "completed"),
        step("approval", "waiting"),
        step("wait", "waiting"),
      ]),
    ).toEqual([step("approval", "waiting")]);
  });
});

describe("editor", () => {
  const version = (number: number, status: WorkflowVersion["status"]) =>
    ({
      number,
      status,
      definition: { start: `v${number}`, steps: {} },
    }) as unknown as WorkflowVersion;

  it("changes a draft in place, else starts from the latest or the starter", () => {
    expect(editorStart([])).toEqual({
      draft: null,
      definition: STARTER_DEFINITION,
    });
    const draft = version(2, "draft");
    expect(editorStart([version(1, "published"), draft])).toEqual({
      draft,
      definition: draft.definition,
    });
    expect(
      editorStart([version(1, "deprecated"), version(2, "published")]),
    ).toMatchObject({
      draft: null,
      definition: { start: "v2" },
    });
  });

  it("names the step of each problem Kairos found", () => {
    expect(
      definitionProblemLines([
        {
          pointer: "/definition/steps/review/next",
          parameter: null,
          detail: "No step nope.",
        },
        { pointer: "/definition", parameter: null, detail: "Too many steps." },
      ]),
    ).toEqual(["steps › review › next: No step nope.", "Too many steps."]);
  });
});

describe("the step-by-step editor", () => {
  const chain = (): WorkflowDefinition => ({
    start: "triage",
    steps: {
      triage: {
        type: "task",
        task: { title: "Triage", instructions: "Look" },
        next: "approve",
        onFailure: "stop",
      },
      approve: {
        type: "approval",
        title: "OK?",
        next: "done",
        onRejected: "stop",
      },
      done: { type: "end", outcome: "succeeded" },
      stop: { type: "end", outcome: "failed" },
    },
  });

  it("names each exit's field and changes one", () => {
    const step = chain().steps.approve;
    expect(stepExits(step).map(({ field, to }) => [field, to])).toEqual([
      ["next", "done"],
      ["onRejected", "stop"],
    ]);
    expect(withExit(step, "onRejected", null)).not.toHaveProperty("onRejected");
    const branch: WorkflowStep = {
      type: "branch",
      cases: [{ when: { field: "a", equals: "b" }, next: "x" }],
    };
    expect(withExit(branch, "case:0", "y")).toMatchObject({
      cases: [{ next: "y" }],
    });
    expect(withExit(branch, "otherwise", "z")).toMatchObject({
      otherwise: "z",
    });
  });

  it("renames a step everywhere it's named", () => {
    const result = renameStep(chain(), "stop", "give-up");
    expect("definition" in result && result.definition).toMatchObject({
      start: "triage",
      steps: {
        triage: { onFailure: "give-up" },
        approve: { onRejected: "give-up" },
        "give-up": { type: "end" },
      },
    });
    expect(
      Object.keys("definition" in result ? result.definition.steps : {}),
    ).toEqual(["triage", "approve", "done", "give-up"]);
    expect(renameStep(chain(), "triage", "start-here")).toMatchObject({
      definition: { start: "start-here" },
    });
    expect(renameStep(chain(), "triage", "done")).toEqual({
      error: "There's already a step done.",
    });
    expect(renameStep(chain(), "triage", "Triage")).toHaveProperty("error");
  });

  it("removes a step, sending what went to it onward", () => {
    const removed = removeStep(chain(), "approve");
    expect(removed.steps.triage).toMatchObject({ next: "done" });
    expect(removed.steps).not.toHaveProperty("approve");
    // The start moves on too; an end has nowhere onward, so exits to it end the run.
    expect(removeStep(chain(), "triage").start).toBe("approve");
    expect(removeStep(chain(), "stop").steps.triage).not.toHaveProperty(
      "onFailure",
    );
  });

  it("adds a step after another, slotting it into the chain", () => {
    const { definition, key } = addStepAfter(chain(), "wait", "triage");
    expect(key).toBe("wait");
    expect(definition.steps.triage).toMatchObject({ next: "wait" });
    expect(definition.steps.wait).toMatchObject({
      type: "wait",
      next: "approve",
    });
    // With no steps, the first is the start.
    const first = addStepAfter({ start: "", steps: {} }, "approval", null);
    expect(first.definition.start).toBe("approval");
    // An end goes nowhere.
    expect(
      addStepAfter(chain(), "end", "triage").definition.steps.end,
    ).not.toHaveProperty("next");
  });

  it("reads a duration as one unit, or not", () => {
    expect(durationParts("PT90M")).toEqual({ amount: 90, unit: "M" });
    expect(durationParts("P2D")).toEqual({ amount: 2, unit: "D" });
    expect(durationParts("PT1H30M")).toBeNull();
    expect(durationParts(null)).toBeNull();
    expect(durationOf(3, "H")).toBe("PT3H");
    expect(durationOf(2, "D")).toBe("P2D");
    expect(durationOf(0, "D")).toBeNull();
  });
});

describe("fieldSuggestions", () => {
  it("offers inputs, other steps' results and an event step's fields", () => {
    const definition: WorkflowDefinition = {
      start: "merged",
      steps: {
        merged: {
          type: "event",
          event: "proxenos.git.pull-request.updated",
          next: "check",
        },
        check: {
          type: "branch",
          cases: [
            {
              when: { field: "trigger.input.topic", exists: true },
              next: "merged",
            },
          ],
        },
      },
    };
    const names = fieldSuggestions(definition, "check", [
      {
        event: "proxenos.git.pull-request.updated",
        fields: [{ name: "pullRequest.state" }],
      },
    ]).map(({ name }) => name);
    expect(names).toContain("trigger.input.topic");
    expect(names).toContain("steps.merged.outcome");
    expect(names).toContain("steps.merged.pullRequest.state");
    expect(names).not.toContain("steps.check.outcome");
    expect(names).toContain("run.id");
  });
});

describe("parallel steps", () => {
  it("adds one with two task steps of their own as its branches", () => {
    const { definition, key } = addStepAfter(
      { start: "", steps: {} },
      "parallel",
      null,
      "agent-1",
    );
    expect(key).toBe("parallel");
    expect(definition.start).toBe("parallel");
    expect(definition.steps.parallel).toEqual({
      type: "parallel",
      branches: ["task", "task-2"],
      join: "all",
    });
    expect(definition.steps.task).toMatchObject({
      type: "task",
      task: { agentId: "agent-1" },
    });
    expect(stepSummary(definition.steps.parallel)).toBe(
      "Runs 2 branches at once (task, task-2), going on when every one succeeded.",
    );
  });

  it("treats branches as exits: renamed with their step, removed with none", () => {
    const definition = {
      start: "both",
      steps: {
        both: {
          type: "parallel" as const,
          branches: ["a", "b"],
          join: "any" as const,
          next: "done",
        },
        a: { type: "wait" as const, duration: "PT1H" },
        b: { type: "wait" as const, duration: "PT1H" },
        done: { type: "end" as const, outcome: "succeeded" as const },
      },
    };
    expect(stepExits(definition.steps.both)).toEqual([
      { label: "one succeeded", field: "next", to: "done" },
      { label: "failed", field: "onFailure", to: null },
      { label: "branch 1", field: "branch:0", to: "a" },
      { label: "branch 2", field: "branch:1", to: "b" },
    ]);
    const renamed = renameStep(definition, "a", "review");
    expect(
      "definition" in renamed && renamed.definition.steps.both,
    ).toMatchObject({ branches: ["review", "b"] });
    expect(withExit(definition.steps.both, "branch:1", null)).toMatchObject({
      branches: ["a"],
    });
    expect(
      stepOutline(definition).map((step) => [step.key, step.reachable]),
    ).toEqual([
      ["both", true],
      ["done", true],
      ["a", true],
      ["b", true],
    ]);
  });

  it("indents branch steps on the run page and says how branches went", () => {
    const step = (id: string, parentStepRunId: string | null) =>
      ({ id, parentStepRunId }) as never;
    const depths = stepDepths([
      step("outer", null),
      step("inner", "outer"),
      step("api", "inner"),
      step("docs", "outer"),
    ]);
    expect(Object.fromEntries(depths)).toEqual({
      outer: 0,
      inner: 1,
      api: 2,
      docs: 1,
    });
    expect(
      branchesText([
        { key: "api", status: "succeeded" },
        { key: "ui", status: "running" },
      ]),
    ).toBe("api: succeeded; ui: running");
  });
});
