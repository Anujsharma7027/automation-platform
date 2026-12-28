import { AuthRequiredError, PermanentIntegrationError, RateLimitError, TransientIntegrationError } from './errors';
import { authorizedRequest } from './http';
import { AuthContext } from './integration.types';

const auth: AuthContext = {
  connectionId: 'conn-1',
  accountEmail: 'ada@example.com',
  getAccessToken: () => Promise.resolve('token-1'),
};

describe('authorizedRequest executionCertainty', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('tags 429 rate limits and 400 client errors as pre_dispatch on mutating requests', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429 }));
    await authorizedRequest(auth, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: {} }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(RateLimitError);
        expect((err as RateLimitError).executionCertainty).toBe('pre_dispatch');
      },
    );

    global.fetch = jest.fn().mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'bad request' } }), { status: 400 }));
    await authorizedRequest(auth, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: {} }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(PermanentIntegrationError);
        expect((err as PermanentIntegrationError).executionCertainty).toBe('pre_dispatch');
      },
    );
  });

  it('tags 401 auth rejection as pre_dispatch after refresh attempt', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}', { status: 401 }));

    await authorizedRequest(auth, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: {} }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(AuthRequiredError);
        expect((err as AuthRequiredError).executionCertainty).toBe('pre_dispatch');
      },
    );
  });

  it('keeps 5xx and network failures ambiguous on POST, but pre_dispatch on GET', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await authorizedRequest(auth, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: {} }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(TransientIntegrationError);
        expect((err as TransientIntegrationError).executionCertainty).toBeUndefined();
      },
    );

    global.fetch = jest.fn().mockRejectedValueOnce(new Error('timeout'));
    await authorizedRequest(auth, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', json: {} }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(TransientIntegrationError);
        expect((err as TransientIntegrationError).executionCertainty).toBeUndefined();
      },
    );

    global.fetch = jest.fn().mockResolvedValueOnce(new Response('{}', { status: 503 }));
    await authorizedRequest(auth, 'https://sheets.googleapis.com/v4/spreadsheets/abc/values/1:1', { method: 'GET' }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(TransientIntegrationError);
        expect((err as TransientIntegrationError).executionCertainty).toBe('pre_dispatch');
      },
    );

    global.fetch = jest.fn().mockRejectedValueOnce(new Error('network down'));
    await authorizedRequest(auth, 'https://sheets.googleapis.com/v4/spreadsheets/abc/values/1:1', { method: 'GET' }).then(
      () => { throw new Error('expected throw'); },
      (err: unknown) => {
        expect(err).toBeInstanceOf(TransientIntegrationError);
        expect((err as TransientIntegrationError).executionCertainty).toBe('pre_dispatch');
      },
    );
  });
});
