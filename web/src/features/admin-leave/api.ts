import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type LeaveType = components['schemas']['LeaveType'];
export type PublicHoliday = components['schemas']['PublicHoliday'];
export type LeaveEntitlement = components['schemas']['LeaveEntitlement'];
type Paths = import('@/api/schema').paths;
export type CreateLeaveTypeRequest = NonNullable<
  Paths['/api/v1/admin/leave/types']['post']['requestBody']
>['content']['application/json'];
export type UpdateLeaveTypeRequest = NonNullable<
  Paths['/api/v1/admin/leave/types/{id}']['patch']['requestBody']
>['content']['application/json'];

export interface LeaveQueueParams {
  page?: number;
  pageSize?: number;
  status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
  userId?: string;
  departmentId?: string;
  leaveTypeId?: string;
  from?: string;
  to?: string;
}

export const LEAVE_PAGE_SIZE = 20;

/** The six category colours a leave type can take; the calendar and chips use them. */
export const LEAVE_COLOURS = [
  { name: 'Blue', value: '#2563EB' },
  { name: 'Green', value: '#16A34A' },
  { name: 'Red', value: '#DC2626' },
  { name: 'Purple', value: '#9333EA' },
  { name: 'Amber', value: '#D97706' },
  { name: 'Grey', value: '#6B7280' },
] as const;

/** What a leave setup change moves: every admin leave view, people's own leave, and counts. */
function invalidateLeave(queryClient: QueryClient): Promise<unknown> {
  return Promise.all(
    [['admin', 'leave'], ['leave'], ['dashboard'], ['admin', 'dashboard']].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );
}

export function useLeaveQueue(params: LeaveQueueParams) {
  return useQuery({
    queryKey: ['admin', 'leave', 'requests', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/leave/requests', { params: { query: params } })),
  });
}

export function useAdminLeaveTypes() {
  return useQuery({
    queryKey: ['admin', 'leave', 'types'],
    queryFn: async () => unwrap(await api.GET('/api/v1/admin/leave/types')).items,
  });
}

export function useLeaveTypeMutations() {
  const queryClient = useQueryClient();
  const after = () => invalidateLeave(queryClient);
  const create = useMutation({
    mutationFn: async (body: CreateLeaveTypeRequest) =>
      unwrap(await api.POST('/api/v1/admin/leave/types', { body })),
    onSuccess: after,
  });
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UpdateLeaveTypeRequest }) =>
      unwrap(await api.PATCH('/api/v1/admin/leave/types/{id}', { params: { path: { id } }, body })),
    onSuccess: after,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/admin/leave/types/{id}', { params: { path: { id } } }));
    },
    onSuccess: after,
  });
  return { create, update, remove };
}

export function useAdminHolidays(year: number) {
  return useQuery({
    queryKey: ['admin', 'leave', 'holidays', year],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/leave/holidays', { params: { query: { year } } })).items,
  });
}

export function useHolidayMutations() {
  const queryClient = useQueryClient();
  const after = () => invalidateLeave(queryClient);
  const create = useMutation({
    mutationFn: async (body: { date: string; name: string }) =>
      unwrap(await api.POST('/api/v1/admin/leave/holidays', { body })),
    onSuccess: after,
  });
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: { date?: string; name?: string } }) =>
      unwrap(
        await api.PATCH('/api/v1/admin/leave/holidays/{id}', { params: { path: { id } }, body }),
      ),
    onSuccess: after,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE('/api/v1/admin/leave/holidays/{id}', { params: { path: { id } } }));
    },
    onSuccess: after,
  });
  return { create, update, remove };
}

export function usePersonBalances(userId: string, year: number) {
  return useQuery({
    queryKey: ['admin', 'leave', 'balances', userId, year],
    enabled: userId !== '',
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/leave/balances', { params: { query: { userId, year } } }))
        .items,
  });
}

export function usePersonEntitlements(userId: string, year: number) {
  return useQuery({
    queryKey: ['admin', 'leave', 'entitlements', userId, year],
    enabled: userId !== '',
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/admin/leave/entitlements', {
          params: { query: { userId, year, pageSize: 100 } },
        }),
      ).items,
  });
}

export function useEntitlementMutations() {
  const queryClient = useQueryClient();
  const after = () => invalidateLeave(queryClient);
  const set = useMutation({
    mutationFn: async (body: { userId: string; leaveTypeId: string; year: number; days: number }) =>
      unwrap(await api.PUT('/api/v1/admin/leave/entitlements', { body })),
    onSuccess: after,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(
        await api.DELETE('/api/v1/admin/leave/entitlements/{id}', { params: { path: { id } } }),
      );
    },
    onSuccess: after,
  });
  return { set, remove };
}
