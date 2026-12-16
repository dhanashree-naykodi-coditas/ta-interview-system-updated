import { generateVAPIDKeys } from 'web-push';
import type { CommandRegistry } from '../../../platform/commands.js';

/** `vapid generate` (docs/modules/NOT/design.md section 11): a new key pair, printed once. */
export function registerPushCommands(registry: CommandRegistry): void {
  registry.register({
    group: 'vapid',
    name: 'generate',
    description:
      'Print a new VAPID key pair for the environment (replacing keys signs everyone out of alerts)',
    options: {},
    run: async ({ out }) => {
      const keys = generateVAPIDKeys();
      out(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
      out(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
      out('Also set VAPID_SUBJECT to a mailto: or https: contact address.');
    },
  });
}
