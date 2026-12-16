import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { problemSchema } from '@ta/contracts';
import { AppError, describeError, parseWith, toProblem } from './errors.js';

describe('toProblem (docs/api-specification.md section 2)', () => {
  it('maps an AppError to its documented status and code', () => {
    const problem = toProblem(
      new AppError('extension_limit_reached', 'Already extended twice.'),
      'req-1',
    );
    expect(problem).toMatchObject({
      status: 409,
      code: 'extension_limit_reached',
      title: 'Extension limit reached',
      detail: 'Already extended twice.',
      requestId: 'req-1',
    });
    expect(problemSchema.safeParse(problem).success).toBe(true);
  });

  it('hides the cause of an unexpected error behind a generic 500', () => {
    const problem = toProblem(
      new Error('connection to db at 10.0.0.5 refused, password=hunter2'),
      'req-2',
    );
    expect(problem.status).toBe(500);
    expect(problem.code).toBe('internal_error');
    expect(JSON.stringify(problem)).not.toMatch(/hunter2|10\.0\.0\.5|refused/);
    expect(problem.requestId).toBe('req-2');
  });

  it('turns a zod failure into 422 with a field error per issue', () => {
    const schema = z.object({ durationMinutes: z.number().int().min(5).max(480) }).strict();
    let caught: unknown;
    try {
      parseWith(schema, { durationMinutes: 2 });
    } catch (error) {
      caught = error;
    }
    const problem = toProblem(caught, 'req-3');
    expect(problem.status).toBe(422);
    expect(problem.code).toBe('validation_failed');
    expect(problem.fieldErrors?.[0]?.field).toBe('durationMinutes');
  });

  it('rejects unknown fields instead of ignoring them', () => {
    const schema = z.object({ reason: z.string() }).strict();
    expect(() => parseWith(schema, { reason: 'x', typo: 1 })).toThrowError(AppError);
    try {
      parseWith(schema, { reason: 'x', typo: 1 });
    } catch (error) {
      expect(toProblem(error, 'r').fieldErrors?.[0]).toMatchObject({ code: 'unknown_field' });
    }
  });

  it('does not echo submitted values in field error messages', () => {
    const schema = z.object({ email: z.email() }).strict();
    try {
      parseWith(schema, { email: 'not-an-email-secret@@' });
    } catch (error) {
      expect(JSON.stringify(toProblem(error, 'r'))).not.toContain('secret@@');
    }
  });
});

describe('describeError (what the log may say about an unexpected failure)', () => {
  it('keeps name, message and stack frames of an ordinary error', () => {
    const described = describeError(new TypeError('x is not a function'));
    expect(described).toMatchObject({ name: 'TypeError', message: 'x is not a function' });
    expect(described.frames.length).toBeGreaterThan(0);
    expect(described.frames.every((frame) => frame.trim().startsWith('at '))).toBe(true);
  });

  it('drops the message and detail of a database error, which can quote row values', () => {
    const dbError = Object.assign(new Error('duplicate key value violates unique constraint'), {
      severity: 'ERROR',
      code: '23505',
      detail: 'Key (email)=(someone@example.test) already exists.',
    });
    const described = describeError(dbError);
    expect(described).toMatchObject({ name: 'Error', code: '23505' });
    expect(JSON.stringify(described)).not.toMatch(/someone@example\.test|duplicate key/);
  });

  it('describes a thrown non-error value without printing it', () => {
    expect(describeError('secret string')).toMatchObject({ name: 'NonError' });
    expect(JSON.stringify(describeError('secret string'))).not.toContain('secret string');
  });
});
