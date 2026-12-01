import { describe, expect, it, vi } from 'vitest';
import { ApiError, request } from './client';

describe('HTTP error boundaries', () => {
  it('accepts the empty response from deleting an instance', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(request('/instances/a', { method: 'DELETE' })).resolves.toBeUndefined();
  });
  it('keeps the structured Illegal response for allowed 422 responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ status: 'Illegal', instance: { currentState: '1' } }), {
            status: 422,
          }),
        ),
    );
    const result = await request<{ status: string; instance: { currentState: string } }>(
      '/instances/a/events',
      { method: 'POST', body: '{"event":"unknown"}' },
      [422],
    );
    expect(result.status).toBe('Illegal');
    expect(result.instance.currentState).toBe('1');
  });
  it('preserves parser line information for an invalid schema', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ code: 'INVALID_SCHEMA', message: 'Duplicate event', line: 3 }),
            { status: 400 },
          ),
        ),
    );
    await expect(request('/schema')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_SCHEMA',
      line: 3,
    });
  });
  it('shows a recoverable connection error without automatically retrying a mutation', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetcher);
    await expect(request('/instances', { method: 'POST' })).rejects.toBeInstanceOf(ApiError);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
