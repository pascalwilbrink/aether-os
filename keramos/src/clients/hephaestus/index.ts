import { answer } from '../problem.js';
import { createClient } from './generated/client/index.js';
import {
  createTask,
  getTask,
  listExecutionEvents,
  listTaskExecutions,
} from './generated/sdk.gen.js';
import type {
  CreateTaskRequest,
  ExecutionEventPage,
  ExecutionResponse,
  TaskResponse,
} from './generated/types.gen.js';

/**
 * Hephaestus's HTTP API, generated from ../contracts/hephaestus.openapi.yaml
 * (`pnpm generate:api`, never edited by hand): tasks and their activity, for
 * `agent run`. Every call takes the organization's token.
 */
export type Task = TaskResponse;
export type NewTask = CreateTaskRequest;
export type Execution = ExecutionResponse;
export type ActivityPage = ExecutionEventPage;

export interface Hephaestus {
  /**
   * A task in the project; the same idempotency key gives the task it made
   * already (a new key per command run, reused on its retries).
   */
  createTask(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewTask,
    idempotencyKey: string,
  ): Promise<Task>;
  task(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<Task>;
  /** The task's executions, newest first (the first page: the latest is what's followed). */
  executions(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<Execution[]>;
  /** An execution's activity after a sequence number, oldest first. */
  activity(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
    executionId: string,
    after: number,
  ): Promise<ActivityPage>;
}

export class HttpHephaestus implements Hephaestus {
  constructor(private readonly url: string) {}

  private client(token: string) {
    return createClient({ baseUrl: this.url, auth: token });
  }

  createTask(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewTask,
    idempotencyKey: string,
  ) {
    return answer('Hephaestus', this.url, () =>
      createTask({
        client: this.client(token),
        path: { organizationId, projectId },
        headers: { 'Idempotency-Key': idempotencyKey },
        body: request,
      }),
    );
  }

  task(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
  ) {
    return answer('Hephaestus', this.url, () =>
      getTask({
        client: this.client(token),
        path: { organizationId, projectId, taskId },
      }),
    );
  }

  async executions(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
  ): Promise<Execution[]> {
    const page = await answer('Hephaestus', this.url, () =>
      listTaskExecutions({
        client: this.client(token),
        path: { organizationId, projectId, taskId },
        query: { limit: 10 },
      }),
    );
    return page.items;
  }

  activity(
    token: string,
    organizationId: string,
    projectId: string,
    taskId: string,
    executionId: string,
    after: number,
  ) {
    return answer('Hephaestus', this.url, () =>
      listExecutionEvents({
        client: this.client(token),
        path: { organizationId, projectId, taskId, executionId },
        query: { after, limit: 100 },
      }),
    );
  }
}
