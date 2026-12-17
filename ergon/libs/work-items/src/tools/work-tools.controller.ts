import {
  Controller,
  ForbiddenException,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';

import { AccessControl, RequirePermission } from '@ergon/core';

import { WorkArtifactsService } from '../work-artifacts.service.js';
import { WorkCommentsService } from '../work-comments.service.js';
import { WorkHandoffsService } from '../work-handoffs.service.js';
import { WorkItemsService } from '../work-items.service.js';
import { workToolServer } from './work-tools.js';

const METHOD_NOT_ALLOWED = {
  jsonrpc: '2.0',
  error: {
    code: -32000,
    message: 'Method not allowed: this server is stateless.',
  },
  id: null,
};

/**
 * Ergon's MCP tool server (Streamable HTTP, stateless, JSON answers):
 * `POST /v1/mcp`, with the caller's own token, the organization the
 * token's. Hephaestus connects to it for agent versions that choose it,
 * with the task's own token (`task-token` authentication).
 */
@Controller('mcp')
export class WorkToolsController {
  constructor(
    private readonly access: AccessControl,
    private readonly items: WorkItemsService,
    private readonly comments: WorkCommentsService,
    private readonly artifacts: WorkArtifactsService,
    private readonly handoffs: WorkHandoffsService,
  ) {}

  @Post()
  @RequirePermission('org:read')
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const { organizationId } = this.access.principal();
    if (!organizationId) {
      throw new ForbiddenException(
        'Only an organization token may use the tools',
      );
    }
    const server = workToolServer(organizationId, {
      items: this.items,
      comments: this.comments,
      artifacts: this.artifacts,
      handoffs: this.handoffs,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  @Get()
  @HttpCode(HttpStatus.METHOD_NOT_ALLOWED)
  @RequirePermission('org:read')
  get() {
    return METHOD_NOT_ALLOWED;
  }

  @Delete()
  @HttpCode(HttpStatus.METHOD_NOT_ALLOWED)
  @RequirePermission('org:read')
  remove() {
    return METHOD_NOT_ALLOWED;
  }
}
