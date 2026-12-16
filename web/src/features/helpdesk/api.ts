import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

type UserSummary = components['schemas']['UserSummary'];
type RawTicket = components['schemas']['Ticket'];
/** The generator types a nullable person as `UserSummary & (Record<string, never> | null)`. */
export type Ticket = Omit<RawTicket, 'assignee'> & { assignee: UserSummary | null };
export type TicketStatusValue = Ticket['status'];
export type TicketPriority = Ticket['priority'];
export type TicketComment = components['schemas']['TicketComment'];
export type TicketEvent = Omit<components['schemas']['TicketEvent'], 'actor'> & {
  actor: UserSummary | null;
};
export type TicketAttachment = Omit<components['schemas']['TicketAttachment'], 'uploadedBy'> & {
  uploadedBy: UserSummary | null;
};

export function useTicketCategories() {
  return useQuery({
    queryKey: ['helpdesk', 'categories'],
    queryFn: async () => unwrap(await api.GET('/api/v1/helpdesk/categories')).items,
  });
}

export interface TicketListParams {
  page?: number;
  pageSize?: number;
  status?: TicketStatusValue;
}

/** The signed-in person's own tickets. */
export function useMyTickets(params: TicketListParams) {
  return useQuery({
    queryKey: ['tickets', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/helpdesk/tickets', { params: { query: params } })),
  });
}

export function useTicket(id: string) {
  return useQuery({
    queryKey: ['ticket', id],
    queryFn: async (): Promise<Ticket> =>
      unwrap(await api.GET('/api/v1/helpdesk/tickets/{id}', { params: { path: { id } } })),
  });
}

export function useTicketComments(id: string) {
  return useQuery({
    queryKey: ['ticket', id, 'comments'],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/helpdesk/tickets/{id}/comments', { params: { path: { id } } }))
        .items,
  });
}

export function useTicketEvents(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['ticket', id, 'events'],
    enabled,
    queryFn: async (): Promise<TicketEvent[]> =>
      unwrap(await api.GET('/api/v1/helpdesk/tickets/{id}/events', { params: { path: { id } } }))
        .items,
  });
}

export function useTicketAttachments(id: string) {
  return useQuery({
    queryKey: ['ticket', id, 'attachments'],
    queryFn: async (): Promise<TicketAttachment[]> =>
      unwrap(
        await api.GET('/api/v1/helpdesk/tickets/{id}/attachments', { params: { path: { id } } }),
      ).items,
  });
}

const refreshTicket = (queryClient: QueryClient, id: string, ticket?: Ticket) => {
  if (ticket) queryClient.setQueryData(['ticket', id], ticket);
  void queryClient.invalidateQueries({ queryKey: ['ticket', id] });
  void queryClient.invalidateQueries({ queryKey: ['tickets'] });
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  // Staff reply from here too: the admin queue (first response, overdue) and counts move with it.
  void queryClient.invalidateQueries({ queryKey: ['admin', 'tickets'] });
  void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
};

export interface NewTicket {
  categoryId: string;
  priority: TicketPriority;
  subject: string;
  description: string;
}

export function useRaiseTicket() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: NewTicket) =>
      unwrap(await api.POST('/api/v1/helpdesk/tickets', { body })),
    onSuccess: (ticket) => {
      refreshTicket(queryClient, ticket.id, ticket);
    },
  });
}

export function useAddComment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { body: string; isInternal?: boolean }) =>
      unwrap(
        await api.POST('/api/v1/helpdesk/tickets/{id}/comments', {
          params: { path: { id } },
          body,
        }),
      ),
    onSuccess: (created) => {
      queryClient.setQueryData<TicketComment[]>(['ticket', id, 'comments'], (list) =>
        list ? [...list, created] : [created],
      );
      refreshTicket(queryClient, id);
    },
  });
}

type TicketAction = 'reopen' | 'close';

export function useTicketAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: TicketAction) => {
      const params = { params: { path: { id } } };
      return action === 'reopen'
        ? unwrap(await api.POST('/api/v1/helpdesk/tickets/{id}/reopen', params))
        : unwrap(await api.POST('/api/v1/helpdesk/tickets/{id}/close', params));
    },
    onSuccess: (ticket) => {
      refreshTicket(queryClient, id, ticket);
    },
  });
}

export function useRateTicket(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rating: number) =>
      unwrap(
        await api.POST('/api/v1/helpdesk/tickets/{id}/rating', {
          params: { path: { id } },
          body: { rating },
        }),
      ),
    onSuccess: (ticket) => {
      refreshTicket(queryClient, id, ticket);
    },
  });
}

/** Sends one file as multipart form data in the `file` field. */
export function useUploadAttachment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return unwrap(
        await api.POST('/api/v1/helpdesk/tickets/{id}/attachments', {
          params: { path: { id } },
          body: form as unknown as { file: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },
    onSuccess: () => {
      refreshTicket(queryClient, id);
    },
  });
}
