import { AppError } from '../platform/errors.js';
import {
  usageOf,
  type CommandRegistry,
  type CommandSpec,
  type OperatorActor,
} from '../platform/commands.js';
import type { UnitOfWork } from '../platform/unit-of-work.js';
import { record } from '../modules/aud/index.js';

/**
 * The operator tool's runner (FR-AUTH-07, docs/modules/AUTH/design.md section 6). It has no network
 * listener: it runs on a machine that has the database URL, asks who is at the keyboard, and writes
 * an `operator.command` audit row before the command does anything.
 *
 * Exit codes: 0 done, 1 the command failed, 2 the command line was wrong.
 */

export interface CliDeps {
  readonly registry: CommandRegistry;
  readonly uow: UnitOfWork;
  prompt(question: string): Promise<string>;
  readonly osUser: string;
  out(line: string): void;
  err(line: string): void;
  /** Called with the real cause of a failure so the application log has it; the screen does not. */
  report?(error: unknown): void;
}

type Parsed = { ok: true; args: Record<string, string> } | { ok: false; message: string };

function parseOptions(spec: CommandSpec, rest: string[]): Parsed {
  const args: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i] ?? '';
    if (!token.startsWith('--')) return { ok: false, message: `Unexpected "${token}".` };
    const equals = token.indexOf('=');
    const name = token.slice(2, equals === -1 ? undefined : equals);
    if (!Object.hasOwn(spec.options, name))
      return { ok: false, message: `Unknown option --${name}.` };
    let value: string | undefined;
    if (equals !== -1) {
      value = token.slice(equals + 1);
    } else {
      value = rest[i + 1];
      i += 1;
    }
    if (value === undefined) return { ok: false, message: `--${name} needs a value.` };
    args[name] = value;
  }
  for (const [name, option] of Object.entries(spec.options)) {
    if (option.required && args[name] === undefined) {
      return { ok: false, message: `--${name} is required.` };
    }
  }
  return { ok: true, args };
}

function showUsage(deps: CliDeps, problem: string, spec?: CommandSpec): void {
  deps.err(problem);
  if (spec) {
    deps.err(`Usage: ${usageOf(spec)}`);
    return;
  }
  deps.err('Commands:');
  for (const command of deps.registry.all()) {
    deps.err(`  ${usageOf(command)}`);
    deps.err(`      ${command.description}`);
  }
}

export async function runOperatorCli(argv: string[], deps: CliDeps): Promise<number> {
  const [group, name, ...rest] = argv;
  const spec = deps.registry.find(group, name);
  if (!spec) {
    showUsage(
      deps,
      group ? `Unknown command "${argv.slice(0, 2).join(' ')}".` : 'No command given.',
    );
    return 2;
  }
  const parsed = parseOptions(spec, rest);
  if (!parsed.ok) {
    showUsage(deps, parsed.message, spec);
    return 2;
  }

  const operatorName = (await deps.prompt('Operator name (who is running this?): ')).trim();
  if (operatorName.length < 2 || operatorName.length > 100) {
    deps.err('The operator name must be 2 to 100 characters. Nothing was run.');
    return 2;
  }
  const actor: OperatorActor = {
    type: 'operator',
    id: deps.osUser,
    label: `${deps.osUser} / ${operatorName}`,
  };

  const shown: Record<string, string> = {};
  for (const [option, value] of Object.entries(parsed.args)) {
    shown[option] = spec.options[option]?.secret ? '[omitted]' : value;
  }
  try {
    // First, so the record exists even if the command then fails.
    await deps.uow.run((ctx) =>
      record(ctx, {
        action: 'operator.command',
        targetType: 'command',
        targetId: `${spec.group} ${spec.name}`,
        after: { args: shown },
        actor,
      }),
    );
    await spec.run({ args: parsed.args, actor, out: deps.out });
    return 0;
  } catch (error) {
    deps.report?.(error);
    if (error instanceof AppError) {
      deps.err(`Error: ${error.message}`);
    } else {
      deps.err('The command failed. The cause is in the application log.');
    }
    return 1;
  }
}
