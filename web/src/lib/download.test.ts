import { http, HttpResponse } from 'msw';
import { tokenStore } from '@/api/client';
import { server } from '@/test/server';
import { downloadFile } from './download';

describe('downloadFile', () => {
  it('sends the bearer token and the query, names the file from Content-Disposition, and revokes the URL', async () => {
    let auth = '';
    let query = '';
    server.use(
      http.get('/api/v1/admin/users/export.csv', ({ request }) => {
        auth = request.headers.get('Authorization') ?? '';
        query = new URL(request.url).search;
        return new HttpResponse('Name,Email\n', {
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': 'attachment; filename="staffhub-users-2026-12-12.csv"',
          },
        });
      }),
    );
    tokenStore.set('t-1');
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });

    await downloadFile(
      '/api/v1/admin/users/export.csv',
      { status: 'active', role: undefined },
      'staffhub-users.csv',
    );

    expect(auth).toBe('Bearer t-1');
    expect(query).toBe('?status=active');
    expect(names).toEqual(['staffhub-users-2026-12-12.csv']);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    click.mockRestore();
  });

  it('throws the API problem when the download is refused', async () => {
    server.use(
      http.get('/api/v1/admin/users/export.csv', () =>
        HttpResponse.json({ status: 403, code: 'FORBIDDEN' }, { status: 403 }),
      ),
    );
    await expect(downloadFile('/api/v1/admin/users/export.csv', {}, 'x.csv')).rejects.toMatchObject(
      {
        code: 'FORBIDDEN',
      },
    );
  });
});
