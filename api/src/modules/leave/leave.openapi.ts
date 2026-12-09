import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
  adminBalancesQuery,
  adminRequestsQuery,
  calendarQuery,
  calendarSchema,
  exportAdminRequestsQuery,
  approvalsQuery,
  approveLeaveBody,
  rejectLeaveBody,
  balancesQuery,
  leaveBalancesSchema,
  leaveRequestPageSchema,
  leaveRequestSchema,
  leaveTypeRefListSchema,
  ownRequestsQuery,
  submitLeaveBody,
  workingDaysQuery,
  workingDaysSchema,
  createHolidayBody,
  createLeaveTypeBody,
  entitlementPageSchema,
  entitlementSchema,
  entitlementsQuery,
  holidayListSchema,
  holidaySchema,
  holidaysQuery,
  idParams,
  leaveTypeListSchema,
  leaveTypeSchema,
  putEntitlementBody,
  updateHolidayBody,
  updateLeaveTypeBody,
} from './leave.schemas';

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const body = json;
const adminTags = ['Leave (admin)'];
const security = bearerSecurity;
const ADMIN = '/api/v1/admin/leave';
const HOLIDAY_NOTE =
  'Changing holidays does not change the stored working days of requests already made.';

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/types`,
  tags: adminTags,
  summary: 'Every leave type, active first, then by name',
  security,
  responses: {
    200: { description: 'The leave types', ...json(leaveTypeListSchema) },
    ...problemResponses(401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/types`,
  tags: adminTags,
  summary: 'Create a leave type',
  description: 'Names are unique per workspace, ignoring case (409 LEAVE_TYPE_EXISTS).',
  security,
  request: { body: body(createLeaveTypeBody) },
  responses: {
    201: { description: 'The new leave type', ...json(leaveTypeSchema) },
    ...problemResponses(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/types/{id}`,
  tags: adminTags,
  summary: 'Edit or deactivate a leave type',
  description:
    'An inactive type keeps its history and balances, but new requests for it answer 422.',
  security,
  request: { params: idParams, body: body(updateLeaveTypeBody) },
  responses: {
    200: { description: 'The edited leave type', ...json(leaveTypeSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/types/{id}`,
  tags: adminTags,
  summary: 'Delete a leave type with no requests',
  description:
    'Its entitlements are deleted with it. A type with any request answers 409 LEAVE_TYPE_IN_USE: deactivate it instead.',
  security,
  request: { params: idParams },
  responses: {
    204: { description: 'Deleted' },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/holidays`,
  tags: adminTags,
  summary: 'Public holidays of one year, by date',
  security,
  request: { query: holidaysQuery },
  responses: {
    200: { description: 'The holidays', ...json(holidayListSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'post',
  path: `${ADMIN}/holidays`,
  tags: adminTags,
  summary: 'Add a public holiday',
  description: `One holiday per date (409 HOLIDAY_EXISTS). ${HOLIDAY_NOTE}`,
  security,
  request: { body: body(createHolidayBody) },
  responses: {
    201: { description: 'The new holiday', ...json(holidaySchema) },
    ...problemResponses(400, 401, 403, 409),
  },
});

registry.registerPath({
  method: 'patch',
  path: `${ADMIN}/holidays/{id}`,
  tags: adminTags,
  summary: 'Edit a public holiday',
  description: HOLIDAY_NOTE,
  security,
  request: { params: idParams, body: body(updateHolidayBody) },
  responses: {
    200: { description: 'The edited holiday', ...json(holidaySchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/holidays/{id}`,
  tags: adminTags,
  summary: 'Delete a public holiday',
  description: HOLIDAY_NOTE,
  security,
  request: { params: idParams },
  responses: {
    204: { description: 'Deleted' },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/entitlements`,
  tags: adminTags,
  summary: 'Entitlements, by person then leave type',
  description: 'A person without an entitlement row gets the type default.',
  security,
  request: { query: entitlementsQuery },
  responses: {
    200: { description: 'A page of entitlements', ...json(entitlementPageSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'put',
  path: `${ADMIN}/entitlements`,
  tags: adminTags,
  summary: "Set a person's days of one leave type for one year",
  description:
    'Creates or replaces the one row for this person, type and year. An unknown person or type answers 422 at that path.',
  security,
  request: { body: body(putEntitlementBody) },
  responses: {
    200: { description: 'The entitlement', ...json(entitlementSchema) },
    ...problemResponses(400, 401, 403, 422),
  },
});

registry.registerPath({
  method: 'delete',
  path: `${ADMIN}/entitlements/{id}`,
  tags: adminTags,
  summary: 'Remove an entitlement',
  description: 'The person falls back to the type default.',
  security,
  request: { params: idParams },
  responses: {
    204: { description: 'Deleted' },
    ...problemResponses(400, 401, 403, 404),
  },
});

const tags = ['Leave'];
const LEAVE = '/api/v1/leave';
const RULES =
  'Dates are YYYY-MM-DD. A request starts at most 30 days ago, ends at most 365 days ahead, stays within one calendar year, and a half day is a single date. A range with no working days answers 422.';

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/types`,
  tags,
  summary: 'Active leave types, to choose from when requesting leave',
  security,
  responses: {
    200: { description: 'The active leave types', ...json(leaveTypeRefListSchema) },
    ...problemResponses(401),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/working-days`,
  tags,
  summary: 'How many working days a date range counts',
  description: `Monday to Friday, less public holidays. The same rules as a request apart from the balance and overlap. ${RULES}`,
  security,
  request: { query: workingDaysQuery },
  responses: {
    200: { description: 'The working days', ...json(workingDaysSchema) },
    ...problemResponses(400, 401, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/balances`,
  tags,
  summary: "The caller's leave balances for one year",
  description:
    'Active types, plus inactive ones with days that year. `available` counts pending requests and is null for a type that does not track a balance.',
  security,
  request: { query: balancesQuery },
  responses: {
    200: { description: 'The balances', ...json(leaveBalancesSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/requests`,
  tags,
  summary: "The caller's own leave requests, newest start date first",
  security,
  request: { query: ownRequestsQuery },
  responses: {
    200: { description: 'A page of requests', ...json(leaveRequestPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: `${LEAVE}/requests`,
  tags,
  summary: 'Request leave',
  description: `The request is pending and its approvers are notified: the line manager, or the admins and owner when there is no active manager. An admin or owner whom nobody else could decide for (no active manager, no other active admin) is approved at once, audited. ${RULES} Overlapping your own pending or approved leave answers 409 LEAVE_OVERLAP; for a type that tracks a balance, more days than are available (counting pending) answers 422 LEAVE_INSUFFICIENT_BALANCE.`,
  security,
  request: { body: body(submitLeaveBody) },
  responses: {
    201: { description: 'The new request', ...json(leaveRequestSchema) },
    ...problemResponses(400, 401, 409, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/requests/{id}`,
  tags,
  summary: 'One leave request',
  description:
    'Visible to the requester, their current manager, admins and the owner; anyone else gets 404.',
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The request', ...json(leaveRequestSchema) },
    ...problemResponses(400, 401, 404),
  },
});

registry.registerPath({
  method: 'post',
  path: `${LEAVE}/requests/{id}/cancel`,
  tags,
  summary: 'Cancel your own leave request',
  description:
    "Allowed while pending, or while approved and not yet started; otherwise 409 LEAVE_INVALID_TRANSITION. Another person's request answers 404.",
  security,
  request: { params: idParams },
  responses: {
    200: { description: 'The cancelled request', ...json(leaveRequestSchema) },
    ...problemResponses(400, 401, 404, 409),
  },
});

const DECIDERS =
  "The requester's current line manager, any admin and the owner may decide; nobody may decide their own request (403). Anyone else gets 404.";

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/approvals`,
  tags,
  summary: 'Pending requests the caller may decide, oldest first',
  description:
    "Admins and the owner see every pending request except their own; anyone else sees their direct reports'. Everyone else gets an empty page.",
  security,
  request: { query: approvalsQuery },
  responses: {
    200: { description: 'A page of pending requests', ...json(leaveRequestPageSchema) },
    ...problemResponses(400, 401),
  },
});

registry.registerPath({
  method: 'post',
  path: `${LEAVE}/requests/{id}/approve`,
  tags,
  summary: 'Approve a pending leave request',
  description: `${DECIDERS} For a type that tracks a balance, approving more days than are left after approved leave answers 422 LEAVE_INSUFFICIENT_BALANCE. A request that is not pending answers 409 LEAVE_INVALID_TRANSITION. The requester is notified.`,
  security,
  request: { params: idParams, body: body(approveLeaveBody) },
  responses: {
    200: { description: 'The approved request', ...json(leaveRequestSchema) },
    ...problemResponses(400, 401, 403, 404, 409, 422),
  },
});

registry.registerPath({
  method: 'post',
  path: `${LEAVE}/requests/{id}/reject`,
  tags,
  summary: 'Reject a pending leave request',
  description: `${DECIDERS} A note is required and reaches the requester. A request that is not pending answers 409 LEAVE_INVALID_TRANSITION.`,
  security,
  request: { params: idParams, body: body(rejectLeaveBody) },
  responses: {
    200: { description: 'The rejected request', ...json(leaveRequestSchema) },
    ...problemResponses(400, 401, 403, 404, 409),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/requests`,
  tags: adminTags,
  summary: 'Every leave request of the workspace, newest start date first',
  description:
    "`departmentId` is the requester's current department; `from` and `to` keep requests overlapping that range.",
  security,
  request: { query: adminRequestsQuery },
  responses: {
    200: { description: 'A page of requests', ...json(leaveRequestPageSchema) },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/requests/export.csv`,
  tags: adminTags,
  summary: 'Export leave requests as CSV',
  description:
    'Same filters as the list, no paging, at most 5,000 rows. UTF-8 with a BOM; cells that would run as spreadsheet formulas are prefixed with an apostrophe. Audited as `leave_request.exported`.',
  security,
  request: { query: exportAdminRequestsQuery },
  responses: {
    200: { description: 'The CSV file', content: { 'text/csv': { schema: z.string() } } },
    ...problemResponses(400, 401, 403),
  },
});

registry.registerPath({
  method: 'get',
  path: `${ADMIN}/balances`,
  tags: adminTags,
  summary: "One person's leave balances for one year",
  security,
  request: { query: adminBalancesQuery },
  responses: {
    200: { description: 'The balances', ...json(leaveBalancesSchema) },
    ...problemResponses(400, 401, 403, 404),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/calendar`,
  tags,
  summary: 'Who is away: approved leave of active people, with public holidays',
  description:
    'Entries overlapping the range, by start date then name. They never show the leave type or reason. `to` before `from`, or a range over 62 days, answers 422 at `to`.',
  security,
  request: { query: calendarQuery },
  responses: {
    200: { description: 'The calendar', ...json(calendarSchema) },
    ...problemResponses(400, 401, 422),
  },
});

registry.registerPath({
  method: 'get',
  path: `${LEAVE}/holidays`,
  tags,
  summary: 'Public holidays of one year, by date',
  security,
  request: { query: holidaysQuery },
  responses: {
    200: { description: 'The holidays', ...json(holidayListSchema) },
    ...problemResponses(400, 401),
  },
});
