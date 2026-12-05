import type { InterceptionPoint } from './rego-toolchain.js';

const metadata = {
  agent_id: '01937a40-0000-7000-8000-000000000001',
  session_id: '01937a40-0000-7000-8000-000000000002',
  timestamp: '2026-01-01T00:00:00Z',
  run_kind: 'task',
  organization_id: '01937a40-0000-7000-8000-000000000003',
  project_id: '01937a40-0000-7000-8000-000000000004',
  agent_version_id: '01937a40-0000-7000-8000-000000000005',
  policy_set_version_id: null,
  task_id: '01937a40-0000-7000-8000-000000000006',
  top_level_task_id: '01937a40-0000-7000-8000-000000000006',
  execution_id: '01937a40-0000-7000-8000-000000000007',
  step: 0,
};

/**
 * One context per point, shaped as Hephaestus (APS's, `approval`) and Pylon (`model`)
 * send them (`../docs/policies.md`): what a version is evaluated against
 * once before it's published, so a set that errors on an ordinary run isn't.
 */
export const SAMPLE_CONTEXTS: Record<InterceptionPoint, unknown> = {
  input: {
    messages: [
      { role: 'system', content: 'You are a helpful agent.' },
      { role: 'user', content: 'Summarize the open issues.' },
    ],
    metadata,
  },
  tool_call: {
    tool_name: 'knowledge_search',
    arguments: { query: 'open issues' },
    calling_message: { role: 'assistant', content: 'Searching.' },
    metadata,
  },
  output: {
    response: { role: 'assistant', content: 'There are three open issues.' },
    metadata,
  },
  model: {
    model: {
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      kind: 'chat',
      self_hosted: false,
    },
    metadata: {
      organization_id: metadata.organization_id,
      project_id: metadata.project_id,
      agent_id: metadata.agent_id,
      agent_version_id: metadata.agent_version_id,
      policy_set_version_id: null,
      task_id: metadata.task_id,
      top_level_task_id: metadata.top_level_task_id,
      execution_id: metadata.execution_id,
      session_id: null,
      purpose: 'agent',
      timestamp: metadata.timestamp,
    },
  },
  approval: {
    artifact: {
      id: '01937a40-0000-7000-8000-000000000008',
      kind: 'pull_request',
      title: 'Fix the invoice totals',
      primary: true,
      deliverable_key: null,
      repository: 'acme/app',
      branch: 'aether/01937a40-0000-7000-8000-000000000006',
      base_branch: 'main',
    },
    task: {
      id: metadata.task_id,
      top_level_task_id: metadata.top_level_task_id,
      parent_task_id: null,
      review_kinds: [],
    },
    metadata: {
      organization_id: metadata.organization_id,
      project_id: metadata.project_id,
      agent_id: metadata.agent_id,
      agent_version_id: metadata.agent_version_id,
      policy_set_version_id: null,
      task_id: metadata.task_id,
      top_level_task_id: metadata.top_level_task_id,
      execution_id: metadata.execution_id,
      timestamp: metadata.timestamp,
    },
  },
};
