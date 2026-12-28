import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { runWithLogContext, type Env } from '@synaxis/core';

import { BotsService, type BotWork } from './bots.service.js';
import {
  MeetingBotProvider,
  ProviderRefusedError,
} from './meeting-bot-provider.js';

/**
 * The bots' dispatcher (docs/synaxis.md, Bots): every `BOT_DISPATCH_POLL_MS`
 * each instance claims the bots due (`BotsService.claimDue`, skipping rows
 * another instance holds) and, outside the transaction, asks the provider:
 * dispatch, ask about a bot whose status didn't move, make one leave.
 * `tick()` runs one round (tests).
 */
@Injectable()
export class BotDispatcher
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(BotDispatcher.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly bots: BotsService,
    private readonly provider: MeetingBotProvider,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    const interval = this.config.get('BOT_DISPATCH_POLL_MS', { infer: true });
    if (interval > 0) {
      this.timer = setInterval(() => void this.beat(), interval);
      this.timer.unref();
    }
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async beat(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await runWithLogContext({}, () => this.tick());
    } catch (error) {
      this.logger.error(`The dispatcher failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** One round: the bots due. */
  async tick(now = new Date()): Promise<void> {
    for (const item of await this.bots.claimDue(now)) {
      await this.run(item);
    }
  }

  private async run(item: BotWork): Promise<void> {
    try {
      switch (item.kind) {
        case 'dispatch': {
          const providerBotId = await this.provider.dispatch(
            item.organizationId,
            item.request,
          );
          if (await this.bots.dispatched(item.botId, providerBotId)) {
            await this.provider.leave(item.organizationId, item.botId);
          }
          return;
        }
        case 'check':
          await this.bots.checked(
            item.botId,
            await this.provider.status(item.organizationId, item.botId),
          );
          return;
        case 'leave':
          await this.provider.leave(item.organizationId, item.botId);
          return;
      }
    } catch (error) {
      const detail = (error as Error).message;
      if (item.kind === 'dispatch') {
        await this.bots.dispatchFailed(
          item.botId,
          error instanceof ProviderRefusedError,
          detail,
        );
      } else {
        // Asked again when it's next due.
        this.logger.warn(`Bot ${item.botId}: ${item.kind} failed: ${detail}`);
      }
    }
  }
}
