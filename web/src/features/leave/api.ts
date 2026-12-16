import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type LeaveRequest = components['schemas']['LeaveRequest'];
export type LeaveStatusValue = LeaveRequest['status'];

export function useLeaveTypes() {
  return useQuery({
    queryKey: ['leave', 'types'],
    queryFn: async () => unwrap(await api.GET('/api/v1/leave/types')).items,
  });
}

export function useHolidays(year: number) {
  return useQuery({
    queryKey: ['leave', 'holidays', year],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/holidays', { params: { query: { year } } })).items,
  });
}

export function useBalances(year: number) {
  return useQuery({
    queryKey: ['leave', 'balances', year],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/balances', { params: { query: { year } } })).items,
  });
}

export interface MyRequestsParams {
  page?: number;
  pageSize?: number;
  year?: number;
}

export function useMyLeaveRequests(params: MyRequestsParams) {
  return useQuery({
    queryKey: ['leave', 'requests', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/requests', { params: { query: params } })),
  });
}

export function useLeaveRequest(id: string) {
  return useQuery({
    queryKey: ['leave', 'request', id],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/requests/{id}', { params: { path: { id } } })),
  });
}

export function useLeaveApprovals(params: { page?: number; pageSize?: number }, enabled = true) {
  return useQuery({
    queryKey: ['leave', 'approvals', params],
    enabled,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/leave/approvals', { params: { query: params } })),
  });
}

export function useLeaveCalendar(from: string, to: string, departmentId: string) {
  return useQuery({
    queryKey: ['leave', 'calendar', from, to, departmentId],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/leave/calendar', {
          params: { query: { from, to, ...(departmentId ? { departmentId } : {}) } },
        }),
      ),
  });
}

/** Working days between two ISO dates, asked for only once both are filled in and in order. */
export function useWorkingDays(startDate: string, endDate: string, halfDay: boolean) {
  const ready = ISO_DATE.test(startDate) && ISO_DATE.test(endDate) && startDate <= endDate;
  return useQuery({
    queryKey: ['leave', 'working-days', startDate, endDate, halfDay],
    enabled: ready,
    retry: false,
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/leave/working-days', {
          params: {
            query: { startDate, endDate, ...(halfDay ? { halfDay: 'true' as const } : {}) },
          },
        }),
      ).workingDays,
  });
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const refreshLeave = (queryClient: QueryClient, request: LeaveRequest) => {
  queryClient.setQueryData(['leave', 'request', request.id], request);
  void queryClient.invalidateQueries({ queryKey: ['leave'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  // Admins decide from here too: their queue, balances and dashboard counts move with it.
  void queryClient.invalidateQueries({ queryKey: ['admin', 'leave'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
};

export interface NewLeaveRequest {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  reason: string;
}

export function useRequestLeave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: NewLeaveRequest) =>
      unwrap(await api.POST('/api/v1/leave/requests', { body })),
    onSuccess: (request) => {
      refreshLeave(queryClient, request);
    },
  });
}

export function useCancelLeave(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(await api.POST('/api/v1/leave/requests/{id}/cancel', { params: { path: { id } } })),
    onSuccess: (request) => {
      refreshLeave(queryClient, request);
    },
  });
}

export type Decision =
  { id: string; action: 'approve'; note?: string } | { id: string; action: 'reject'; note: string };

/** Approve (with an optional note) or reject (with a required one). */
export function useDecideLeave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (decision: Decision) => {
      const path = { id: decision.id };
      if (decision.action === 'approve') {
        const note = decision.note?.trim();
        return unwrap(
          await api.POST('/api/v1/leave/requests/{id}/approve', {
            params: { path },
            body: note ? { note } : {},
          }),
        );
      }
      return unwrap(
        await api.POST('/api/v1/leave/requests/{id}/reject', {
          params: { path },
          body: { note: decision.note.trim() },
        }),
      );
    },
    onSuccess: (request) => {
      refreshLeave(queryClient, request);
    },
  });
}
