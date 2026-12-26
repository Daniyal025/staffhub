/**
 * The one public address. Pages come from the build as static files; this runs only for the API, its
 * file links and its health check, and passes them to the API's own host. Everything stays on one
 * origin, so the sign-in cookie is first-party and the browser policy can be strict.
 */
export interface EdgeEnv {
  /** The API's own host, such as https://api-host.example.net. */
  API_ORIGIN: string;
  /** Shared with the API, which refuses requests without it. */
  EDGE_PROXY_SECRET: string;
}

const SECRET_HEADER = 'x-edge-secret';
const CLIENT_IP_HEADER = 'x-edge-client-ip';

function problem(status: number, title: string, code: string, detail: string): Response {
  return new Response(JSON.stringify({ type: 'about:blank', title, status, code, detail }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request: Request, env: EdgeEnv): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    if (!/^\/(api\/|files\/|health$)/.test(pathname)) {
      return problem(404, 'Not Found', 'NOT_FOUND', 'There is nothing at this address');
    }
    // Set part by part: resolving a path like //host/x against the origin would change the host.
    const target = new URL(env.API_ORIGIN);
    target.pathname = pathname;
    target.search = search;

    const headers = new Headers(request.headers);
    headers.set(SECRET_HEADER, env.EDGE_PROXY_SECRET);
    // The API trusts this address for its limits, so a visitor's own copy must never get through.
    headers.delete(CLIENT_IP_HEADER);
    const client = request.headers.get('CF-Connecting-IP');
    if (client) headers.set(CLIENT_IP_HEADER, client);

    try {
      return await fetch(target, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
        cache: 'no-store',
      });
    } catch {
      return problem(
        503,
        'Service Unavailable',
        'SERVICE_UNAVAILABLE',
        'The service cannot be reached right now. Try again in a minute',
      );
    }
  },
};
