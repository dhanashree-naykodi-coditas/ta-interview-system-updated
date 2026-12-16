import { describe, expect, it } from 'vitest';
import { EXTENSION_MINUTES, MAX_EXTENSIONS, EXTENSION_SEQUENCE } from './index.js';

describe('business constants (FR-SET-02, BR-E-01, BR-E-02)', () => {
  it('extends by exactly 15 minutes', () => {
    expect(EXTENSION_MINUTES).toBe(15);
  });

  it('allows at most two extensions, numbered 1 and 2', () => {
    expect(MAX_EXTENSIONS).toBe(2);
    expect(EXTENSION_SEQUENCE).toEqual([1, 2]);
  });
});
