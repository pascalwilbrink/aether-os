import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  findPage,
  InitiumEvents,
  isUniqueViolation,
  Transactional,
  type InitiumEventPayloads,
  type InitiumEventType,
  type Page,
  type PageRequest,
} from '@initium/core';

import {
  newSteps,
  withAddedSteps,
  type OnboardingStatus,
} from './domain/index.js';
import { OnboardingEntity } from './onboarding.entity.js';

/** An event to publish with a change (the store fills in the envelope). */
export type PendingEvent = {
  [T in InitiumEventType]: { eventType: T; payload: InitiumEventPayloads[T] };
}[InitiumEventType];

/**
 * A change to an onboarding: `false` when nothing changed, otherwise the
 * events it publishes (possibly none).
 */
export type Mutation = (onboarding: OnboardingEntity) => false | PendingEvent[];

/**
 * Onboardings in Postgres. Every change reloads the row under a lock, applies
 * the mutation, bumps `version` and writes its events to the outbox in the
 * same transaction, so steps that record progress between calls to Polis
 * never overwrite each other.
 */
@Injectable()
export class OnboardingStore {
  constructor(
    @InjectRepository(OnboardingEntity)
    private readonly onboardings: Repository<OnboardingEntity>,
    private readonly events: InitiumEvents,
  ) {}

  /** The person's onboarding; anyone else's is a 404. */
  async get(id: string, sub: string): Promise<OnboardingEntity> {
    const found = await this.onboardings.findOneBy({ id, userSub: sub });
    if (!found) throw notFound(id);
    return current(found);
  }

  async page(
    sub: string,
    status: OnboardingStatus | undefined,
    page: PageRequest,
  ): Promise<Page<OnboardingEntity>> {
    const found = await findPage(
      this.onboardings,
      {
        where: status ? { userSub: sub, status } : { userSub: sub },
        sortBy: 'createdAt',
        direction: 'DESC',
      },
      page,
    );
    return { ...found, items: found.items.map(current) };
  }

  /** The person's onboarding in progress, or a new one (`created`). */
  async start(
    sub: string,
  ): Promise<{ onboarding: OnboardingEntity; created: boolean }> {
    const existing = await this.inProgress(sub);
    if (existing) return { onboarding: existing, created: false };
    try {
      return { onboarding: await this.insert(sub), created: true };
    } catch (error) {
      // Started at the same time by another request.
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.inProgress(sub);
      if (!raced) throw error;
      return { onboarding: raced, created: false };
    }
  }

  @Transactional()
  async change(
    id: string,
    sub: string,
    mutate: Mutation,
  ): Promise<OnboardingEntity> {
    const onboarding = await this.onboardings.findOne({
      where: { id, userSub: sub },
      lock: { mode: 'pessimistic_write' },
    });
    if (!onboarding) throw notFound(id);
    current(onboarding);
    const events = mutate(onboarding);
    if (events === false) return onboarding;

    onboarding.version += 1;
    onboarding.updatedAt = new Date();
    await this.onboardings.save(onboarding);
    for (const event of events) {
      await this.events.emit({
        ...event,
        aggregateId: onboarding.id,
        aggregateVersion: onboarding.version,
        organizationId: onboarding.organizationId,
      } as Parameters<InitiumEvents['emit']>[0]);
    }
    return onboarding;
  }

  private async inProgress(sub: string): Promise<OnboardingEntity | null> {
    const found = await this.onboardings.findOneBy({
      userSub: sub,
      status: 'in_progress',
    });
    return found && current(found);
  }

  @Transactional()
  private async insert(sub: string): Promise<OnboardingEntity> {
    const now = new Date();
    const onboarding = this.onboardings.create({
      id: uuidv7(),
      userSub: sub,
      status: 'in_progress',
      organizationId: null,
      steps: newSteps(),
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      version: 1,
    });
    await this.onboardings.insert(onboarding);
    await this.events.emit({
      eventType: 'onboarding.started',
      aggregateId: onboarding.id,
      aggregateVersion: 1,
      organizationId: null,
      payload: { onboardingId: onboarding.id, userId: sub },
    });
    return onboarding;
  }
}

function notFound(id: string): NotFoundException {
  return new NotFoundException(`Onboarding ${id} not found`);
}

/** A row made before a step was added, given it (`withAddedSteps`). */
function current(onboarding: OnboardingEntity): OnboardingEntity {
  onboarding.steps = withAddedSteps(onboarding.steps, onboarding.status);
  return onboarding;
}
