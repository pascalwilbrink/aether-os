import {
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';

import {
  RequirePermission,
  SkipRateLimit,
  ZodSerializerDto,
} from '@hephaestus/core';

import { ExecutionPage } from './dto/execution-page.response.js';
import {
  ExecutionEventPage,
  ExecutionEventsParams,
  ListExecutionEventsQuery,
  StreamExecutionEventsQuery,
} from './dto/execution-events.dto.js';
import { ExecutionsParams } from './dto/executions.params.js';
import { ListExecutionsQuery } from './dto/list-executions.query.js';
import { ExecutionEventsService } from './execution-events.service.js';
import { ExecutionHistory } from './execution-history.js';

@Controller(
  'organizations/:organizationId/projects/:projectId/tasks/:taskId/executions',
)
export class ExecutionsController {
  constructor(
    private readonly executions: ExecutionHistory,
    private readonly activity: ExecutionEventsService,
  ) {}

  @Get()
  @RequirePermission('task:read', { project: 'projectId' })
  @ZodSerializerDto(ExecutionPage)
  list(
    @Param() { organizationId, projectId, taskId }: ExecutionsParams,
    @Query() query: ListExecutionsQuery,
  ) {
    return this.executions.list(organizationId, projectId, taskId, query);
  }

  /** What an execution did, as it happens (docs/tasks.md, Activity). */
  @Get(':executionId/events')
  @RequirePermission('task:read', { project: 'projectId' })
  @ZodSerializerDto(ExecutionEventPage)
  listEvents(
    @Param()
    { organizationId, projectId, taskId, executionId }: ExecutionEventsParams,
    @Query() query: ListExecutionEventsQuery,
  ) {
    return this.activity.list(
      organizationId,
      projectId,
      taskId,
      executionId,
      query,
    );
  }

  /**
   * The same as server-sent events, until the execution is over
   * (docs/tasks.md, Activity): `event: activity` frames with the sequence as
   * their ID, then `event: end`. A 404 before the stream starts.
   */
  @Get(':executionId/events/stream')
  @RequirePermission('task:read', { project: 'projectId' })
  @SkipRateLimit()
  async streamEvents(
    @Param()
    { organizationId, projectId, taskId, executionId }: ExecutionEventsParams,
    @Query() query: StreamExecutionEventsQuery,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const resumed = Number.parseInt(lastEventId ?? '', 10);
    const after =
      Number.isSafeInteger(resumed) && resumed >= 0 ? resumed : query.after;
    let closed = false;
    let started = false;
    const write = (frame: string) => {
      if (!response.writableEnded) response.write(frame);
    };
    const start = () => {
      if (started) return;
      started = true;
      response.status(HttpStatus.OK);
      response.setHeader('content-type', 'text/event-stream; charset=utf-8');
      response.setHeader('cache-control', 'no-cache, no-transform');
      response.setHeader('x-accel-buffering', 'no');
      response.flushHeaders();
    };
    response.on('close', () => {
      closed = true;
    });
    const keepAlive = setInterval(() => {
      if (started) write(': keep-alive\n\n');
    }, KEEP_ALIVE_MS);
    try {
      // The first read checks the execution (a 404 as problem details).
      await this.activity.list(organizationId, projectId, taskId, executionId, {
        after,
        limit: 1,
      });
      start();
      const status = await this.activity.follow(
        organizationId,
        projectId,
        taskId,
        executionId,
        after,
        (events) => {
          for (const event of events) {
            write(
              `id: ${event.sequence}\nevent: activity\ndata: ${JSON.stringify(event)}\n\n`,
            );
          }
        },
        () => closed,
        this.pollMs,
      );
      if (status) {
        write(
          `event: end\ndata: ${JSON.stringify({ executionStatus: status })}\n\n`,
        );
      }
      response.end();
    } catch (error) {
      if (!started) throw error;
      response.end();
    } finally {
      clearInterval(keepAlive);
    }
  }

  /** How often a stream looks for new events (tests set it lower). */
  pollMs = 1000;
}

const KEEP_ALIVE_MS = 15_000;
