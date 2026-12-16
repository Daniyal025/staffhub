import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleDot, CircleMinus, Clock, Trash2 } from 'lucide-react';
import { unwrap } from '@/api/client';
import type { components } from '@/api/schema';
import { operatorApi } from './client';

export type OperatorWorkspace = components['schemas']['OperatorWorkspace'];
export type WorkspaceStatus = OperatorWorkspace['status'];
export type AbuseReport = components['schemas']['AbuseReport'];

export const WORKSPACE_STATUS = {
  active: { label: 'Active', tone: 'success', icon: CircleCheck },
  pending_verification: { label: 'Pending verification', tone: 'info', icon: Clock },
  suspended: { label: 'Suspended', tone: 'warning', icon: CircleMinus },
  pending_deletion: { label: 'Pending deletion', tone: 'danger', icon: Trash2 },
} as const;
export const REPORT_STATUS = {
  open: { label: 'Open', tone: 'info', icon: CircleDot },
  resolved: { label: 'Resolved', tone: 'success', icon: CircleCheck },
  dismissed: { label: 'Dismissed', tone: 'neutral', icon: CircleMinus },
} as const;

export const OPERATOR_PAGE_SIZE = 20;

export function useOverview() {
  return useQuery({
    queryKey: ['operator', 'overview'],
    queryFn: async () => unwrap(await operatorApi.GET('/api/v1/operator/overview')),
  });
}

export interface WorkspaceListParams {
  page?: number;
  pageSize?: number;
  status?: WorkspaceStatus;
  q?: string;
  includeSandboxes?: 'true';
}

export function useWorkspaces(params: WorkspaceListParams) {
  return useQuery({
    queryKey: ['operator', 'workspaces', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await operatorApi.GET('/api/v1/operator/workspaces', { params: { query: params } })),
  });
}

export function useWorkspace(id: string) {
  return useQuery({
    queryKey: ['operator', 'workspace', id],
    queryFn: async () =>
      unwrap(
        await operatorApi.GET('/api/v1/operator/workspaces/{id}', { params: { path: { id } } }),
      ),
  });
}

/** Suspend or reactivate. Either way, refetch: a refused change means the state moved. */
export function useWorkspaceActions(id: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['operator', 'workspace', id] }),
      queryClient.invalidateQueries({ queryKey: ['operator', 'workspaces'] }),
      queryClient.invalidateQueries({ queryKey: ['operator', 'overview'] }),
    ]);
  const path = { params: { path: { id } } };
  const suspend = useMutation({
    mutationFn: async (reason: string) => {
      unwrap(
        await operatorApi.POST('/api/v1/operator/workspaces/{id}/suspend', {
          ...path,
          body: { reason },
        }),
      );
    },
    onSettled: refresh,
  });
  const reactivate = useMutation({
    mutationFn: async () => {
      unwrap(await operatorApi.POST('/api/v1/operator/workspaces/{id}/reactivate', path));
    },
    onSettled: refresh,
  });
  return { suspend, reactivate };
}

export function useAbuseReports(params: {
  page?: number;
  pageSize?: number;
  status?: AbuseReport['status'];
}) {
  return useQuery({
    queryKey: ['operator', 'abuse-reports', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(
        await operatorApi.GET('/api/v1/operator/abuse-reports', { params: { query: params } }),
      ),
  });
}

export function useResolveReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      note,
    }: {
      id: string;
      status: 'resolved' | 'dismissed';
      note: string;
    }) =>
      unwrap(
        await operatorApi.POST('/api/v1/operator/abuse-reports/{id}/resolve', {
          params: { path: { id } },
          body: { status, ...(note.trim() ? { note: note.trim() } : {}) },
        }),
      ),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['operator', 'abuse-reports'] }),
        queryClient.invalidateQueries({ queryKey: ['operator', 'overview'] }),
      ]),
  });
}

export function usePlatformAudit(page: number) {
  return useQuery({
    queryKey: ['operator', 'audit-log', page],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(
        await operatorApi.GET('/api/v1/operator/audit-log', {
          params: { query: { page, pageSize: OPERATOR_PAGE_SIZE } },
        }),
      ),
  });
}
