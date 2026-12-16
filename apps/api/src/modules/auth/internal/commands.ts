import type { CommandRegistry } from '../../../platform/commands.js';
import type { AuthService } from './auth-service.js';

/**
 * `user create | deactivate | reset-password | list` (docs/modules/AUTH/design.md section 6). A
 * one-time password goes to the terminal only: it is not logged, audited or stored in plain form.
 */
export function registerAuthCommands(registry: CommandRegistry, deps: { auth: AuthService }): void {
  const { auth } = deps;

  registry.register({
    group: 'user',
    name: 'create',
    description: 'Create an account with a one-time password',
    options: {
      username: { description: '3-64 characters: a-z 0-9 . _ -', required: true },
      name: { description: 'Display name', required: true },
    },
    run: async ({ args, actor, out }) => {
      const created = await auth.createUser(
        { username: args.username ?? '', displayName: args.name ?? '' },
        actor,
      );
      out(`Created user "${created.username}".`);
      out(`Password: ${created.oneTimePassword}`);
      out('Shown once. The user must change it at first sign-in.');
    },
  });

  registry.register({
    group: 'user',
    name: 'deactivate',
    description: 'Deactivate an account and end its sessions',
    options: { username: { description: 'The account', required: true } },
    run: async ({ args, actor, out }) => {
      await auth.deactivateUser(args.username ?? '', actor);
      out(`Deactivated "${args.username}". Their sessions have ended.`);
    },
  });

  registry.register({
    group: 'user',
    name: 'reset-password',
    description: 'Issue a new one-time password; clears a lock and ends sessions',
    options: { username: { description: 'The account', required: true } },
    run: async ({ args, actor, out }) => {
      const reset = await auth.resetPassword(args.username ?? '', actor);
      out(`Password reset for "${args.username}".`);
      out(`Password: ${reset.oneTimePassword}`);
      out('Shown once. The user must change it at next sign-in.');
    },
  });

  registry.register({
    group: 'user',
    name: 'list',
    description: 'List accounts and their state',
    options: {},
    run: async ({ out }) => {
      for (const user of await auth.listUsersForOperator()) {
        const state = [user.active ? 'active' : 'inactive'];
        if (user.locked) state.push('locked');
        if (user.mustChange) state.push('must change password');
        out(`${user.username.padEnd(24)} ${user.displayName.padEnd(30)} ${state.join(', ')}`);
      }
    },
  });
}
