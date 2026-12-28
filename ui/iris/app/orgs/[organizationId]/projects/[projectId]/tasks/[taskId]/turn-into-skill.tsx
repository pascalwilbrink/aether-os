"use client";

import { useActionState } from "react";

import { FormError, inputClass, secondaryButtonClass } from "@aether-os/design";

import {
  turnIntoSkillAction,
  type FormState,
  type ProjectRef,
} from "../../actions";

type Choice = { id: string; name: string };

/**
 * Turn into a skill (docs/skill-evolution.md): the curator reads this
 * finished task and proposes a skill (or a skill's next version) for an
 * agent, which comes back as a skill candidate to evaluate and decide.
 */
export function TurnIntoSkillForm({
  task,
  agents,
  skills,
  agentId,
}: {
  task: ProjectRef & { taskId: string };
  agents: Choice[];
  skills: Choice[];
  /** The task's own agent, chosen to start with. */
  agentId: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    turnIntoSkillAction.bind(null, task),
    {},
  );
  const start = state.values;
  return (
    <form action={action} className="space-y-2">
      <FormError error={state.error} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm">
          For the agent
          <select
            key={start?.agentId ?? agentId}
            name="agentId"
            defaultValue={start?.agentId ?? agentId}
            className={inputClass}
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          The skill
          <select
            key={start?.skillId ?? ""}
            name="skillId"
            defaultValue={start?.skillId ?? ""}
            className={inputClass}
          >
            <option value="">A new skill</option>
            {skills.map((skill) => (
              <option key={skill.id} value={skill.id}>
                Improve {skill.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block text-sm">
        What should it take from this task?{" "}
        <span className="text-zinc-500">(optional)</span>
        <textarea
          name="note"
          rows={2}
          maxLength={2000}
          defaultValue={start?.note ?? ""}
          className={inputClass}
        />
      </label>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "Asking…" : "Turn into a skill"}
      </button>
      {state.notice ? (
        <p
          role="status"
          className="text-sm text-emerald-700 dark:text-emerald-400"
        >
          {state.notice}
        </p>
      ) : null}
    </form>
  );
}
