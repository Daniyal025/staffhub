import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, unwrap } from '@/api/client';
import type { components } from '@/api/schema';

export type AdminPost = components['schemas']['AdminPost'];
export type AdminPostListItem = components['schemas']['AdminPostListItem'];
export type ReadStatistics = components['schemas']['ReadStatistics'];
type Paths = import('@/api/schema').paths;
export type CreatePostRequest = NonNullable<
  Paths['/api/v1/admin/posts']['post']['requestBody']
>['content']['application/json'];
export type UpdatePostRequest = NonNullable<
  Paths['/api/v1/admin/posts/{id}']['patch']['requestBody']
>['content']['application/json'];

export interface AdminPostsParams {
  page?: number;
  pageSize?: number;
  status?: 'draft' | 'scheduled' | 'published' | 'archived';
  kind?: 'news' | 'announcement';
  q?: string;
}

export const POSTS_PAGE_SIZE = 20;

export function useAdminPosts(params: AdminPostsParams) {
  return useQuery({
    queryKey: ['admin', 'posts', params],
    placeholderData: keepPreviousData,
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/posts', { params: { query: params } })),
  });
}

export function useAdminPost(id: string) {
  return useQuery({
    queryKey: ['admin', 'post', id],
    queryFn: async () =>
      unwrap(await api.GET('/api/v1/admin/posts/{id}', { params: { path: { id } } })),
  });
}

export function useReadStatistics(id: string) {
  return useQuery({
    queryKey: ['admin', 'post', id, 'reads'],
    queryFn: async () =>
      unwrap(
        await api.GET('/api/v1/admin/posts/{id}/acknowledgements', { params: { path: { id } } }),
      ),
  });
}

/** What a post change moves: the feed, the post's own page, Home and the admin lists. */
function invalidatePosts(queryClient: QueryClient, id?: string): Promise<unknown> {
  const keys: unknown[][] = [['posts'], ['dashboard'], ['admin', 'posts'], ['admin', 'dashboard']];
  if (id) keys.push(['post', id], ['admin', 'post', id]);
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreatePostRequest) =>
      unwrap(await api.POST('/api/v1/admin/posts', { body })),
    onSuccess: (post) => {
      queryClient.setQueryData(['admin', 'post', post.id], post);
      return invalidatePosts(queryClient);
    },
  });
}

/** Every write to an existing post: the cached post is replaced with the API's answer. */
export function usePostMutations(id: string) {
  const queryClient = useQueryClient();
  const path = { params: { path: { id } } };
  const settle = (post: AdminPost) => {
    queryClient.setQueryData(['admin', 'post', id], post);
    return invalidatePosts(queryClient, id);
  };
  const refresh = () => invalidatePosts(queryClient, id);

  const update = useMutation({
    mutationFn: async (body: UpdatePostRequest) =>
      unwrap(await api.PATCH('/api/v1/admin/posts/{id}', { ...path, body })),
    onSuccess: settle,
  });
  const publish = useMutation({
    mutationFn: async (publishedAt?: string) =>
      unwrap(
        await api.POST('/api/v1/admin/posts/{id}/publish', {
          ...path,
          body: publishedAt ? { publishedAt } : {},
        }),
      ),
    onSuccess: settle,
  });
  const unpublish = useMutation({
    mutationFn: async () => unwrap(await api.POST('/api/v1/admin/posts/{id}/unpublish', path)),
    onSuccess: settle,
  });
  const archive = useMutation({
    mutationFn: async () => unwrap(await api.POST('/api/v1/admin/posts/{id}/archive', path)),
    onSuccess: settle,
  });
  const remove = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/posts/{id}', path));
    },
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ['admin', 'post', id] });
      return refresh();
    },
  });
  const uploadCover = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('cover', file, file.name);
      return unwrap(
        await api.PUT('/api/v1/admin/posts/{id}/cover', {
          ...path,
          body: form as unknown as { cover: string },
          bodySerializer: (body) => body as unknown as FormData,
        }),
      );
    },
    onSuccess: settle,
  });
  const removeCover = useMutation({
    mutationFn: async () => {
      unwrap(await api.DELETE('/api/v1/admin/posts/{id}/cover', path));
    },
    onSuccess: () => {
      queryClient.setQueryData<AdminPost>(['admin', 'post', id], (post) =>
        post ? { ...post, coverUrl: null } : post,
      );
      return refresh();
    },
  });
  return { update, publish, unpublish, archive, remove, uploadCover, removeCover };
}
