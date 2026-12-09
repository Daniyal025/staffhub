import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export function useTicketCategories() {
  return useQuery({
    queryKey: ['helpdesk', 'categories'],
    queryFn: async () => unwrap(await api.GET('/api/v1/helpdesk/categories')).items,
  });
}

export interface TicketListParams {
  page?: number;
  pageSize?: number;
  status?: 'open' | 'in_progress' | 'resolved' | 'closed';
}

/** The signed-in person's own tickets. */
export function useMyTickets(params: TicketListParams) {
  return useQuery({
    queryKey: ['helpdesk', 'tickets', params],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/helpdesk/tickets', { params: { query: params } })),
  });
}
