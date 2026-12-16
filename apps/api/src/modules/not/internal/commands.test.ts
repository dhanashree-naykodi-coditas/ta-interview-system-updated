import { describe, expect, it } from 'vitest';
import { CommandRegistry } from '../../../platform/commands.js';
import { registerPushCommands } from './commands.js';

// T-NOT-10: `vapid generate` prints a new key pair in the environment-variable format, once.
describe('vapid generate', () => {
  it('prints a public and a private key that the config loader accepts', async () => {
    const registry = new CommandRegistry();
    registerPushCommands(registry);
    const lines: string[] = [];
    const spec = registry.find('vapid', 'generate');
    expect(spec).toBeDefined();
    await spec!.run({
      args: {},
      actor: { type: 'operator', id: 'op', label: 'op' },
      out: (l) => void lines.push(l),
    });
    const env = Object.fromEntries(
      lines.filter((l) => l.includes('=')).map((l) => l.split('=') as [string, string]),
    );
    const { loadPushConfig } = await import('./push-config.js');
    const config = loadPushConfig({ ...env, VAPID_SUBJECT: 'mailto:ops@example.test' });
    expect(config.sender).not.toBeNull();
    expect(config.publicKey).toBe(env.VAPID_PUBLIC_KEY);
  });
});
