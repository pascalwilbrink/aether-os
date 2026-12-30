import { Initial1795200018678 } from './1795200018678-Initial.js';
import { ModelCatalogSeed1795200018679 } from './1795200018679-ModelCatalogSeed.js';
import { OpenAiModelsSeed1795200018680 } from './1795200018680-OpenAiModelsSeed.js';
import { EmbeddingModelsSeed1795200018681 } from './1795200018681-EmbeddingModelsSeed.js';
import { ModelCallSessions1795337227319 } from './1795337227319-ModelCallSessions.js';
import { AccessChanges1796500000000 } from './1796500000000-AccessChanges.js';
import { AgentVersionPins1796600000000 } from './1796600000000-AgentVersionPins.js';
import { RateLimitWindows1797000000000 } from './1797000000000-RateLimitWindows.js';
import { ModelKeyVersions1797300000000 } from './1797300000000-ModelKeyVersions.js';
import { ModelCallTasks1801800000000 } from './1801800000000-ModelCallTasks.js';
import { ApiKeyBudgets1803000000000 } from './1803000000000-ApiKeyBudgets.js';

/** Every migration, oldest first. */
export const migrations = [
  Initial1795200018678,
  ModelCatalogSeed1795200018679,
  OpenAiModelsSeed1795200018680,
  EmbeddingModelsSeed1795200018681,
  ModelCallSessions1795337227319,
  AccessChanges1796500000000,
  AgentVersionPins1796600000000,
  RateLimitWindows1797000000000,
  ModelKeyVersions1797300000000,
  ModelCallTasks1801800000000,
  ApiKeyBudgets1803000000000,
];
