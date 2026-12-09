import type { Db } from '../../db/db';
import type { Clock } from '../../lib/clock';
import type { Role } from '../../lib/tokens';
import { utcToday, yearOf } from '../../lib/working-days';
import { storageUsedBytes } from '../files/storage-quota';
import {
  presentBalance,
  presentHoliday,
  type HolidayView,
  type LeaveBalanceView,
} from '../leave/leave.presenter';
import { balancesFor, listApprovals } from '../leave/leave.repository';
import { countUnread } from '../notifications/notifications.repository';
import * as repo from './dashboard.repository';

interface Deps {
  db: Db;
  clock: Clock;
}

export interface DashboardViewer {
  orgId: string;
  userId: string;
  role: Role;
  departmentId: string | null;
}

export interface EmployeeDashboard {
  leaveBalances: LeaveBalanceView[];
  tickets: repo.OwnTicketCounts;
  pinnedPosts: { id: string; kind: string; title: string; publishedAt: string }[];
  upcomingHolidays: HolidayView[];
  pendingApprovals: number;
  unreadNotifications: number;
}

export interface AdminDashboard extends repo.TicketOverview {
  pendingLeave: number;
  headcountByDepartment: repo.HeadcountRow[];
  leaveTrend: { month: string; workingDays: number }[];
  storage: { usedBytes: number; quotaBytes: number };
  users: { active: number; max: number };
}

const PINNED_POSTS = 3;
const UPCOMING_HOLIDAYS = 3;
const TREND_MONTHS = 6;

export function createDashboardService({ db, clock }: Deps) {
  return {
    async employee(viewer: DashboardViewer): Promise<EmployeeDashboard> {
      const q = db.forOrg(viewer.orgId);
      const now = clock.now();
      const today = utcToday(now);
      const isAdmin = viewer.role === 'admin' || viewer.role === 'owner';
      const [balances, tracked, tickets, posts, holidays, approvals, unread] = await Promise.all([
        balancesFor(q, viewer.userId, yearOf(today)),
        repo.activeBalanceTypeIds(q),
        repo.ownTicketCounts(q, viewer.userId, now),
        repo.pinnedPosts(q, viewer, now, PINNED_POSTS),
        repo.upcomingHolidays(q, today, UPCOMING_HOLIDAYS),
        listApprovals(q, { userId: viewer.userId, isAdmin }, { page: 1, pageSize: 1 }),
        countUnread(q, viewer.userId),
      ]);
      return {
        leaveBalances: balances.filter((b) => tracked.has(b.leaveType.id)).map(presentBalance),
        tickets,
        pinnedPosts: posts.map((p) => ({
          id: p.id,
          kind: p.kind,
          title: p.title,
          publishedAt: p.publishedAt.toISOString(),
        })),
        upcomingHolidays: holidays.map(presentHoliday),
        pendingApprovals: approvals.total,
        unreadNotifications: unread,
      };
    },

    async admin(viewer: DashboardViewer): Promise<AdminDashboard> {
      const q = db.forOrg(viewer.orgId);
      const now = clock.now();
      const [tickets, pendingLeave, headcount, trend, used, limits, active] = await Promise.all([
        repo.ticketOverview(q, now),
        repo.countPendingLeave(q),
        repo.headcountByDepartment(q),
        repo.leaveTrend(q, utcToday(now), TREND_MONTHS),
        storageUsedBytes(q),
        repo.workspaceLimits(q, viewer.orgId),
        repo.countActiveUsers(q),
      ]);
      return {
        pendingLeave,
        ...tickets,
        headcountByDepartment: headcount,
        leaveTrend: trend,
        storage: { usedBytes: used, quotaBytes: limits.quotaBytes },
        users: { active, max: limits.maxUsers },
      };
    },
  };
}

export type DashboardService = ReturnType<typeof createDashboardService>;
