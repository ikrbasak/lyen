import type {
  OAuthClientInformationMixed,
  OAuthClientProvider,
  OAuthTokens,
} from '@modelcontextprotocol/client';
import { describe, expect, test } from 'vitest';
import type { Client, RemoteServer } from '#src/index';
import { listen } from '#test/host';
import type { Host } from '#test/host';
import { failure, remote } from '#test/set';
import { modern, shop } from '#test/shop';

function connect(url: string, more: Partial<RemoteServer>): Client {
  return remote(url, { server: { url, ...more } });
}

type Login = {
  readonly provider: OAuthClientProvider;
  readonly seen: { url: URL | undefined; tokens: OAuthTokens | undefined };
};

function login(): Login {
  const seen: Login['seen'] = { url: undefined, tokens: undefined };
  const kept = { verifier: '' };
  const info: OAuthClientInformationMixed = { client_id: 'lyen' };
  const provider: OAuthClientProvider = {
    redirectUrl: 'http://127.0.0.1/back',
    clientMetadata: { redirect_uris: ['http://127.0.0.1/back'] },
    clientInformation: () => info,
    tokens: () => seen.tokens,
    saveTokens: (tokens) => {
      seen.tokens = tokens;
    },
    redirectToAuthorization: (url) => {
      seen.url = url;
    },
    saveCodeVerifier: (verifier) => {
      kept.verifier = verifier;
    },
    codeVerifier: () => kept.verifier,
  };
  return { provider, seen };
}

// Signs people in, on another address than the MCP server.
async function authority(asked: Request[]): Promise<Host> {
  return listen(async (request) => {
    asked.push(request);
    const { origin, pathname } = new URL(request.url);
    if (pathname === '/token') {
      return Response.json({ access_token: 'good', token_type: 'Bearer' });
    }
    if (pathname !== '/.well-known/oauth-authorization-server') {
      return new Response('', { status: 404 });
    }
    return Response.json({
      issuer: origin,
      authorization_endpoint: `${origin}/authorize`,
      token_endpoint: `${origin}/token`,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
    });
  });
}

function locked(issuer: string): (request: Request) => Promise<Response> {
  const answer = modern(shop());
  return async (request) => {
    const { origin, pathname } = new URL(request.url);
    if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return Response.json({ resource: `${origin}/mcp`, authorization_servers: [issuer] });
    }
    if (request.headers.get('authorization') === 'Bearer good') {
      return answer(request);
    }
    const where = `${origin}/.well-known/oauth-protected-resource`;
    return new Response('', {
      status: 401,
      headers: { 'www-authenticate': `Bearer resource_metadata="${where}"` },
    });
  };
}

describe('auth', () => {
  test('sends headers, which can change with each request', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const count = { now: 0 };
    const client = open.use(
      connect(url, {
        headers: async () => {
          count.now += 1;
          return { authorization: `Bearer ${count.now}` };
        },
      }),
    );
    const first = await client.call('who', {});
    const second = await client.call('who', {});

    expect(first.text).toMatch(/^Bearer \d+$/u);
    expect(second.text).not.toBe(first.text);
  });

  test('takes a function that gives a token', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(await listen(modern(shop())));
    const client = open.use(connect(url, { auth: { token: async () => 'mine' } }));

    await expect(client.call('who', {})).resolves.toMatchObject({ text: 'Bearer mine' });
  });

  test('says when the credentials are wrong, without the details', async () => {
    await using open = new AsyncDisposableStack();
    const { url } = open.use(
      await listen(async () => new Response('secret detail', { status: 403 })),
    );
    const error = await failure(open.use(connect(url, {})).list());

    expect(error).toMatchObject({
      reason: 'unauthorized',
      message: 'The MCP server "shop" needs other credentials',
      isRetryable: false,
    });
  });

  test('signs in with an OAuth provider, and gives own headers only to the server', async () => {
    await using open = new AsyncDisposableStack();
    const asked: Request[] = [];
    const { url: issuer } = open.use(await authority(asked));
    const { url } = open.use(await listen(locked(new URL(issuer).origin)));
    const { provider, seen } = login();
    const client = open.use(connect(url, { auth: provider, headers: { 'x-key': 'secret' } }));

    await expect(client.list()).rejects.toMatchObject({ reason: 'unauthorized' });
    expect(seen.url?.href).toContain('/authorize?');

    const iss = new URL(issuer).origin;
    await client.finish(new URLSearchParams({ code: 'code', iss }));

    await expect(client.call('who', {})).resolves.toMatchObject({ text: 'Bearer good' });
    expect(asked.map(({ headers }) => headers.get('x-key'))).not.toContain('secret');
    expect(asked.map(({ url: at }) => new URL(at).pathname)).toContain('/token');
  });

  test('does not follow a redirect to another address', async () => {
    await using open = new AsyncDisposableStack();
    const asked: Request[] = [];
    const other = open.use(await authority(asked));
    const { url } = open.use(
      await listen(async () => Response.redirect(`${new URL(other.url).origin}/x`, 307)),
    );
    const error = await failure(open.use(connect(url, { headers: { 'x-key': 'secret' } })).list());

    expect(error).toMatchObject({ name: 'ConnectionError' });
    expect(asked).toStrictEqual([]);
  });
});
