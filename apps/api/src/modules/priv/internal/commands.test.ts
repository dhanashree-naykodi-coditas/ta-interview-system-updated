import { describe, expect, it, vi } from 'vitest';
import { CommandRegistry, type OperatorActor } from '../../../platform/commands.js';
import { registerPrivacyCommands } from './commands.js';
import type { PrivacyService } from './privacy-service.js';
import type { RetentionService } from './retention-service.js';

// TC-PRIV-07 to 09, 11 (T-PRIV-04, 05): the operator commands call the service and print counts.

const actor: OperatorActor = { type: 'operator', id: 'ops', label: 'Operator Test' };
const ID = '2c6f0f0e-0000-4000-8000-000000000001';

function setup() {
  const privacy = {
    erase: vi.fn(async () => ({
      dryRun: false,
      alreadyErased: false,
      candidatesErased: 1,
      photosDeleted: 2,
      interviewsScrubbed: 3,
      auditRowsScrubbed: 4,
    })),
    exportCandidate: vi.fn(async () => ({ candidate: { id: ID }, interviews: [] })),
  } as unknown as PrivacyService;
  const retention = {
    run: vi.fn(async () => ({ outcome: 'ok', counts: { interviews: 5 }, failedSteps: [] })),
  } as unknown as RetentionService;
  const registry = new CommandRegistry();
  registerPrivacyCommands(registry, { privacy, retention });
  const lines: string[] = [];
  const run = (group: string, name: string, args: Record<string, string>) =>
    registry.find(group, name)!.run({ args, actor, out: (l) => lines.push(l) });
  return { privacy, retention, run, lines };
}

describe('candidate erase', () => {
  it('passes the operator, id and reason, and prints counts only', async () => {
    const { privacy, run, lines } = setup();
    await run('candidate', 'erase', { id: ID, reason: 'Request 12' });
    expect(privacy.erase).toHaveBeenCalledWith(actor, {
      candidateId: ID,
      reason: 'Request 12',
      dryRun: false,
    });
    const text = lines.join('\n');
    expect(text).toMatch(/photos deleted: 2/i);
    expect(text).toMatch(/audit rows scrubbed: 4/i);
  });

  it('a dry run is passed through and labelled', async () => {
    const { privacy, run, lines } = setup();
    await run('candidate', 'erase', { id: ID, reason: 'Check', 'dry-run': 'yes' });
    expect(privacy.erase).toHaveBeenCalledWith(actor, {
      candidateId: ID,
      reason: 'Check',
      dryRun: true,
    });
    expect(lines.join('\n')).toMatch(/dry run/i);
  });

  it('refuses a reason that is too short, and an id that is not a UUID', async () => {
    const { privacy, run } = setup();
    await expect(run('candidate', 'erase', { id: ID, reason: 'x' })).rejects.toThrow(/reason/i);
    await expect(run('candidate', 'erase', { id: 'nope', reason: 'Request 12' })).rejects.toThrow(
      /id/i,
    );
    expect(privacy.erase).not.toHaveBeenCalled();
  });
});

describe('candidate export and retention run', () => {
  it('prints the export as JSON', async () => {
    const { run, lines } = setup();
    await run('candidate', 'export', { id: ID });
    expect(JSON.parse(lines.join('\n'))).toMatchObject({ candidate: { id: ID } });
  });

  it('retention run reports the outcome and counts, and supports a dry run', async () => {
    const { retention, run, lines } = setup();
    await run('retention', 'run', { 'dry-run': 'yes' });
    expect(retention.run).toHaveBeenCalledWith(expect.any(Date), { dryRun: true });
    expect(lines.join('\n')).toMatch(/interviews: 5/);
  });
});
