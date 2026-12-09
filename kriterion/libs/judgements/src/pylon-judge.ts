import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Logger } from '@nestjs/common';
import { generateText, Output, type LanguageModel } from 'ai';
import { z } from 'zod';

import { judgeFailureOf, JudgeOutputInvalidError } from './judge-failures.js';
import { judgePrompt, judgeSystemPrompt } from './judge-prompt.js';
import { Judge, type JudgeAnswer, type JudgeCall } from './judge.js';

export interface PylonJudgeOptions {
  /** Pylon's API. */
  url: string;
  /** Per model call. */
  timeoutMs: number;
}

const zVerdict = z.object({
  score: z
    .number()
    .min(0)
    .max(1)
    .describe('How well the work meets the criterion, from 0 to 1.'),
  reasoning: z
    .string()
    .min(1)
    .describe('Why: what meets the criterion and what does not.'),
});

const DEFAULT_MAX_TOKENS = 2000;

/**
 * A judge through Pylon (`../docs/pylon.md`): the provider's own AI SDK
 * client with its `baseURL` at Pylon's pass-through, the caller's task
 * token as its key, `X-Aether-Purpose: judge` and the execution, as
 * Hephaestus's `libs/models` calls models. Pylon picks the key, checks the
 * model and the task's budgets, meters the call and retries it, so the AI
 * SDK doesn't (`maxRetries: 0`). An answer that isn't a score and reasoning
 * is asked for once more.
 */
export class PylonJudge extends Judge {
  private readonly logger = new Logger(PylonJudge.name);

  constructor(private readonly options: PylonJudgeOptions) {
    super();
  }

  async judge(call: JudgeCall): Promise<JudgeAnswer> {
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await generateText({
          model: this.model(call),
          system: judgeSystemPrompt(call.rubric),
          prompt: judgePrompt(call.criterion, call.subjects),
          output: Output.object({ schema: zVerdict }),
          temperature: call.model.temperature ?? 0,
          maxOutputTokens: call.model.maxTokens ?? DEFAULT_MAX_TOKENS,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(this.options.timeoutMs),
        });
        const verdict = zVerdict.parse(result.output);
        return {
          score: verdict.score,
          reasoning: verdict.reasoning,
          usage: {
            inputTokens: result.usage.inputTokens ?? null,
            outputTokens: result.usage.outputTokens ?? null,
          },
        };
      } catch (error) {
        const failure =
          error instanceof z.ZodError
            ? ({ kind: 'output' } as const)
            : judgeFailureOf(error);
        if (failure.kind === 'problem') {
          throw failure.error;
        }
        this.logger.warn(
          `The judge (${call.model.provider}/${call.model.model}) didn't answer with a score (attempt ${attempt})`,
        );
        if (attempt >= 2) {
          throw new JudgeOutputInvalidError();
        }
      }
    }
  }

  private model({ token, executionId, model }: JudgeCall): LanguageModel {
    const base = `${this.options.url.replace(/\/+$/, '')}/v1/providers/${model.provider}`;
    const settings = {
      apiKey: token,
      headers: {
        'x-aether-purpose': 'judge',
        'x-aether-execution-id': executionId,
      },
    };
    switch (model.provider) {
      case 'anthropic':
        return createAnthropic({ ...settings, baseURL: `${base}/v1` })(
          model.model,
        );
      case 'openai':
        return createOpenAI({ ...settings, baseURL: `${base}/v1` })(
          model.model,
        );
      case 'google':
        return createGoogleGenerativeAI({
          ...settings,
          baseURL: `${base}/v1beta`,
        })(model.model);
      case 'mistral':
        return createMistral({ ...settings, baseURL: `${base}/v1` })(
          model.model,
        );
      default:
        // Ollama, and anything else that speaks OpenAI's Chat Completions
        // (its provider types are a patch release apart from the AI SDK's).
        return createOpenAICompatible({
          ...settings,
          name: model.provider,
          baseURL: `${base}/v1`,
          includeUsage: true,
          supportsStructuredOutputs: true,
        }).chatModel(model.model) as unknown as LanguageModel;
    }
  }
}
