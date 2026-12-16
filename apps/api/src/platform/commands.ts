/**
 * Operator commands: a registry that every module can add to without importing another module
 * (docs/modules/AUTH/design.md section 6). The runner that asks for the operator's name and audits
 * each run is in cli/operator.ts, because it needs the audit module and platform code may not
 * import modules.
 */

export interface CommandOption {
  readonly description: string;
  readonly required?: boolean;
  /** Left out of the audit record and the output (a password, a key). */
  readonly secret?: boolean;
}

export interface OperatorActor {
  readonly type: 'operator';
  readonly id: string;
  readonly label: string;
}

export interface CommandContext {
  readonly args: Readonly<Record<string, string>>;
  readonly actor: OperatorActor;
  out(line: string): void;
}

export interface CommandSpec {
  readonly group: string;
  readonly name: string;
  readonly description: string;
  readonly options: Readonly<Record<string, CommandOption>>;
  run(context: CommandContext): Promise<void>;
}

export class CommandRegistry {
  private readonly commands = new Map<string, CommandSpec>();

  register(spec: CommandSpec): void {
    const key = `${spec.group} ${spec.name}`;
    if (this.commands.has(key)) throw new Error(`Command "${key}" is already registered`);
    this.commands.set(key, spec);
  }

  find(group: string | undefined, name: string | undefined): CommandSpec | undefined {
    return this.commands.get(`${group ?? ''} ${name ?? ''}`);
  }

  all(): CommandSpec[] {
    return [...this.commands.values()].sort((a, b) =>
      `${a.group} ${a.name}`.localeCompare(`${b.group} ${b.name}`),
    );
  }
}

export function usageOf(spec: CommandSpec): string {
  const options = Object.entries(spec.options)
    .map(([name, option]) => (option.required ? `--${name} <value>` : `[--${name} <value>]`))
    .join(' ');
  return `${spec.group} ${spec.name}${options ? ` ${options}` : ''}`;
}
