import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';

export function useTicketCategories() {
  return useQuery({
    queryKey: ['helpdesk', 'categories'],
    queryFn: async () => unwrap(await api.GET('/api/v1/helpdesk/categories')).items,
  });
}
