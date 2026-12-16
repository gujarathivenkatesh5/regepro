import { describe, expect, it, vi } from 'vitest';
import { generateText, hashIdempotencyKey } from '@/lib/ai.server';
import { withPlaceProtection } from '@/lib/place-names';
import { applyAiTaskPreferences } from '@/lib/ai-task-settings';

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { rpc: vi.fn(async () => ({ data: true, error: null })) } }));
vi.mock('@/lib/place-names.server', () => ({ loadProtectedPlaces: vi.fn(async () => ({ names: ['Fixture shop'], places: ['Kurnool'], summary: 'Kurnool' })) }));

describe('actual AI claim identity is handed to review recovery before inference', () => {
  it('uses the final task-adjusted prompt, not a separate caller hash', async () => {
    const callback = vi.fn(async (_key: string) => { throw new Error('Stop before inference'); });
    const input = 'Review fixture with protected location spelling.';
    const requestKey = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await expect(generateText(input, 'low', 'review', { requestKey, onRequestClaim: callback })).rejects.toThrow('Stop before inference');
    expect(callback).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledWith(await hashIdempotencyKey(`-\u0000-\u0000review\u0000review\u0000low\u0000${requestKey}\u0000${input}`));
  });
});

it('links the exact place-protected and task-adjusted identity before provider execution', async () => {
  const input = 'Fixture review.';
  const requestKey = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const preferences = { tone: 'Natural' };
  const protectedPrompt = withPlaceProtection(input, { names: ['Fixture shop'], places: ['Kurnool'], summary: 'Kurnool' });
  const finalPrompt = applyAiTaskPreferences(protectedPrompt, preferences);
  const callback = vi.fn(async (_key: string) => { throw new Error('Identity saved; stop fixture'); });
  await expect(generateText(input, 'low', 'review', { businessId: 'FIXTURE001', requestKey, taskSettings: preferences, onRequestClaim: callback })).rejects.toThrow('Identity saved; stop fixture');
  const exact = await hashIdempotencyKey(`FIXTURE001\u0000-\u0000review\u0000review\u0000low\u0000${requestKey}\u0000${finalPrompt}`);
  const old = await hashIdempotencyKey(`FIXTURE001\u0000-\u0000review\u0000review\u0000low\u0000${requestKey}\u0000${input}`);
  expect(exact).not.toBe(old);
  expect(callback).toHaveBeenCalledExactlyOnceWith(exact);
});
