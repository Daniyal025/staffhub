/**
 * Deterministic demo helpdesk tickets for a sample or sandbox workspace. Pure (no I/O, no clock):
 * the same seed, time and people always give the same tickets, so tests can assert on them.
 */

import { dueAtFor, type Priority } from '../../lib/sla';
import { DEMO_ADMIN_EMAIL, DEMO_EMPLOYEE_EMAIL, mulberry32, type SeedPerson } from './people';

export type SeedTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SeedTicketComment {
  authorEmail: string;
  body: string;
  isInternal: boolean;
  at: Date;
}

export interface SeedTicketEvent {
  type: 'created' | 'assigned' | 'status_changed' | 'rated';
  actorEmail: string;
  fromValue: string | null;
  toValue: string | null;
  /** For an assignment: the assignee's email, stored as their id. Otherwise null. */
  toUserEmail: string | null;
  at: Date;
}

export interface SeedTicket {
  number: number;
  requesterEmail: string;
  assigneeEmail: string | null;
  /** One of the healthcare template's helpdesk categories. */
  categoryName: string;
  priority: Priority;
  status: SeedTicketStatus;
  subject: string;
  description: string;
  createdAt: Date;
  dueAt: Date;
  resolvedAt: Date | null;
  satisfaction: number | null;
  ratedAt: Date | null;
  updatedAt: Date;
  comments: SeedTicketComment[];
  /** Oldest first, consistent with the final state. */
  events: SeedTicketEvent[];
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const OLDEST_MS = 90 * DAY_MS;
const FIRST_NUMBER = 1001;

/** How many tickets end in each status. */
const STATUS_COUNTS: [SeedTicketStatus, number][] = [
  ['open', 10],
  ['in_progress', 8],
  ['resolved', 12],
  ['closed', 10],
];

const ISSUES: Record<string, [string, string][]> = {
  IT: [
    [
      'Cannot sign in to the rostering system',
      'My password was reset but the login page still refuses it.',
    ],
    [
      'Ward printer jams on every second page',
      'The printer by the nurses’ station jams constantly.',
    ],
    [
      'Outlook keeps asking for my password',
      'Since this morning Outlook prompts me every few minutes.',
    ],
    ['Need access to the shared drive', 'Please give me access to the department shared drive.'],
    [
      'Laptop very slow after the update',
      'Starting any program takes several minutes since the update.',
    ],
  ],
  HR: [
    ['Payslip shows the wrong grade', 'My payslip for this month lists my old grade.'],
    ['Question about parental leave', 'How much notice do I need to give for parental leave?'],
    ['Update my emergency contact', 'Please change my emergency contact to my sister.'],
    ['Training record is missing a course', 'The fire safety course I took is not on my record.'],
  ],
  Facilities: [
    ['Heating not working in the clinic', 'Consulting rooms 3 and 4 have been cold all week.'],
    ['Broken lock on the staff locker room', 'The locker room door no longer locks.'],
    [
      'Leaking tap in the staff kitchen',
      'The hot tap in the second-floor kitchen drips constantly.',
    ],
    ['Parking barrier stuck', 'The staff car park barrier does not lift for my pass.'],
  ],
  'Biomedical equipment': [
    ['Infusion pump alarm keeps sounding', 'Pump 12 on the ward alarms with no occlusion.'],
    [
      'ECG machine needs calibration',
      'Readings from the ECG cart look off compared to the monitor.',
    ],
    ['Blood pressure cuff damaged', 'The large adult cuff in bay 2 has a split.'],
  ],
  Finance: [
    ['Expense claim not paid', 'My travel claim from last month has not been paid yet.'],
    ['Purchase order stuck in approval', 'PO for ward supplies has been waiting for two weeks.'],
    ['Wrong cost centre on invoice', 'The invoice was charged to the wrong cost centre.'],
  ],
};

const CATEGORIES = Object.keys(ISSUES);

const REQUESTER_COMMENTS = [
  'Any update on this?',
  'It happened again this morning.',
  'Thanks, I will try that and let you know.',
  'This is affecting the whole team.',
];
const ADMIN_REPLIES = [
  'Thanks for reporting this. We are looking into it.',
  'Could you try again now and confirm it works?',
  'An engineer is booked to visit tomorrow morning.',
  'We have passed this to the right team and will update you.',
];
const ADMIN_NOTES = [
  'Same issue as last month; check the supplier contract.',
  'Waiting on a part from the vendor.',
  'Escalated to the second line.',
];

function priorityFor(roll: number): Priority {
  if (roll < 0.25) return 'low';
  if (roll < 0.65) return 'medium';
  if (roll < 0.9) return 'high';
  return 'urgent';
}

/** The status steps from open to the final status, along allowed transitions. */
function statusPath(status: SeedTicketStatus): SeedTicketStatus[] {
  switch (status) {
    case 'open':
      return [];
    case 'in_progress':
      return ['in_progress'];
    case 'resolved':
      return ['in_progress', 'resolved'];
    case 'closed':
      return ['in_progress', 'resolved', 'closed'];
  }
}

/**
 * About forty tickets created over the last 90 days (at least an hour before `now`), numbered from
 * HD-1001 in creation order. Resolved, closed and in-progress tickets are assigned to the demo
 * admin, about half the open ones are; about 70% of resolved and closed ones are rated 3–5. The
 * demo employee raised exactly two: one in progress with a public reply from the demo admin, and
 * one resolved and not yet rated.
 */
export function generateTickets(seed: number, now: Date, people: SeedPerson[]): SeedTicket[] {
  const rand = mulberry32(seed ^ 0x7e1c4e7);
  const int = (n: number): number => Math.floor(rand() * n);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)] as T;
  const nowMs = now.getTime();

  const statuses = STATUS_COUNTS.flatMap(([status, n]) => Array<SeedTicketStatus>(n).fill(status));
  const demoInProgress = statuses.indexOf('in_progress');
  const demoResolved = statuses.indexOf('resolved');

  const drafts = statuses.map((status, i) => {
    const own = i === demoInProgress || i === demoResolved;
    const requesterEmail = own ? DEMO_EMPLOYEE_EMAIL : pick(people).email;
    const categoryName = own ? 'IT' : pick(CATEGORIES);
    const [subject, description] = pick(ISSUES[categoryName] ?? []);
    const priority = priorityFor(rand());
    const createdMs = nowMs - HOUR_MS - int(OLDEST_MS - HOUR_MS);
    const assigned = status !== 'open' || rand() < 0.5;
    const rated =
      (status === 'resolved' || status === 'closed') && i !== demoResolved && rand() < 0.7;

    // Times after creation, oldest first, one per step.
    const steps = statusPath(status);
    const stepCount = (assigned ? 1 : 0) + steps.length + (rated ? 1 : 0);
    const span = nowMs - createdMs;
    const times = Array.from({ length: stepCount }, () => createdMs + 1 + int(span))
      .sort((a, b) => a - b)
      .map((ms) => new Date(ms));
    let t = 0;
    const next = (): Date => times[t++] ?? now;

    const events: SeedTicketEvent[] = [
      {
        type: 'created',
        actorEmail: requesterEmail,
        fromValue: null,
        toValue: priority,
        toUserEmail: null,
        at: new Date(createdMs),
      },
    ];
    if (assigned) {
      events.push({
        type: 'assigned',
        actorEmail: DEMO_ADMIN_EMAIL,
        fromValue: null,
        toValue: null,
        toUserEmail: DEMO_ADMIN_EMAIL,
        at: next(),
      });
    }
    let state: SeedTicketStatus = 'open';
    let resolvedAt: Date | null = null;
    let satisfaction: number | null = null;
    let ratedAt: Date | null = null;
    for (const step of steps) {
      if (step === 'closed' && rated) {
        // The requester rates the resolved ticket before it is closed.
        ratedAt = next();
        satisfaction = 3 + int(3);
        events.push({
          type: 'rated',
          actorEmail: requesterEmail,
          fromValue: null,
          toValue: String(satisfaction),
          toUserEmail: null,
          at: ratedAt,
        });
      }
      const at = next();
      events.push({
        type: 'status_changed',
        actorEmail: DEMO_ADMIN_EMAIL,
        fromValue: state,
        toValue: step,
        toUserEmail: null,
        at,
      });
      if (step === 'resolved') resolvedAt = at;
      state = step;
    }
    if (rated && ratedAt === null) {
      ratedAt = next();
      satisfaction = 3 + int(3);
      events.push({
        type: 'rated',
        actorEmail: requesterEmail,
        fromValue: null,
        toValue: String(satisfaction),
        toUserEmail: null,
        at: ratedAt,
      });
    }

    // Comments fall between creation and the resolution (or now).
    const until = (resolvedAt ?? now).getTime();
    const commentAt = (): Date => new Date(createdMs + 1 + int(Math.max(until - createdMs - 1, 1)));
    const comments: SeedTicketComment[] = [];
    if (i === demoInProgress) {
      comments.push({
        authorEmail: DEMO_ADMIN_EMAIL,
        body: 'Thanks for reporting this. We are looking into it.',
        isInternal: false,
        at: commentAt(),
      });
    }
    const extra = int(i === demoInProgress ? 3 : 4);
    for (let c = 0; c < extra; c += 1) {
      const byAdmin = rand() < 0.5;
      const internal = byAdmin && rand() < 0.25;
      comments.push({
        authorEmail: byAdmin ? DEMO_ADMIN_EMAIL : requesterEmail,
        body: internal
          ? pick(ADMIN_NOTES)
          : byAdmin
            ? pick(ADMIN_REPLIES)
            : pick(REQUESTER_COMMENTS),
        isInternal: internal,
        at: commentAt(),
      });
    }
    comments.sort((a, b) => a.at.getTime() - b.at.getTime());

    const latest = Math.max(
      ...events.map((e) => e.at.getTime()),
      ...comments.map((c) => c.at.getTime()),
    );
    return {
      number: 0,
      requesterEmail,
      assigneeEmail: assigned ? DEMO_ADMIN_EMAIL : null,
      categoryName,
      priority,
      status,
      subject,
      description,
      createdAt: new Date(createdMs),
      dueAt: dueAtFor(new Date(createdMs), priority),
      resolvedAt,
      satisfaction,
      ratedAt,
      updatedAt: new Date(latest),
      comments,
      events,
    };
  });

  return drafts
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((ticket, i) => ({ ...ticket, number: FIRST_NUMBER + i }));
}
