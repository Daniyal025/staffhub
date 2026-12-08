/**
 * Deterministic demo posts: news and announcements for a sample or sandbox workspace. Pure (no I/O,
 * no clock): the same seed and time always give the same posts, so tests can assert on them.
 */

import { mulberry32 } from './people';

export interface SeedPost {
  kind: 'news' | 'announcement';
  title: string;
  summary: string;
  bodyMd: string;
  /** null means everyone in the workspace. */
  departmentSlug: string | null;
  isPinned: boolean;
  requiresAck: boolean;
  status: 'draft' | 'published';
  /** null for the draft. */
  publishedAt: Date | null;
}

type Template = Omit<SeedPost, 'status' | 'publishedAt' | 'bodyMd'> & { body: string[] };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const OLDEST_MINUTES = 90 * 24 * 60;
const NEWEST_MINUTES = 60;
const SCHEDULED_AHEAD_MS = 6 * HOUR_MS;

function announcement(
  title: string,
  summary: string,
  body: string[],
  options: Partial<Pick<SeedPost, 'departmentSlug' | 'isPinned' | 'requiresAck'>> = {},
): Template {
  return {
    kind: 'announcement',
    title,
    summary,
    body,
    departmentSlug: options.departmentSlug ?? null,
    isPinned: options.isPinned ?? false,
    requiresAck: options.requiresAck ?? false,
  };
}

function news(
  title: string,
  summary: string,
  body: string[],
  departmentSlug: string | null = null,
): Template {
  return {
    kind: 'news',
    title,
    summary,
    body,
    departmentSlug,
    isPinned: false,
    requiresAck: false,
  };
}

const ANNOUNCEMENTS: Template[] = [
  announcement(
    'Welcome to the staff intranet',
    'News, announcements, the staff directory and requests, all in one place.',
    [
      'This intranet is the home for everything we share across the organisation.',
      '- **News** keeps you up to date with what is happening across teams.\n- **Announcements** carry the things you need to know, and some ask you to confirm you have read them.\n- **The directory** helps you find colleagues by name, team or role.',
      'Questions or ideas? Contact the People & Culture team.',
    ],
    { isPinned: true },
  ),
  announcement(
    'Benefits enrolment closes at the end of the month',
    'Review and confirm your benefit choices before the enrolment window closes.',
    [
      'The annual benefits enrolment window is open. Changes made now take effect from the first of next month.',
      'If you make no changes, your current choices carry over.',
    ],
    { isPinned: true, departmentSlug: 'people-culture' },
  ),
  announcement(
    'Updated code of conduct',
    'Please read the updated code of conduct and confirm you have read it.',
    [
      'We have refreshed the code of conduct to make it clearer and easier to follow.',
      '## What changed\n\n- A plainer section on conflicts of interest\n- Updated guidance on gifts and hospitality\n- New contacts for raising concerns',
      'Please read it in full and acknowledge it below.',
    ],
    { requiresAck: true },
  ),
  announcement(
    'Security awareness training is due',
    'All IT Services staff must complete this year’s security awareness module.',
    [
      'The module takes about 30 minutes and covers phishing, passwords and safe handling of data.',
      'Acknowledge this announcement once you have completed it.',
    ],
    { requiresAck: true, departmentSlug: 'it-services' },
  ),
  announcement(
    'Fire evacuation procedure',
    'Know your nearest exit and assembly point. Please confirm you have read the procedure.',
    [
      'When the alarm sounds, leave by the nearest safe exit and go straight to your assembly point.',
      '1. Do not use the lifts.\n2. Do not stop to collect belongings.\n3. Report to your fire warden at the assembly point.',
    ],
    { requiresAck: true },
  ),
  announcement(
    'Car park resurfacing next week',
    'Parts of the staff car park will be closed while the surface is renewed.',
    [
      'Work runs in two phases. Signs on site will show which bays are closed each day.',
      'Please allow extra time to park, or consider public transport while the work is under way.',
    ],
    { departmentSlug: 'facilities' },
  ),
  announcement(
    'Office closure for the public holiday',
    'Offices are closed on the public holiday. Essential services run as usual.',
    [
      'Offices will be closed for the public holiday. Rotas for essential services have been shared by team leads.',
    ],
  ),
  announcement(
    'New expense policy',
    'Expense claims now need a receipt photo and must be submitted within 60 days.',
    [
      'To speed up approvals, every claim now needs a photo of its receipt.',
      'Claims older than 60 days can no longer be submitted. Contact Finance if you have older claims outstanding.',
    ],
  ),
  announcement(
    'Planned network maintenance this weekend',
    'Some systems may be briefly unavailable on Saturday night.',
    [
      'Network equipment is being upgraded overnight on Saturday. Email and the intranet may be unavailable for short periods.',
      'No action is needed from you.',
    ],
  ),
  announcement(
    'Changes to leave requests',
    'Leave requests now go to your manager for approval through the intranet.',
    [
      'From this month, leave requests are submitted and approved through the intranet.',
      'Your remaining balance is shown before you submit, so you can plan ahead.',
    ],
  ),
];

const SCHEDULED: Template = announcement(
  'Quarterly all-hands meeting',
  'Join leadership for the quarterly update and an open question session.',
  [
    'The quarterly all-hands covers results, priorities for the next quarter and recognition awards.',
    'Questions can be sent in advance to the People & Culture team.',
  ],
);

const NEWS: Template[] = [
  news('Welcome to our new starters', 'Say hello to the colleagues who joined us this month.', [
    'A warm welcome to everyone who joined us this month. Look them up in the directory and say hello.',
  ]),
  news('Wellbeing week starts Monday', 'Talks, walks and workshops to help you recharge.', [
    'Wellbeing week is packed with short sessions you can join in person or online.',
    '- Lunchtime walks\n- Mindfulness sessions\n- A talk on sleep and rest',
  ]),
  news('New menu in the staff canteen', 'More seasonal dishes and more vegetarian options.', [
    'The canteen has launched a new seasonal menu, with more vegetarian and vegan choices every day.',
  ]),
  news('Volunteer day sign-ups are open', 'Spend a paid day volunteering with a local charity.', [
    'Every member of staff can take one paid volunteering day a year. Sign-ups for this round are open now.',
  ]),
  news('Recognition awards: nominations open', 'Nominate a colleague who made a difference.', [
    'Know someone who went above and beyond? Nominations for this quarter’s recognition awards are open.',
  ]),
  news('Our sustainability goals', 'How we are cutting waste and energy use this year.', [
    'We have set goals to reduce waste, energy use and single-use plastics across our sites.',
    'Small changes add up: switch off screens at the end of the day and use the recycling points.',
  ]),
  news(
    'Year-end close timetable',
    'Key dates for the financial year-end close.',
    [
      'The year-end close timetable has been published. Please plan approvals and submissions around these dates.',
    ],
    'finance',
  ),
  news('Book club picks for the season', 'This season’s reading list and meeting dates.', [
    'The staff book club meets once a month over lunch. Everyone is welcome, whether or not you finished the book.',
  ]),
  news('Charity run raises record total', 'Thank you to everyone who ran, walked and cheered.', [
    'This year’s charity run raised a record total. Thank you to every runner, walker and volunteer.',
  ]),
  news('Upgraded meeting rooms', 'Meeting rooms on two floors now have new screens and cameras.', [
    'Booking works as before. Guides for the new equipment are posted in each room.',
  ]),
];

const DRAFT: Template = news(
  'Summer social plans',
  'Save the date for the summer social. Details to follow.',
  ['Plans for the summer social are coming together. More details soon.'],
);

function toPost(
  template: Template,
  status: SeedPost['status'],
  publishedAt: Date | null,
): SeedPost {
  const { body, ...rest } = template;
  return { ...rest, bodyMd: body.join('\n\n'), status, publishedAt };
}

/**
 * Twenty-two posts: 10 news and 10 announcements published between 90 days and 1 hour before now,
 * one announcement scheduled 6 hours ahead, and one draft. The seed picks the publish times.
 */
export function generatePosts(seed: number, now: Date): SeedPost[] {
  const rand = mulberry32(seed);
  const pastTime = (): Date => {
    const minutes = NEWEST_MINUTES + Math.floor(rand() * (OLDEST_MINUTES - NEWEST_MINUTES + 1));
    return new Date(now.getTime() - minutes * MINUTE_MS);
  };
  return [
    ...ANNOUNCEMENTS.map((t) => toPost(t, 'published', pastTime())),
    ...NEWS.map((t) => toPost(t, 'published', pastTime())),
    toPost(SCHEDULED, 'published', new Date(now.getTime() + SCHEDULED_AHEAD_MS)),
    toPost(DRAFT, 'draft', null),
  ];
}
