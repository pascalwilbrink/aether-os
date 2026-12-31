import { OrganizationFiles } from '@aether-os/krepis';
import { CapturedOrganizationFiles } from '@aether-os/krepis/testing';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { App } from 'supertest/types.js';

import { configureHttpApp, EventConsumer } from '@hephaestus/core';
import { Pylon, PylonModels } from '@hephaestus/models';
import { Judges, KnowledgeBase, ScaffoldRenderer } from '@hephaestus/runner';
import { SessionTokens } from '@hephaestus/sessions';
import {
  EvaluatorPins,
  ScaffoldPins,
  TaskContextSource,
} from '@hephaestus/tasks';
import { PolisClient } from '@hephaestus/tenancy';

import { AppModule } from '../src/app.module.js';
import { resetDatabase } from './database.js';
import { FakePylon, ScriptedPylonModels } from './fake-models.js';
import { FakeKnowledgeBase, FakeTaskContextSource } from './fake-knowledge.js';
import { FakeScaffoldPins, FakeScaffoldRenderer } from './fake-archeion.js';
import { FakeEvaluatorPins, FakeJudges } from './fake-kriterion.js';
import { FakeSessionTokens } from './fake-session-tokens.js';
import { FakePolis } from './fake-polis.js';

/**
 * The whole Hephaestus app, configured as in main.ts, on an empty database,
 * consuming from the run's RabbitMQ, with a fake Polis behind PolisClient
 * and a fake Pylon (budgets, usage) and scripted models behind Pylon's ports,
 * Seshat's items for pinning knowledge on tasks (`knowledge`), and
 * Kriterion's evaluators (`evaluators`) and judges (`judges`), and
 * Archeion's scaffolds (`scaffolds`, pinned; `renders`, for the runner).
 */
export async function createApp(
  override: (builder: TestingModuleBuilder) => TestingModuleBuilder = (
    builder,
  ) => builder,
): Promise<{
  app: INestApplication<App>;
  polis: FakePolis;
  pylon: FakePylon;
  knowledge: FakeTaskContextSource;
  models: ScriptedPylonModels;
  sessionTokens: FakeSessionTokens;
  knowledgeBase: FakeKnowledgeBase;
  evaluators: FakeEvaluatorPins;
  judges: FakeJudges;
  scaffolds: FakeScaffoldPins;
  renders: FakeScaffoldRenderer;
}> {
  const polis = new FakePolis();
  const knowledge = new FakeTaskContextSource();
  const models = new ScriptedPylonModels();
  const pylon = new FakePylon(models);
  const sessionTokens = new FakeSessionTokens();
  const knowledgeBase = new FakeKnowledgeBase();
  const evaluators = new FakeEvaluatorPins();
  const judges = new FakeJudges();
  const scaffolds = new FakeScaffoldPins();
  const renders = new FakeScaffoldRenderer();
  const moduleRef = await override(
    Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PolisClient)
      .useValue(polis)
      .overrideProvider(Pylon)
      .useValue(pylon)
      .overrideProvider(PylonModels)
      .useValue(models)
      .overrideProvider(TaskContextSource)
      .useValue(knowledge)
      .overrideProvider(SessionTokens)
      .useValue(sessionTokens)
      .overrideProvider(KnowledgeBase)
      .useValue(knowledgeBase)
      .overrideProvider(EvaluatorPins)
      .useValue(evaluators)
      .overrideProvider(Judges)
      .useValue(judges)
      .overrideProvider(ScaffoldPins)
      .useValue(scaffolds)
      .overrideProvider(ScaffoldRenderer)
      .useValue(renders)
      .overrideProvider(OrganizationFiles)
      .useValue(new CapturedOrganizationFiles()),
  ).compile();
  const app = configureHttpApp(
    moduleRef.createNestApplication({ logger: false }),
  );
  await app.init();
  // Consuming before the test starts (and before it can be shut down).
  await app.get(EventConsumer).ready();
  await resetDatabase(app);

  return {
    app: app as INestApplication<App>,
    polis,
    pylon,
    knowledge,
    models,
    sessionTokens,
    knowledgeBase,
    evaluators,
    judges,
    scaffolds,
    renders,
  };
}

/** A valid UUID that no resource has. */
export const MISSING_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
