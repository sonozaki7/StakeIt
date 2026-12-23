import { expect, it, vi } from 'vitest';

it('never reads the database through the Next.js cache', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost:1');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  const fetchMock = vi.fn(async (..._args: Parameters<typeof fetch>) => new Response('[]', { headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  const { getGoal } = await import('@/lib/supabase');
  await getGoal('00000000-0000-0000-0000-000000000000').catch(() => null);
  expect(fetchMock).toHaveBeenCalled();
  expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store');
  vi.unstubAllGlobals();
});
