import type { CommandRegistry } from '../../../platform/commands.js';
import type { UnitOfWork } from '../../../platform/unit-of-work.js';
import { SETTING_KEYS } from './definitions.js';
import type { SettingsService } from './settings.js';

const show = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** `setting set --key K --value V` and `setting list` (docs/modules/SET/design.md section 6). */
export function registerSettingsCommands(
  registry: CommandRegistry,
  deps: { settings: SettingsService; uow: UnitOfWork },
): void {
  const { settings, uow } = deps;

  registry.register({
    group: 'setting',
    name: 'set',
    description: 'Change one setting (the value is JSON; a plain word is taken as text)',
    options: {
      key: { description: `One of: ${SETTING_KEYS.join(', ')}`, required: true },
      value: { description: 'The new value', required: true },
    },
    run: async ({ args, actor, out }) => {
      const raw = args.value ?? '';
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw;
      }
      const key = args.key ?? '';
      const change = await uow.run((ctx) => settings.set(ctx, key, value, actor));
      out(`${key}: ${show(change.before)} -> ${show(change.after)}`);
    },
  });

  registry.register({
    group: 'setting',
    name: 'list',
    description: 'Show every setting and its current value',
    options: {},
    run: async ({ out }) => {
      const all = await settings.getAll();
      for (const key of SETTING_KEYS) out(`${key.padEnd(30)} ${show(all[key])}`);
    },
  });
}
