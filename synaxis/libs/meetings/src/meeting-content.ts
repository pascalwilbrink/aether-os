import type { ApiTypes, ValidationProblemException } from '@synaxis/core';

type Problem = ConstructorParameters<typeof ValidationProblemException>[0][0];

const problem = (pointer: string, detail: string): Problem => ({
  pointer,
  parameter: null,
  code: 'INVALID',
  detail,
});

function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * What the schema can't say about a meeting's content: it ends after it
 * starts, its time zone exists, its agenda's keys and context differ.
 */
export function contentProblems(
  request: Pick<
    ApiTypes.MeetingUpdate,
    'scheduledStart' | 'scheduledEnd' | 'timeZone' | 'agenda' | 'context'
  >,
): Problem[] {
  const problems: Problem[] = [];
  const { scheduledStart, scheduledEnd, timeZone } = request;
  if (scheduledEnd && !scheduledStart) {
    problems.push(
      problem('/scheduledEnd', 'A meeting with an end needs a start.'),
    );
  }
  if (
    scheduledStart &&
    scheduledEnd &&
    new Date(scheduledEnd) <= new Date(scheduledStart)
  ) {
    problems.push(problem('/scheduledEnd', 'It ends after it starts.'));
  }
  if (timeZone && !validTimeZone(timeZone)) {
    problems.push(problem('/timeZone', 'Not an IANA time zone.'));
  }
  const keys = new Set<string>();
  (request.agenda ?? []).forEach((item, index) => {
    if (keys.has(item.key)) {
      problems.push(
        problem(`/agenda/${index}/key`, 'Each agenda item has its own key.'),
      );
    }
    keys.add(item.key);
  });
  const refs = new Set<string>();
  (request.context ?? []).forEach((ref, index) => {
    const id = `${ref.kind}:${ref.id}`;
    if (refs.has(id)) {
      problems.push(problem(`/context/${index}`, 'Named once.'));
    }
    refs.add(id);
  });
  return problems;
}

/** The fields an update replaces, normalized as they're stored. */
export function contentFields(request: ApiTypes.MeetingUpdate) {
  const scheduledStart = request.scheduledStart
    ? new Date(request.scheduledStart)
    : null;
  return {
    title: request.title,
    description: request.description ?? null,
    purpose: request.purpose ?? null,
    scheduledStart,
    scheduledEnd: request.scheduledEnd ? new Date(request.scheduledEnd) : null,
    timeZone: request.timeZone ?? null,
    agenda: (request.agenda ?? []).map((item) => ({
      key: item.key,
      title: item.title,
      notes: item.notes ?? null,
      minutes: item.minutes ?? null,
    })),
    context: (request.context ?? []).map((ref) => ({
      kind: ref.kind,
      id: ref.id,
      title: ref.title ?? null,
    })),
    retention: request.retention,
  };
}
