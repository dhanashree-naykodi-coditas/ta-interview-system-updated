import { afterEach } from 'vitest';

// Component tests run in jsdom (`// @vitest-environment jsdom` at the top of the file). Unmount
// whatever a test rendered so the next test starts from an empty document. The import is dynamic so
// the server tests, which run in plain Node, never load React.
afterEach(async () => {
  if (typeof document === 'undefined') return;
  const { cleanup } = await import('@testing-library/react');
  cleanup();
});
