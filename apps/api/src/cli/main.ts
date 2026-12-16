import { userInfo } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { createContainer } from '../composition.js';
import { registerAuthCommands } from '../modules/auth/index.js';
import { registerPushCommands } from '../modules/not/index.js';
import { registerPrivacyCommands } from '../modules/priv/index.js';
import { registerSettingsCommands } from '../modules/set/index.js';
import { describeError } from '../platform/errors.js';
import { CommandRegistry } from '../platform/commands.js';
import { runOperatorCli } from './operator.js';

// Operator tool: `node dist/cli.js <group> <command> [options]`. It needs DATABASE_URL, so it runs
// only where someone already has access to the database; it opens no port (FR-AUTH-07).
// Commands from other modules are registered here as those modules are built.

const container = createContainer(process.env);
const registry = new CommandRegistry();
registerAuthCommands(registry, { auth: container.auth });
registerSettingsCommands(registry, { settings: container.settings, uow: container.uow });
registerPushCommands(registry);
if (container.privacy) {
  registerPrivacyCommands(registry, { privacy: container.privacy, retention: container.retention });
}

const terminal = createInterface({ input: process.stdin, output: process.stderr });
let exitCode: number;
try {
  exitCode = await runOperatorCli(process.argv.slice(2), {
    registry,
    uow: container.uow,
    prompt: (question) => terminal.question(question),
    osUser: userInfo().username,
    out: (line) => console.log(line),
    err: (line) => console.error(line),
    report: (error) =>
      container.logger.error(
        { event: 'operator.command_failed', err: describeError(error) },
        'operator command failed',
      ),
  });
} finally {
  terminal.close();
  await container.shutdown();
}
process.exit(exitCode);
