import type { Hook, HookContext } from '../types/index.js';

export type HookRunMode = 'series' | 'parallel';

export async function executeHooks(
  hooks: Hook[] | undefined,
  ctx: HookContext,
  value?: unknown,
  options: { mode?: HookRunMode } = {},
): Promise<void> {
  if (!hooks || hooks.length === 0) return;

  const mode: HookRunMode = options.mode ?? 'series';

  if (mode === 'parallel') {
    await Promise.all(hooks.map(async (hook) => hook(ctx, value)));
    return;
  }

  for (const hook of hooks) {
    await hook(ctx, value);
  }
}

