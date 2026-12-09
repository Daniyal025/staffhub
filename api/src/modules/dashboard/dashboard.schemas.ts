import { z } from 'zod';
import { holidaySchema, leaveBalanceSchema } from '../leave/leave.schemas';

const count = z.number().int();

export const employeeDashboardSchema = z
  .object({
    leaveBalances: z
      .array(leaveBalanceSchema)
      .meta({ description: "This year's balances for active types that track one" }),
    tickets: z
      .object({ open: count, inProgress: count, resolved: count, overdue: count })
      .meta({ description: "The caller's own tickets" }),
    pinnedPosts: z
      .array(
        z.object({
          id: z.uuid(),
          kind: z.enum(['news', 'announcement']),
          title: z.string(),
          publishedAt: z.iso.datetime(),
        }),
      )
      .meta({ description: 'Up to 3 pinned posts the caller may see, newest first' }),
    upcomingHolidays: z
      .array(holidaySchema)
      .meta({ description: 'The next 3 public holidays from today' }),
    pendingApprovals: count.meta({ description: 'Leave requests waiting for the caller' }),
    unreadNotifications: count,
  })
  .meta({ id: 'EmployeeDashboard' });

export const adminDashboardSchema = z
  .object({
    pendingLeave: count,
    ticketsByStatus: z.object({ open: count, inProgress: count, resolved: count, closed: count }),
    openTicketsByPriority: z
      .object({ low: count, medium: count, high: count, urgent: count })
      .meta({ description: 'Open and in-progress tickets' }),
    overdueTickets: count,
    unassignedTickets: count.meta({ description: 'Open and in-progress tickets with no assignee' }),
    headcountByDepartment: z
      .array(
        z.object({
          department: z.object({ id: z.uuid(), name: z.string() }).nullable(),
          count,
        }),
      )
      .meta({ description: 'Active people by department name; no department last' }),
    leaveTrend: z
      .array(z.object({ month: z.string().meta({ example: '2026-12' }), workingDays: z.number() }))
      .meta({
        description:
          'Approved working days by start month for the last 6 months including this one, oldest first',
      }),
    storage: z.object({ usedBytes: z.number().int(), quotaBytes: z.number().int() }),
    users: z.object({ active: count, max: count }),
  })
  .meta({ id: 'AdminDashboard' });
