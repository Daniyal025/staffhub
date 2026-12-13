import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';
import { useManagerOptions } from '@/features/admin-users/api';
import type { Ticket, TicketPriority, TicketStatusValue } from '@/features/helpdesk/api';

export type TicketCategory = components['schemas']['TicketCategory'];

export interface TicketQueueParams {
  page?: number;
  pageSize?: number;
  status?: TicketStatusValue;
  priority?: TicketPriority;
  categoryId?: string;
  assigneeId?: string;
  unassigned?: 'true';
  overdue?: 'true';
  q?: string;
}

export interface TicketChange {
  status?: TicketStatusValue;
  priority?: TicketPriority;
  categoryId?: string;
  assigneeId?: string | null;
}

export const TICKETS_PAGE_SIZE = 20;

export function useTicketQueue(params: TicketQueueParams) {
  return useQuery({
    queryKey: ['admin', 'tickets', params],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const page = unwrap(
        await api.GET('/api/v1/admin/helpdesk/tickets', { params: { query: params } }),
      );
      return { ...page, items: page.items as Ticket[] };
    },
  });
}

/** Every category, active or not, in order. */
export function useAdminCategories() {
  return useQuery({
    queryKey: ['admin', 'helpdesk', 'categories'],
    queryFn: async () => unwrap(await api.GET('/api/v1/admin/helpdesk/categories')).items,
  });
}

/** Who can be assigned a ticket: active admins plus the owner, sorted by name. */
export function useAssignees() {
  const admins = useQuery({
    queryKey: ['admin', 'users', { role: 'admin', status: 'active', pageSize: 100 }],
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/admin/users', {
          params: { query: { role: 'admin', status: 'active', pageSize: 100 } },
        }),
      ).items,
  });
  // The API cannot filter by owner, so the owner comes from the active people list.
  const active = useManagerOptions();
  const owners = active.data?.filter((p) => p.role === 'owner') ?? [];
  const byId = new Map([...(admins.data ?? []), ...owners].map((p) => [p.id, p]));
  return {
    data: admins.data
      ? [...byId.values()].sort((a, b) => a.fullName.localeCompare(b.fullName))
      : undefined,
    error: admins.error,
  };
}

function invalidateTickets(queryClient: QueryClient, id?: string): Promise<unknown> {
  const keys = [
    ...(id ? [['ticket', id]] : []),
    ['tickets'],
    ['admin', 'tickets'],
    ['dashboard'],
    ['admin', 'dashboard'],
  ];
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useUpdateTicket(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: TicketChange) =>
      unwrap(
        await api.PATCH('/api/v1/admin/helpdesk/tickets/{id}', { params: { path: { id } }, body }),
      ) as Ticket,
    onSuccess: (ticket) => {
      queryClient.setQueryData(['ticket', id], ticket);
      return invalidateTickets(queryClient, id);
    },
  });
}

export function useCategoryMutations() {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'helpdesk', 'categories'] }),
      queryClient.invalidateQueries({ queryKey: ['helpdesk', 'categories'] }),
    ]);
  const create = useMutation({
    mutationFn: async (body: { name: string }) =>
      unwrap(await api.POST('/api/v1/admin/helpdesk/categories', { body })),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: { name?: string; isActive?: boolean } }) =>
      unwrap(
        await api.PATCH('/api/v1/admin/helpdesk/categories/{id}', {
          params: { path: { id } },
          body,
        }),
      ),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(
        await api.DELETE('/api/v1/admin/helpdesk/categories/{id}', { params: { path: { id } } }),
      );
    },
    onSuccess: refresh,
  });
  /**
   * Swaps a category with its neighbour: the moved one first, then the neighbour, in sequence.
   * Equal positions are ordered by name, so a tie is split by one place in the moving direction.
   */
  const swap = useMutation({
    mutationFn: async ({
      moved,
      neighbour,
      up,
    }: {
      moved: TicketCategory;
      neighbour: TicketCategory;
      up: boolean;
    }) => {
      const tie = moved.position === neighbour.position;
      const movedTo = tie && !up ? neighbour.position + 1 : neighbour.position;
      const neighbourTo = tie && up ? moved.position + 1 : moved.position;
      for (const [id, position] of [
        [moved.id, movedTo],
        [neighbour.id, neighbourTo],
      ] as const) {
        unwrap(
          await api.PATCH('/api/v1/admin/helpdesk/categories/{id}', {
            params: { path: { id } },
            body: { position },
          }),
        );
      }
    },
    onSettled: refresh,
  });
  return { create, update, remove, swap };
}
