import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type { ApiTypes } from '@hephaestus/core';

import { TaskSpecInvalidError } from './task.errors.js';

/**
 * Specs (docs/tasks.md, Spec-driven development): a Markdown document whose
 * requirements a task implements, in a fixed convention:
 *
 * ```markdown
 * ## REQ-3: Sign-in with a passkey
 * What it is and why, in any paragraphs.
 *
 * - REQ-3.1: A person with a passkey signs in without a password.
 * - REQ-3.2: The tests pass: `$ pnpm test -- sign-in`
 * ```
 *
 * A heading (any level) whose text starts with an ID (letters, a hyphen and
 * a number) and a colon is a requirement: its title and the text under it,
 * up to the next heading, are its description. A list item under it that
 * starts with the requirement's ID, a dot and a number is one of its
 * criteria: a `command` check when it holds a command as `` `$ command` ``,
 * else a `manual` one, left to the reviewer. Everything else (an
 * introduction, headings without an ID) is the spec's prose, kept in the
 * artifact but not on the task.
 */
export interface ParsedSpec {
  requirements: ApiTypes.TaskItem[];
  criteria: ApiTypes.AcceptanceCriterionRequest[];
}

/** The spec's and its requirements' limits: a task's own (the contract). */
export const MAX_SPEC_REQUIREMENTS = 50;
export const MAX_SPEC_CRITERIA = 50;
const MAX_REQUIREMENT_DESCRIPTION = 4000;
const MAX_CRITERION_DESCRIPTION = 2000;

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const REQUIREMENT = /^([A-Za-z][A-Za-z0-9]*-\d+)\s*:\s*(.+)$/;
const ITEM = /^\s*[-*+]\s+(\S+?)\s*:\s*(.+)$/;
const CRITERION_ID = /^([A-Za-z][A-Za-z0-9]*-\d+)\.\d+$/;
const COMMAND = /`\$\s+([^`]+)`/;

/** The spec's requirements and criteria, or every problem with it. */
export function parseSpec(
  markdown: string,
): { spec: ParsedSpec; problems: [] } | { spec: null; problems: string[] } {
  const problems: string[] = [];
  const requirements: ApiTypes.TaskItem[] = [];
  const criteria: ApiTypes.AcceptanceCriterionRequest[] = [];
  let current: { key: string; title: string; body: string[] } | null = null;

  const close = () => {
    if (!current) return;
    const body = current.body
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const description = body ? `${current.title}\n\n${body}` : current.title;
    if (description.length > MAX_REQUIREMENT_DESCRIPTION) {
      problems.push(
        `The requirement ${current.key} is longer than ${MAX_REQUIREMENT_DESCRIPTION} characters`,
      );
    }
    requirements.push({ key: current.key, description });
    current = null;
  };

  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    // Code blocks are text: a `#` or a list in one is neither.
    if (/^\s{0,3}(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : HEADING.exec(line);
    if (heading) {
      close();
      const requirement = REQUIREMENT.exec(heading[1]);
      if (requirement) {
        current = {
          key: requirement[1],
          title: requirement[2].trim(),
          body: [],
        };
      }
      continue;
    }
    if (!current) continue;
    const item = fenced ? null : ITEM.exec(line);
    const criterionId = item && CRITERION_ID.exec(item[1]);
    if (item && criterionId) {
      if (criterionId[1] !== current.key) {
        problems.push(
          `The criterion ${item[1]} is under the requirement ${current.key}, not its own`,
        );
        continue;
      }
      const description = item[2].trim();
      if (description.length > MAX_CRITERION_DESCRIPTION) {
        problems.push(
          `The criterion ${item[1]} is longer than ${MAX_CRITERION_DESCRIPTION} characters`,
        );
      }
      const command = COMMAND.exec(description)?.[1].trim();
      criteria.push({
        key: item[1],
        description,
        requirementKey: current.key,
        check: command ? { type: 'command', command } : { type: 'manual' },
      });
      continue;
    }
    current.body.push(line);
  }
  close();

  if (requirements.length === 0) {
    problems.push(
      'The spec has no requirements: each is a heading like `## REQ-1: Title`',
    );
  }
  if (requirements.length > MAX_SPEC_REQUIREMENTS) {
    problems.push(
      `The spec has ${requirements.length} requirements, more than ${MAX_SPEC_REQUIREMENTS}`,
    );
  }
  if (criteria.length > MAX_SPEC_CRITERIA) {
    problems.push(
      `The spec has ${criteria.length} criteria, more than ${MAX_SPEC_CRITERIA}`,
    );
  }
  const keys = [...requirements, ...criteria].map(({ key }) => key);
  const twice = [...new Set(keys.filter((key, i) => keys.indexOf(key) !== i))];
  for (const key of twice) {
    problems.push(`The spec names ${key} more than once`);
  }
  return problems.length > 0
    ? { spec: null, problems }
    : { spec: { requirements, criteria }, problems: [] };
}

/** A spec as a task pins it: what it adds, and the record of what was read. */
export interface PinnedSpec extends ParsedSpec {
  record: ApiTypes.PinnedTaskSpec;
}

/** `parseSpec` on an artifact's text, with its record; `TASK_SPEC_INVALID`. */
export function pinSpec(
  artifact: { id: string; title: string },
  markdown: string,
): PinnedSpec {
  const parsed = parseSpec(markdown);
  if (!parsed.spec) {
    throw new TaskSpecInvalidError(
      `The spec ${artifact.id}: ${parsed.problems.slice(0, 10).join('; ')}`,
    );
  }
  return {
    ...parsed.spec,
    record: {
      artifactId: artifact.id,
      title: artifact.title,
      sha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
      requirementKeys: parsed.spec.requirements.map(({ key }) => key),
      criterionKeys: parsed.spec.criteria.map(({ key }) => key),
    },
  };
}

/**
 * Reads the spec a task names when it's created: a final `text` artifact of
 * its project. It reads the artifact's row itself, since the artifacts
 * library builds on this one (libs/artifacts imports libs/tasks), and only
 * what a spec needs.
 */
@Injectable()
export class TaskSpecs {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async pin(
    organizationId: string,
    projectId: string,
    artifactId: string,
  ): Promise<PinnedSpec> {
    const rows: {
      project_id: string;
      kind: string;
      status: string;
      title: string;
      body: { content?: unknown };
    }[] = await this.dataSource.query(
      'SELECT project_id, kind, status, title, body FROM artifacts WHERE id = $1 AND organization_id = $2',
      [artifactId, organizationId],
    );
    const artifact = rows[0];
    if (!artifact || artifact.project_id !== projectId) {
      throw new TaskSpecInvalidError(
        `The spec ${artifactId} isn't an artifact of the task's project`,
      );
    }
    if (artifact.status !== 'final') {
      throw new TaskSpecInvalidError(
        `The spec ${artifactId} is ${artifact.status}, not final`,
      );
    }
    if (artifact.kind !== 'text' || typeof artifact.body.content !== 'string') {
      throw new TaskSpecInvalidError(
        `The spec ${artifactId} is a ${artifact.kind} artifact, not text`,
      );
    }
    return pinSpec(
      { id: artifactId, title: artifact.title },
      artifact.body.content,
    );
  }
}
