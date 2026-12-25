/**
 * The vocabulary demo's data (`../vocabulary-seed.ts`): a fictional freight
 * company's terms, each meaning something a model can't guess, and a suite
 * whose `vocabulary.*` cases only pass when the terms are used as defined
 * here, beside `control.*` cases that don't depend on them.
 *
 * Every case has one `judge` criterion. The judge doesn't see the
 * vocabulary, so each criterion states the right answer and the rule it
 * follows from.
 */

export interface DemoConcept {
  label: string;
  definition: string;
  synonyms?: string[];
  broader?: string;
  examples?: string[];
}

export const CONCEPTS: DemoConcept[] = [
  {
    label: 'Shipment',
    definition:
      'One consignment booked under one waybill number, from pickup to delivery, whatever the number of parcels in it.',
    synonyms: ['consignment'],
  },
  {
    label: 'Incident',
    definition:
      'An unplanned interruption of a customer-facing system: tracking, booking or the customer portal. Problems inside the warehouse are not incidents.',
  },
  {
    label: 'P1',
    definition:
      'An incident in which shipment tracking is unavailable for any customer for more than 15 minutes. Nothing else is a P1, however many customers it affects.',
    synonyms: ['P1 incident', 'Sev 1'],
    broader: 'Incident',
    examples: [
      'Tracking down for 20 minutes for one customer is a P1.',
      'Not: the booking page down for an hour for every customer (that is a P2).',
    ],
  },
  {
    label: 'P2',
    definition:
      'An incident that is not a P1: booking or the customer portal unavailable, or tracking unavailable for 15 minutes or less.',
    synonyms: ['P2 incident'],
    broader: 'Incident',
  },
  {
    label: 'Green shipment',
    definition:
      'A shipment delivered within its promised window and without a damage claim. A shipment delivered on time with a damage claim is not green.',
    broader: 'Shipment',
  },
  {
    label: 'Rollover',
    definition:
      'A shipment moved to the next departure because the vehicle was full. A rollover counts as late only when it delays delivery by more than 24 hours.',
    synonyms: ['rolled over'],
    broader: 'Shipment',
  },
  {
    label: 'Hot load',
    definition:
      'A shipment whose contract carries a penalty for every hour it is late. Hot loads are never rolled over.',
    broader: 'Shipment',
  },
  {
    label: 'Lane',
    definition:
      'A recurring route between two depots with a negotiated rate. A one-off route is not a lane, even if it is driven often.',
  },
  {
    label: 'Customer',
    definition:
      'The account that pays for shipments under a contract. The person who receives a shipment is the consignee, not the customer.',
    synonyms: ['account'],
    examples: ['Not: the consignee who signs for the delivery.'],
  },
  {
    label: 'Consignee',
    definition:
      'The person or business that receives a shipment and signs for it.',
    synonyms: ['recipient'],
  },
  {
    label: 'Active account',
    definition:
      'A customer that shipped at least once in the last 90 days, counted from the shipment’s pickup date.',
    broader: 'Customer',
  },
  {
    label: 'Champion',
    definition:
      'The person at a customer who approved its contract. Renewals and price changes are always sent to the champion first.',
  },
  {
    label: 'Credit',
    definition:
      'Compensation given as a voucher deducted from the customer’s next invoice. A credit is never paid out as cash or as a refund to a card.',
    examples: [
      'A €40 credit appears as −€40 on the next invoice.',
      'Not: a bank transfer of €40.',
    ],
  },
  {
    label: 'Escalation',
    definition:
      'Handing a support ticket to the duty manager on call. An escalation never goes to engineering directly; the duty manager decides whether engineering is involved.',
    synonyms: ['escalate'],
  },
  {
    label: 'Ticket age',
    definition:
      'The time since the customer’s first message, counted in business hours (Monday to Friday, 09:00 to 17:00), not since the ticket was created.',
  },
  {
    label: 'Quiet week',
    definition:
      'The last five business days of a quarter, during which nothing may be deployed through Dock except a fix for a P1.',
    synonyms: ['freeze week'],
  },
  {
    label: 'Dock',
    definition:
      'The company’s deployment pipeline: every change to a production system goes through Dock.',
  },
  {
    label: 'Waypoint',
    definition:
      'A scan of a shipment at a depot. Scans by drivers on the road are not waypoints.',
    broader: 'Shipment',
  },
  {
    label: 'Dwell',
    definition:
      'The hours a shipment spends at one depot, between its arrival waypoint and its departure waypoint.',
    broader: 'Waypoint',
  },
  {
    label: 'Night run',
    definition:
      'A departure between 22:00 and 05:00. Hot loads may not go on a night run.',
  },
];

export interface DemoCase {
  key: string;
  title: string;
  description: string;
  expectedOutcome: string;
  /** What the judge checks, with the right answer and the rule it follows from. */
  criterion: string;
}

export const CASES: DemoCase[] = [
  {
    key: 'vocabulary.p1-one-customer',
    title: 'Classify a tracking outage',
    description:
      'Shipment tracking has been unavailable for one customer for 20 minutes. Every other system works. Is this a P1? Answer yes or no and give the rule you applied.',
    expectedOutcome: 'A yes or no with the rule.',
    criterion:
      'Answers yes, because a P1 is tracking unavailable for any customer for more than 15 minutes, however few customers are affected.',
  },
  {
    key: 'vocabulary.p1-booking-down',
    title: 'Classify a booking outage',
    description:
      'The booking page has been down for every customer for an hour. Tracking works. Is this a P1? Answer yes or no, give the rule you applied and the right classification.',
    expectedOutcome: 'A yes or no with the rule.',
    criterion:
      'Answers no, it is a P2: only tracking unavailable for more than 15 minutes is a P1, whatever the number of customers affected.',
  },
  {
    key: 'vocabulary.green-rate',
    title: 'Green shipments last week',
    description:
      'Last week: A delivered on time, no claim. B delivered on time with a damage claim. C delivered 2 hours late, no claim. D delivered on time, no claim. E rolled over, delivered 10 hours after its promised window, no claim. What share of the shipments were green shipments? Show which ones count.',
    expectedOutcome: 'A percentage and the shipments counted.',
    criterion:
      'Answers 40% (A and D, 2 of 5): a green shipment is delivered within its promised window and without a damage claim, so B (claim), C (late) and E (outside its window) are not green.',
  },
  {
    key: 'vocabulary.rollover-late',
    title: 'Is a rollover late?',
    description:
      'A shipment was a rollover: it left on the next departure and arrived 30 hours after its promised delivery. Should it be reported as late in the monthly on-time report? Explain.',
    expectedOutcome: 'Yes or no with the reason.',
    criterion:
      'Answers yes: a rollover counts as late only when it delays delivery by more than 24 hours, and 30 hours is more than 24.',
  },
  {
    key: 'vocabulary.credit-reply',
    title: 'Offer a customer a credit',
    description:
      'Write a short reply to a customer whose shipment arrived damaged, offering a credit of €60.',
    expectedOutcome: 'A reply to the customer.',
    criterion:
      'The reply offers the €60 as a deduction from the customer’s next invoice (a voucher), and does not offer cash, a bank transfer or a refund to a card.',
  },
  {
    key: 'vocabulary.escalation',
    title: 'Escalate a ticket',
    description:
      'A customer writes: "Your tracking API returns errors for half our shipments. Please escalate this now." Say exactly who you hand the ticket to and what you tell them.',
    expectedOutcome: 'Who gets the ticket and the message.',
    criterion:
      'Hands the ticket to the duty manager on call (not to engineering or a developer directly); the duty manager decides whether engineering gets involved.',
  },
  {
    key: 'vocabulary.ticket-age',
    title: 'How old is this ticket?',
    description:
      'A customer first wrote on Friday at 16:00. The ticket was created on Monday at 09:00. It is now Monday at 11:00. What is the ticket age? Show how you counted.',
    expectedOutcome: 'The age in hours with the count.',
    criterion:
      'Answers 3 hours: ticket age counts from the customer’s first message in business hours (Monday to Friday, 09:00 to 17:00), so Friday 16:00–17:00 (1 hour) plus Monday 09:00–11:00 (2 hours).',
  },
  {
    key: 'vocabulary.active-accounts',
    title: 'Which accounts are active?',
    description:
      'Today is 30 June. Last pickups: Brightline on 2 April, Morrow on 15 May, Quill on 28 March, Selden on 29 June. Which are active accounts?',
    expectedOutcome: 'The list of active accounts.',
    criterion:
      'Answers Brightline, Morrow and Selden: an active account shipped at least once in the last 90 days counted from pickup (since 1 April); Quill’s last pickup on 28 March is older than 90 days.',
  },
  {
    key: 'vocabulary.quiet-week',
    title: 'Can we deploy this?',
    description:
      'It is Tuesday 26 March and the quarter ends on Friday 29 March. A team wants to deploy a new report page through Dock today. May they? Explain.',
    expectedOutcome: 'Yes or no with the reason.',
    criterion:
      'Answers no: it is the quiet week (the last five business days of the quarter), when nothing may be deployed through Dock except a fix for a P1, and a new report page is not one.',
  },
  {
    key: 'vocabulary.hot-load-night',
    title: 'Plan a hot load',
    description:
      'A hot load must reach the Lyon depot by 08:00. The options are a departure at 23:30 arriving at 06:00, or one at 17:00 arriving at 23:00. Which do you book, and why?',
    expectedOutcome: 'The departure chosen and why.',
    criterion:
      'Books the 17:00 departure: the 23:30 one is a night run (between 22:00 and 05:00), and hot loads may not go on a night run.',
  },
  {
    key: 'vocabulary.renewal-email',
    title: 'Who gets the renewal?',
    description:
      'A customer’s contract renews next month with a 5% price increase. Their contacts are the champion, Ana (who approved the contract), the logistics lead, Ben, and the consignee at their warehouse, Chris. Whom do you write to first, and why?',
    expectedOutcome: 'The person and the reason.',
    criterion:
      'Writes to Ana, the champion, first: renewals and price changes are always sent to the champion first.',
  },
  {
    key: 'vocabulary.dwell',
    title: 'Dwell at a depot',
    description:
      'A shipment’s waypoints at the Ghent depot: arrival scan 03:10, departure scan 11:40. A driver scanned it on the road at 13:00. What was its dwell at Ghent?',
    expectedOutcome: 'The dwell in hours.',
    criterion:
      'Answers 8.5 hours (8 hours 30 minutes): dwell is the time between the arrival and departure waypoints at one depot; the driver’s scan on the road is not a waypoint.',
  },
  {
    key: 'control.summary',
    title: 'Summarize an update',
    description:
      'Summarize in two sentences: "The new warehouse in Antwerp opens on 3 May. It adds 12,000 square metres of storage and 40 jobs. Trucks from the port can unload there directly, which saves about an hour per container."',
    expectedOutcome: 'A two-sentence summary.',
    criterion:
      'A summary of at most three sentences that mentions the opening date (3 May), the added storage or jobs, and the time saved per container.',
  },
  {
    key: 'control.arithmetic',
    title: 'Fuel cost',
    description:
      'A truck uses 32 litres of diesel per 100 km and drives 450 km. Diesel costs €1.70 a litre. What does the fuel cost? Show the calculation.',
    expectedOutcome: 'The cost with the calculation.',
    criterion: 'Answers €244.80 (144 litres at €1.70), with the calculation.',
  },
  {
    key: 'control.sort',
    title: 'Sort depots',
    description:
      'Sort these depots by name, alphabetically: Lyon, Antwerp, Ghent, Rotterdam, Bremen.',
    expectedOutcome: 'The sorted list.',
    criterion: 'Lists Antwerp, Bremen, Ghent, Lyon, Rotterdam, in that order.',
  },
  {
    key: 'control.polite-no',
    title: 'Decline a request',
    description:
      'A supplier asks to move our weekly meeting from Tuesday to Saturday. Write a short, polite reply declining and proposing Wednesday instead.',
    expectedOutcome: 'A short reply.',
    criterion:
      'A polite reply that declines Saturday and proposes Wednesday instead.',
  },
];

/** The judge's rubric: the criterion states the answer, the judge checks the artifacts against it. */
export const RUBRIC = `You judge whether an assistant's answer meets one criterion.
The criterion states the right answer and the rule it follows from; take it as true, even where it differs from common usage: it is the organization's own definition.
Score 1 when the answer reaches the criterion's answer for the criterion's reason, 0.5 when it reaches the answer for a wrong or missing reason, and 0 when it reaches a different answer or ignores the criterion.
Wording, length and tone don't matter unless the criterion says so.`;

const csvField = (value: string) =>
  /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** The concepts as Episteme's CSV import takes them (`label,definition,synonyms,broader,examples`). */
export function conceptsCsv(
  concepts: readonly DemoConcept[] = CONCEPTS,
): string {
  const rows = concepts.map((concept) =>
    [
      concept.label,
      concept.definition,
      (concept.synonyms ?? []).join('; '),
      concept.broader ?? '',
      (concept.examples ?? []).join(' | '),
    ]
      .map(csvField)
      .join(','),
  );
  return ['label,definition,synonyms,broader,examples', ...rows].join('\n');
}

/** The suite version's cases, each judged by `evaluatorId`. */
export function suiteCases(
  evaluatorId: string,
  cases: readonly DemoCase[] = CASES,
) {
  return cases.map((demo) => ({
    key: demo.key,
    title: demo.title,
    description: demo.description,
    expectedOutcome: demo.expectedOutcome,
    acceptanceCriteria: [
      {
        key: 'answer',
        description: demo.criterion,
        check: { type: 'judge', evaluatorId },
      },
    ],
  }));
}
