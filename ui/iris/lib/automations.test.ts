import { describe, expect, it } from "vitest";

import {
  type Automation,
  type CatalogueEvent,
  conditionOf,
  conditionRows,
  concurrencyKeyFor,
  fieldsOf,
  requestOf,
  triggerSummary,
  planOf,
} from "./automations";

const fields = (overrides: Record<string, string> = {}) => ({
  ...fieldsOf(),
  name: "Fix bugs",
  agentId: "agent-1",
  serviceAccountId: "sa-1",
  ...overrides,
});

describe("automations", () => {
  it("builds a task automation's request from the form, with safe defaults", () => {
    expect(requestOf(fields())).toEqual({
      request: {
        name: "Fix bugs",
        description: "",
        trigger: {
          type: "github.issue",
          event: "github.issue.opened",
          repositoryLinkId: null,
          label: null,
          minimumPermission: "write",
          includePullRequests: false,
          includeAetherOs: false,
        },
        action: {
          task: {
            agentId: "agent-1",
            title: "Fix #{{issue.number}}: {{issue.title}}",
            instructions:
              "Fix the issue {{issue.url}} in {{repository}}, reported by {{author}}.",
          },
          serviceAccountId: "sa-1",
          workInRepository: true,
          reviewArtifactKinds: [],
          reviewAgent: null,
          // One task per issue at a time, by default.
          concurrency: {
            key: "{{repository}}#{{issue.number}}",
            policy: "queue",
          },
          context: [],
          maxActiveTasks: null,
        },
      },
    });
    // Knowledge to pin: the checked items, each once.
    expect(requestOf(fields({ context: "a,b,a" }))).toMatchObject({
      request: {
        action: {
          context: [
            { kind: "knowledge", itemId: "a" },
            { kind: "knowledge", itemId: "b" },
          ],
        },
      },
    });
    expect(requestOf(fields({ concurrencyKey: "" }))).toMatchObject({
      request: { action: { concurrency: null } },
    });
    expect(requestOf(fields({ concurrencyPolicy: "later" }))).toEqual({
      error: "Choose what happens to a second task with the same key.",
    });
  });

  it("builds a template automation with its inputs, and checks the form", () => {
    const result = requestOf(
      fields({
        kind: "template",
        templateId: "template-1",
        templateVersion: "2",
        inputs: "issue = {{repository}}#{{issue.number}}\n\nlabel=bug",
        review: "all",
        workInRepository: "",
      }),
    );
    expect(result).toMatchObject({
      request: {
        action: {
          template: {
            templateId: "template-1",
            version: 2,
            inputs: { issue: "{{repository}}#{{issue.number}}", label: "bug" },
          },
          workInRepository: false,
          reviewArtifactKinds: ["*"],
        },
      },
    });
    expect("request" in result && result.request.action.task).toBeUndefined();
    expect(requestOf(fields({ name: "" }))).toEqual({
      error: "Give the automation a name.",
    });
    expect(requestOf(fields({ kind: "template" }))).toEqual({
      error: "Choose a template.",
    });
    expect(
      requestOf(
        fields({ kind: "template", templateId: "t", inputs: "no equals" }),
      ),
    ).toEqual({
      error: 'Write each input as name=value ("no equals").',
    });
    expect(
      requestOf(
        fields({ kind: "template", templateId: "t", templateVersion: "x" }),
      ),
    ).toEqual({
      error: "The template version is a whole number.",
    });
  });

  it("round-trips an automation through the form", () => {
    const automation = {
      ...requestOf(fields({ label: "aether", includeAetherOs: "on" })),
      name: "Fix bugs",
    } as unknown as { request: Automation };
    const stored = { ...automation.request, status: "active" } as Automation;
    expect(requestOf(fieldsOf(stored))).toEqual({
      request: (automation as { request: unknown }).request,
    });
  });

  it("says what fires it", () => {
    const trigger = {
      type: "github.issue" as const,
      event: "github.issue.labeled" as const,
      label: "aether",
    };
    expect(triggerSummary(trigger, "acme/api")).toBe(
      "When an issue in acme/api is labelled “aether”, by someone with write access or more.",
    );
    expect(
      triggerSummary(
        { ...trigger, event: "github.issue.opened", minimumPermission: "any" },
        null,
      ),
    ).toBe(
      "When an issue is opened in any linked repository with the label “aether”, by anyone.",
    );
    expect(
      triggerSummary(
        { type: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/Amsterdam" },
        "acme/api",
      ),
    ).toBe(
      "On the schedule “0 9 * * 1-5” (Europe/Amsterdam), working in acme/api.",
    );
    expect(
      triggerSummary(
        { type: "hephaestus.task", outcomes: ["failed", "paused"] },
        null,
      ),
    ).toBe(
      "When a task of an agent in this project has failed or paused, it starts a task.",
    );
    const onEvent = {
      type: "event" as const,
      event: "ergon.work-item.status-changed",
      when: { field: "to", equals: "in_review" },
    };
    expect(triggerSummary(onEvent, null)).toBe(
      "On ergon.work-item.status-changed in this project, when its condition holds.",
    );
  });

  it("builds and reads back an automation for work assigned to an agent", () => {
    const result = requestOf(
      fields({
        trigger: "ergon.work-assigned",
        workAgentId: "agent-2",
        repositoryLinkId: "link-1",
        concurrencyKey: "{{workItem.id}}",
        review: "all",
      }),
    );
    expect(result).toEqual({
      request: {
        name: "Fix bugs",
        description: "",
        trigger: {
          type: "ergon.work-assigned",
          agentId: "agent-2",
          repositoryLinkId: "link-1",
        },
        action: {
          serviceAccountId: "sa-1",
          reviewArtifactKinds: ["*"],
          reviewAgent: null,
          concurrency: { key: "{{workItem.id}}", policy: "queue" },
          context: [],
          maxActiveTasks: null,
        },
      },
    });
    const automation = {
      ...("request" in result ? result.request : {}),
      id: "a-1",
      status: "active",
    } as unknown as Automation;
    expect(fieldsOf(automation)).toMatchObject({
      trigger: "ergon.work-assigned",
      workAgentId: "agent-2",
      repositoryLinkId: "link-1",
      serviceAccountId: "sa-1",
      concurrencyKey: "{{workItem.id}}",
    });
    expect(
      requestOf(
        fields({
          trigger: "ergon.work-assigned",
          workAgentId: "",
          concurrencyKey: "",
        }),
      ),
    ).toMatchObject({
      request: { trigger: { agentId: null, repositoryLinkId: null } },
    });
    expect(
      requestOf(
        fields({
          trigger: "ergon.work-assigned",
          concurrencyKey: "{{repository}}#{{issue.number}}",
        }),
      ),
    ).toEqual({
      error:
        "{{repository}} isn't one of its fields: use {{workItem.id}}, {{workItem.type}}, {{agent.id}}.",
    });
  });

  it("leaves the service account to Kairos when none is chosen", () => {
    for (const trigger of ["github.issue", "ergon.work-assigned"]) {
      const result = requestOf(
        fields({ trigger, serviceAccountId: "", concurrencyKey: "" }),
      );
      if (!("request" in result)) throw new Error(result.error);
      expect(result.request.action).not.toHaveProperty("serviceAccountId");
    }
    const named = requestOf(fields({}));
    if (!("request" in named)) throw new Error(named.error);
    const automation = (ownServiceAccount: boolean) =>
      ({ ...named.request, ownServiceAccount }) as unknown as Automation;
    expect(fieldsOf(automation(true))).toMatchObject({
      account: "own",
      serviceAccountId: "",
    });
    expect(fieldsOf(automation(false))).toMatchObject({
      account: "named",
      serviceAccountId: "sa-1",
    });
  });

  it("makes the automation Atlas starts a new project with", () => {
    // Atlas's NEW_PROJECT_AUTOMATION (ui/atlas/lib/new-project.ts): the same request.
    const created = {
      name: "Start agents on assigned work",
      description: "Made with the project.",
      trigger: {
        type: "ergon.work-assigned",
        agentId: null,
        repositoryLinkId: null,
      },
      action: {
        reviewArtifactKinds: ["*"],
        concurrency: { key: "{{workItem.id}}", policy: "queue" },
      },
    };
    const result = requestOf({
      ...fieldsOf(),
      name: created.name,
      description: created.description,
      trigger: "ergon.work-assigned",
      concurrencyKey: concurrencyKeyFor("ergon.work-assigned", fieldsOf()),
      review: "all",
    });
    expect(result).toMatchObject({ request: created });
  });

  it("gives each trigger its own concurrency key in the form", () => {
    const issue = fieldsOf();
    expect(concurrencyKeyFor("github.issue", issue)).toBe(
      "{{repository}}#{{issue.number}}",
    );
    expect(concurrencyKeyFor("ergon.work-assigned", issue)).toBe(
      "{{workItem.id}}",
    );
    expect(
      concurrencyKeyFor("ergon.work-assigned", {
        trigger: "ergon.work-assigned",
        concurrencyKey: "",
      }),
    ).toBe("");
  });

  it("takes an agent that reviews before the person does", () => {
    const reviewed = (extra: Record<string, string>) =>
      requestOf(fields({ review: "all", reviewAgentId: "agent-2", ...extra }));
    expect(reviewed({ reviewMaxRounds: "3" })).toMatchObject({
      request: {
        action: {
          reviewArtifactKinds: ["*"],
          reviewAgent: { agentId: "agent-2", maxRounds: 3 },
        },
      },
    });
    expect(reviewed({ review: "" })).toMatchObject({
      error: expect.stringContaining("needs approval"),
    });
    expect(reviewed({ reviewAgentId: "agent-1" })).toMatchObject({
      error: expect.stringContaining("its own work"),
    });
    // Work triggers: whoever is assigned; Kairos leaves the reviewer's own out.
    expect(
      reviewed({
        trigger: "ergon.work-assigned",
        reviewAgentId: "agent-1",
        concurrencyKey: "{{workItem.id}}",
      }),
    ).toHaveProperty("request");
  });

  it("builds a schedule and reads it back", () => {
    const result = requestOf(
      fields({
        trigger: "schedule",
        cron: " 0 9  * * 1-5 ",
        timezone: "Europe/Amsterdam",
        title: "Report for {{schedule.date}}",
        instructions: "Sum up yesterday's tasks.",
        concurrencyKey: "",
        maxActiveTasks: "1",
      }),
    );
    expect(result).toMatchObject({
      request: {
        trigger: {
          type: "schedule",
          cron: "0 9 * * 1-5",
          timezone: "Europe/Amsterdam",
          repositoryLinkId: null,
        },
        action: { maxActiveTasks: 1, concurrency: null },
      },
    });
    // No `workInRepository`: a schedule names its repository itself.
    expect(
      "request" in result ? result.request.action.workInRepository : "x",
    ).toBeUndefined();
    const automation = {
      ...("request" in result ? result.request : {}),
      id: "a-1",
      status: "active",
    } as unknown as Automation;
    expect(fieldsOf(automation)).toMatchObject({
      trigger: "schedule",
      cron: "0 9 * * 1-5",
      timezone: "Europe/Amsterdam",
      maxActiveTasks: "1",
    });
    expect(requestOf(fields({ trigger: "schedule", cron: "every day" }))).toEqual({
      error:
        "Write the schedule as five fields (minute, hour, day of the month, month, day of the week), e.g. 0 9 * * 1-5.",
    });
    expect(
      requestOf(fields({ trigger: "schedule", cron: "@daily", concurrencyKey: "" })),
    ).toEqual({
      error:
        "{{issue.number}} isn't one of its fields: use {{schedule.time}}, {{schedule.date}}.",
    });
    expect(
      requestOf(fields({ trigger: "schedule", cron: "@daily", maxActiveTasks: "500" })),
    ).toEqual({
      error:
        "At most this many tasks at once: a whole number from 1 to 100, or empty.",
    });
  });

  it("builds a task outcome trigger with its outcomes and reasons", () => {
    const result = requestOf(
      fields({
        trigger: "hephaestus.task",
        "outcome:failed": "on",
        "reason:timeout": "on",
        taskAgentId: "agent-3",
        includeSubtasks: "on",
        title: "Look into {{task.id}}",
        instructions: "It failed: {{task.failureReason}}.",
        concurrencyKey: "{{task.topLevelId}}",
      }),
    );
    expect(result).toMatchObject({
      request: {
        trigger: {
          type: "hephaestus.task",
          outcomes: ["failed"],
          agentId: "agent-3",
          failureReasons: ["timeout"],
          includeSubtasks: true,
          includeAutomationTasks: false,
        },
      },
    });
    const automation = {
      ...("request" in result ? result.request : {}),
      id: "a-1",
      status: "active",
    } as unknown as Automation;
    expect(fieldsOf(automation)).toMatchObject({
      trigger: "hephaestus.task",
      "outcome:failed": "on",
      "reason:timeout": "on",
      taskAgentId: "agent-3",
      includeSubtasks: "on",
    });
    expect(requestOf(fields({ trigger: "hephaestus.task" }))).toEqual({
      error: "Choose at least one way a task ends.",
    });
    expect(
      requestOf(
        fields({
          trigger: "hephaestus.task",
          "outcome:succeeded": "on",
          "reason:timeout": "on",
        }),
      ),
    ).toEqual({
      error:
        "Failure reasons narrow failures: check “Failed” too, or clear them.",
    });
  });

  it("builds an event trigger with its condition, checked against the catalogue", () => {
    const catalogue: CatalogueEvent[] = [
      {
        event: "ergon.work-item.status-changed",
        service: "ergon",
        summary: "A work item moved",
        fields: [
          { name: "workItem.title", description: "" },
          { name: "to", description: "" },
        ],
      },
    ];
    const when = conditionOf({
      mode: "all",
      rows: [{ field: "to", test: "in", value: "in_review, done" }],
    });
    expect(when).toEqual({ field: "to", in: ["in_review", "done"] });
    const result = requestOf(
      fields({
        trigger: "event",
        eventName: "ergon.work-item.status-changed",
        when: JSON.stringify(when),
        title: "Check {{workItem.title}}",
        instructions: "It moved to {{to}}.",
        concurrencyKey: "",
      }),
      catalogue,
    );
    expect(result).toMatchObject({
      request: {
        trigger: {
          type: "event",
          event: "ergon.work-item.status-changed",
          when: { field: "to", in: ["in_review", "done"] },
          includeServiceAccounts: false,
        },
      },
    });
    expect(
      requestOf(
        fields({
          trigger: "event",
          eventName: "ergon.work-item.status-changed",
          when: '{"field":"from","equals":"todo"}',
          title: "x",
          instructions: "y",
          concurrencyKey: "",
        }),
        catalogue,
      ),
    ).toEqual({
      error:
        "The condition tests from, which ergon.work-item.status-changed doesn't have: use workItem.title, to.",
    });
    expect(
      requestOf(fields({ trigger: "event", eventName: "x.y", when: "{" }), catalogue),
    ).toEqual({ error: "The condition isn't valid JSON." });
  });

  it("reads a condition back into rows, or not when it's deeper", () => {
    const rows = {
      mode: "any" as const,
      rows: [
        { field: "to", test: "equals" as const, value: "done" },
        { field: "from", test: "not-equals" as const, value: "todo" },
        { field: "agent.id", test: "exists" as const, value: "" },
      ],
    };
    const condition = conditionOf(rows);
    expect(condition).toEqual({
      any: [
        { field: "to", equals: "done" },
        { not: { field: "from", equals: "todo" } },
        { field: "agent.id", exists: true },
      ],
    });
    expect(conditionRows(condition)).toEqual(rows);
    expect(conditionRows(null)).toEqual({ mode: "all", rows: [] });
    expect(conditionOf({ mode: "all", rows: [{ field: " ", test: "equals", value: "" }] })).toBeNull();
    expect(
      conditionRows({ all: [{ any: [{ field: "a", equals: "b" }] }] }),
    ).toBeNull();
  });

  it("starts a workflow, without review or concurrency", () => {
    const result = requestOf(
      fields({
        kind: "workflow",
        workflowId: "wf-1",
        review: "all",
      }),
    );
    expect(result).toEqual({
      request: expect.objectContaining({
        action: {
          workflow: { workflowId: "wf-1" },
          serviceAccountId: "sa-1",
          context: [],
          maxActiveTasks: null,
        },
      }),
    });
    const automation = {
      ...("request" in result ? result.request : {}),
      id: "a-1",
      status: "active",
    } as unknown as Automation;
    expect(fieldsOf(automation)).toMatchObject({
      kind: "workflow",
      workflowId: "wf-1",
    });
    expect(requestOf(fields({ kind: "workflow" }))).toEqual({
      error: "Choose a workflow.",
    });
    expect(
      requestOf(
        fields({ trigger: "ergon.work-assigned", kind: "workflow", workflowId: "wf-1" }),
      ),
    ).toMatchObject({ request: { action: { workflow: { workflowId: "wf-1" } } } });
  });
});

describe("planOf", () => {
  it("reads a plan, and says what's missing", () => {
    expect(
      planOf(
        JSON.stringify({
          summary: "Two steps.",
          entries: [
            { key: "a", title: "A", description: "First." },
            { key: "b", title: "B", description: "Then.", dependsOn: ["a"] },
          ],
          outcomeEntryKey: "b",
        }),
      ),
    ).toEqual({
      plan: {
        summary: "Two steps.",
        entries: [
          { key: "a", title: "A", description: "First." },
          { key: "b", title: "B", description: "Then.", dependsOn: ["a"] },
        ],
        outcomeEntryKey: "b",
      },
    });
    expect(planOf("{")).toEqual({ error: "The plan isn't valid JSON." });
    expect(planOf(JSON.stringify({ summary: "x", entries: [] }))).toEqual({
      error: "A plan has 1 to 20 entries.",
    });
    expect(
      planOf(JSON.stringify({ summary: "x", entries: [{ key: "a" }] })),
    ).toEqual({ error: "Every entry has a key, a title and a description." });
  });
});
