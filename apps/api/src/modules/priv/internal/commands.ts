import { AppError } from '../../../platform/errors.js';
import type { CommandRegistry } from '../../../platform/commands.js';
import type { PrivacyService } from './privacy-service.js';
import type { RetentionService } from './retention-service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_REASON = 3;

function candidateId(value: string | undefined): string {
  if (!value || !UUID.test(value)) {
    throw new AppError(
      'validation_failed',
      'The candidate id must be a UUID (the id in the address of their page).',
    );
  }
  return value;
}

/**
 * `candidate erase | export` and `retention run` (docs/modules/PRIV/design.md sections 3 to 5). The
 * runner asks for the operator's name and audits every run. Output holds counts and ids; only
 * `candidate export` prints personal data, because that is its purpose.
 */
export function registerPrivacyCommands(
  registry: CommandRegistry,
  deps: { privacy: PrivacyService; retention: RetentionService | null },
): void {
  const { privacy, retention } = deps;

  registry.register({
    group: 'candidate',
    name: 'erase',
    description:
      'Erase a candidate on request: contacts, notes and photos go, the audit trail loses personal values',
    options: {
      id: { description: 'The candidate id (UUID)', required: true },
      reason: { description: 'Why, in a few words (e.g. the request reference)', required: true },
      'dry-run': { description: 'Pass "yes" to show what would be removed and change nothing' },
    },
    run: async ({ args, actor, out }) => {
      const reason = (args.reason ?? '').trim();
      if (reason.length < MIN_REASON) {
        throw new AppError(
          'validation_failed',
          `Give a reason of at least ${MIN_REASON} characters.`,
        );
      }
      const dryRun = args['dry-run'] === 'yes';
      const result = await privacy.erase(actor, {
        candidateId: candidateId(args.id),
        reason,
        dryRun,
      });
      out(dryRun ? 'Dry run: nothing was changed. This would remove:' : 'Erasure finished:');
      if (result.alreadyErased)
        out('This candidate was already erased; the audit scrub was re-checked.');
      out(`Candidate records: ${result.candidatesErased}`);
      out(`Photos deleted: ${result.photosDeleted}`);
      out(`Interview notes cleared: ${result.interviewsScrubbed}`);
      out(`Audit rows scrubbed: ${result.auditRowsScrubbed}`);
    },
  });

  registry.register({
    group: 'candidate',
    name: 'export',
    description:
      'Print everything held about a candidate as JSON, for an access request (no photo bytes)',
    options: { id: { description: 'The candidate id (UUID)', required: true } },
    run: async ({ args, out }) => {
      out(JSON.stringify(await privacy.exportCandidate(candidateId(args.id)), null, 2));
    },
  });

  registry.register({
    group: 'retention',
    name: 'run',
    description: 'Run the retention job now (it also runs daily on its own)',
    options: {
      'dry-run': { description: 'Pass "yes" to count what would be removed and change nothing' },
    },
    run: async ({ args, out }) => {
      if (!retention) {
        throw new AppError(
          'not_ready',
          'DATABASE_URL_RETENTION is not set, so retention cannot run here.',
        );
      }
      const dryRun = args['dry-run'] === 'yes';
      const result = await retention.run(new Date(), { dryRun });
      out(`${dryRun ? 'Dry run: ' : ''}Retention outcome: ${result.outcome}`);
      for (const [name, value] of Object.entries(result.counts)) out(`${name}: ${value}`);
      if (result.failedSteps.length > 0) out(`Failed steps: ${result.failedSteps.join(', ')}`);
    },
  });
}
