import type { Queryable } from '../../db/db';
import { notify } from '../notifications/notify';
import { approverIdsFor, type LeaveRequestRow } from './leave.repository';

const TITLE_MAX = 200;

const cut = (text: string): string => (text.length > TITLE_MAX ? text.slice(0, TITLE_MAX) : text);
const linkTo = (request: LeaveRequestRow): string => `/leave/requests/${request.id}`;
const range = (request: LeaveRequestRow): string => `${request.startDate} to ${request.endDate}`;

/** Tells whoever may decide a new request: the active manager, else active admins and the owner. */
export async function notifyApprovers(
  q: Queryable,
  request: LeaveRequestRow,
  now: Date,
): Promise<number> {
  const userIds = await approverIdsFor(q, request.userId, request.managerId);
  const days = request.workingDays === 1 ? '1 working day' : `${request.workingDays} working days`;
  return notify(
    q,
    {
      userIds,
      type: 'leave.requested',
      title: cut(`${request.user.fullName} requested ${request.leaveType.name} leave`),
      body: `${range(request)} · ${days}`,
      link: linkTo(request),
    },
    now,
  );
}

/** Tells the requester their request was approved or rejected, with the note if there is one. */
export async function notifyDecision(
  q: Queryable,
  request: LeaveRequestRow,
  now: Date,
): Promise<number> {
  if (request.status !== 'approved' && request.status !== 'rejected') return 0;
  const note = request.decisionNote ? `\n${request.decisionNote}` : '';
  return notify(
    q,
    {
      userIds: [request.userId],
      type: `leave.${request.status}`,
      title: cut(`Your ${request.leaveType.name} leave was ${request.status}`),
      body: `${range(request)}${note}`,
      link: linkTo(request),
    },
    now,
  );
}
