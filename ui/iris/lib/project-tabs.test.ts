import { describe, expect, it } from "vitest";

import { projectTabOf } from "./project-tabs";

describe("projectTabOf", () => {
  const project = "/orgs/o/projects/p";
  it("is the tab whose page it is, or which the page is under", () => {
    expect(projectTabOf(project, project)).toBe("tasks");
    expect(projectTabOf(`${project}/tasks/new`, project)).toBe("tasks");
    expect(projectTabOf(`${project}/templates/t1`, project)).toBe("tasks");
    expect(projectTabOf(`${project}/work`, project)).toBe("work");
    expect(projectTabOf(`${project}/work/queues/q1`, project)).toBe("work");
    expect(projectTabOf(`${project}/meetings/m1`, project)).toBe("meetings");
    expect(projectTabOf(`${project}/automations/new`, project)).toBe(
      "automations",
    );
    expect(projectTabOf(`${project}/workflows/w1/runs/r1`, project)).toBe(
      "workflows",
    );
    expect(projectTabOf(`${project}/evaluations/e1`, project)).toBe(
      "evaluations",
    );
    expect(projectTabOf(`${project}/settings`, project)).toBe("settings");
  });
});
