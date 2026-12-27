import worker, { type EdgeEnv } from './worker';

const env: EdgeEnv = {
  API_ORIGIN: 'https://api-host.example.net',
  EDGE_PROXY_SECRET: 'edge-secret-0123456789-0123456789-01',
};

const upstream = vi.fn<typeof fetch>();
beforeEach(() => {
  upstream.mockReset();
  upstream.mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', upstream);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Runs one visitor request through the Worker, and returns what it sent to the API. */
async function send(url: string, init: RequestInit = {}) {
  const response = await worker.fetch(new Request(url, init), env);
  const [target, options] = upstream.mock.calls[0] ?? [];
  return {
    response,
    url: target instanceof URL ? target.href : target,
    init: options ?? {},
    headers: new Headers(options?.headers),
  };
}

describe('edge worker', () => {
  it('forwards method, path, query, body and cookies to the API origin', async () => {
    const sent = await send('https://app.example.com/api/v1/auth/login?a=1&b=%2F', {
      method: 'POST',
      headers: { Cookie: 'staffhub_refresh=abc', 'Content-Type': 'application/json' },
      body: '{"email":"a@b.test"}',
    });
    expect(sent.url).toBe('https://api-host.example.net/api/v1/auth/login?a=1&b=%2F');
    expect(sent.init.method).toBe('POST');
    expect(sent.headers.get('cookie')).toBe('staffhub_refresh=abc');
    expect(sent.headers.get('content-type')).toBe('application/json');
    expect(await new Response(sent.init.body).text()).toBe('{"email":"a@b.test"}');
  });

  it('sets the secret and the client address, replacing any the visitor sent', async () => {
    const sent = await send('https://app.example.com/api/v1/me', {
      headers: {
        'x-edge-secret': 'guess',
        'x-edge-client-ip': '1.2.3.4',
        'CF-Connecting-IP': '203.0.113.9',
      },
    });
    expect(sent.headers.get('x-edge-secret')).toBe(env.EDGE_PROXY_SECRET);
    expect(sent.headers.get('x-edge-client-ip')).toBe('203.0.113.9');
  });

  it('without CF-Connecting-IP no client address header is sent', async () => {
    const sent = await send('https://app.example.com/api/v1/me', {
      headers: { 'x-edge-client-ip': '1.2.3.4' },
    });
    expect(sent.headers.has('x-edge-client-ip')).toBe(false);
  });

  it('passes both Set-Cookie headers and a 304 back unchanged', async () => {
    const headers = new Headers({ ETag: '"x"' });
    headers.append('Set-Cookie', 'a=1; HttpOnly');
    headers.append('Set-Cookie', 'b=2; Secure');
    upstream.mockResolvedValue(new Response(null, { status: 304, headers }));
    const { response } = await send('https://app.example.com/files/a.png?sig=1');
    expect(response.status).toBe(304);
    expect(response.headers.getSetCookie()).toEqual(['a=1; HttpOnly', 'b=2; Secure']);
    expect(response.headers.get('etag')).toBe('"x"');
  });

  it('never follows a redirect or caches an answer', async () => {
    const sent = await send('https://app.example.com/health');
    expect(sent.init).toMatchObject({ redirect: 'manual', cache: 'no-store' });
  });

  it('an unreachable API answers 503 application/problem+json with code SERVICE_UNAVAILABLE', async () => {
    upstream.mockRejectedValue(new Error('connect to api-host.example.net failed'));
    const { response } = await send('https://app.example.com/api/v1/me');
    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(body).not.toContain('api-host');
  });

  it('the secret only ever goes to the API, whatever the path looks like', async () => {
    for (const path of ['//evil.example/api/x', '/docs/', '/openapi.json', '/apifoo']) {
      const { response } = await send(`https://app.example.com${path}`);
      expect(response.status).toBe(404);
    }
    expect(upstream).not.toHaveBeenCalled();
    const sent = await send('https://app.example.com/api//evil.example/x');
    expect(sent.url).toBe('https://api-host.example.net/api//evil.example/x');
  });
});
