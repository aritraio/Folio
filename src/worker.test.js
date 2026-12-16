import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import worker, { resetAuthRateLimits } from './worker';

const env = {
  SUPABASE_URL: 'https://auth.example.test',
  SUPABASE_ANON_KEY: 'public-key',
  OPENAI_API_KEY: 'test-server-only',
  OPENAI_MODEL: 'configured-model',
};

const request = (path, body = {}, headers = {}) =>
  new Request(`https://folio.test/api/${path}`, {
    method: 'POST',
    headers: {
      Origin: 'https://folio.test',
      'Content-Type': 'application/json',
      Cookie: 'folio_access=test-token',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  resetAuthRateLimits();
});

afterEach(() => vi.unstubAllGlobals());

describe('cloud security boundary (P1-10)', () => {
  it('reports unavailable configuration without exposing secrets', async () => {
    const r = await worker.fetch(new Request('https://folio.test/api/session'), {});
    expect(await r.json()).toEqual({ configured: false, ai: false, user: null });
    expect(r.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(r.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
  });

  it('rejects cross-origin mutations before any external calls', async () => {
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);
    const r = await worker.fetch(request('assistant', {}, { Origin: 'https://evil.test' }), env);
    expect(r.status).toBe(403);
    expect(mock).not.toHaveBeenCalled();
  });

  it('clears stale cookie on 401 session failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    const r = await worker.fetch(
      request('assistant', { question: 'spending', month: '2026-01', consent: true }),
      env
    );
    expect(r.status).toBe(401);
    expect(r.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('rejects non-object JSON bodies (null/array) and unknown API routes with JSON errors', async () => {
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: 'u' })));
    vi.stubGlobal('fetch', mock);

    const nullBody = await worker.fetch(request('auth/login', 'null'), env);
    expect(nullBody.status).toBe(400);

    const arrBody = await worker.fetch(request('auth/login', '[]'), env);
    expect(arrBody.status).toBe(400);

    const notFound = await worker.fetch(
      new Request('https://folio.test/api/does-not-exist', {
        headers: { Cookie: 'folio_access=test-token' },
      }),
      env
    );
    expect(notFound.status).toBe(404);
    expect((await notFound.json()).error).toBe('API route not found');
  });

  it('rejects oversized streaming body without Content-Length header', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(25_000));
        controller.close();
      },
    });
    const req = new Request('https://folio.test/api/auth/login', {
      method: 'POST',
      headers: { Origin: 'https://folio.test', 'Content-Type': 'application/json' },
      body: stream,
      duplex: 'half',
    });
    const r = await worker.fetch(req, env);
    expect(r.status).toBe(413);
  });

  it('rate limits repeated auth attempts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    for (let i = 0; i < 15; i += 1) {
      await worker.fetch(
        request(
          'auth/login',
          { email: 'a@b.test', password: 'password123' },
          { 'CF-Connecting-IP': '1.2.3.4' }
        ),
        env
      );
    }
    const limited = await worker.fetch(
      request(
        'auth/login',
        { email: 'a@b.test', password: 'password123' },
        { 'CF-Connecting-IP': '1.2.3.4' }
      ),
      env
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
  });

  it('rejects disallowed workspace keys and maps 409 conflicts on PUT /api/workspace', async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'P0001' }), { status: 409 }));
    vi.stubGlobal('fetch', mock);

    const badProfileKey = await worker.fetch(
      new Request('https://folio.test/api/workspace', {
        method: 'PUT',
        headers: {
          Origin: 'https://folio.test',
          'Content-Type': 'application/json',
          Cookie: 'folio_access=test-token',
        },
        body: JSON.stringify({ revision: 0, data: { folio_profile_sagnik: '{}' } }),
      }),
      env
    );
    expect(badProfileKey.status).toBe(400);

    const conflict = await worker.fetch(
      new Request('https://folio.test/api/workspace', {
        method: 'PUT',
        headers: {
          Origin: 'https://folio.test',
          'Content-Type': 'application/json',
          Cookie: 'folio_access=test-token',
        },
        body: JSON.stringify({ revision: 1, data: { folio_accounts: '[]' } }),
      }),
      env
    );
    expect(conflict.status).toBe(409);
  });

  it('enforces processing consent, quota, and handles invalid AI JSON', async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u' })))
      .mockResolvedValueOnce(new Response('false'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u' })))
      .mockResolvedValueOnce(new Response('true'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: '{not-valid-json' }] }],
          })
        )
      );
    vi.stubGlobal('fetch', mock);
    const r = await worker.fetch(
      request('assistant', { question: 'spending', month: '2026-01', consent: true }),
      env
    );
    expect(r.status).toBe(429);

    const badAi = await worker.fetch(
      request('assistant', { question: 'spending', month: '2026-01', consent: true }),
      env
    );
    expect(badAi.status).toBe(502);
  });

  it('uses structured intent, without ledger data or write tools', async () => {
    const intent = { action: 'merchant', term: 'Riya', month: '2026-01' };
    const mock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'u' })))
      .mockResolvedValueOnce(new Response('true'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'completed',
            output: [{ content: [{ type: 'output_text', text: JSON.stringify(intent) }] }],
          })
        )
      );
    vi.stubGlobal('fetch', mock);
    const r = await worker.fetch(
      request('assistant', { question: 'Spent on Riya?', month: '2026-01', consent: true }),
      env
    );
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ intent });
    const sent = JSON.parse(mock.mock.calls[2][1].body);
    expect(sent.store).toBe(false);
    expect(sent.tools).toBeUndefined();
    expect(sent.text.format.strict).toBe(true);
    expect(JSON.stringify(sent)).not.toContain('ledger_transactions');
  });

  it('scopes cloud reads to the verified user JWT and ID', async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'user-a' })))
      .mockResolvedValueOnce(new Response('[]'));
    vi.stubGlobal('fetch', mock);
    const r = await worker.fetch(
      new Request('https://folio.test/api/workspace', { headers: { Cookie: 'folio_access=token' } }),
      env
    );
    expect(r.status).toBe(200);
    expect(mock.mock.calls[1][0]).toContain('user_id=eq.user-a');
    expect(mock.mock.calls[1][1].headers.Authorization).toBe('Bearer token');
  });
});
