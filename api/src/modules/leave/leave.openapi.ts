import { z } from 'zod';
import { bearerSecurity, problemResponses, registry } from '../../openapi/registry';
import {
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
