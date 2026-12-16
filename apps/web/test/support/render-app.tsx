import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import axe from 'axe-core';
import { expect } from 'vitest';
import { AppProviders, AppRoutes } from '../../src/App.js';

/** Renders the whole app at `path` with a fresh query cache, as `main.tsx` does but in memory. */
export function renderApp(
  path = '/',
  options: { pollMs?: number; onUserChanged?: () => void; strict?: boolean } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // main.tsx renders inside StrictMode, which runs every effect twice in development.
  const Mode = options.strict
    ? StrictMode
    : ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return render(
    <Mode>
      <QueryClientProvider client={client}>
        <AppProviders pollMs={options.pollMs} onUserChanged={options.onUserChanged}>
          <MemoryRouter initialEntries={[path]}>
            <AppRoutes />
          </MemoryRouter>
        </AppProviders>
      </QueryClientProvider>
    </Mode>,
  );
}

/**
 * WCAG 2.1 A and AA checks with axe. Colour contrast is excluded because jsdom has no layout or
 * styles to measure; the colour tokens are checked against the ratios in docs/ui-design.md section 3
 * and the browser run (Playwright with axe) covers contrast on the real pages.
 */
export async function expectNoAxeViolations(container: Element) {
  const results = await axe.run(container, {
    runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    rules: { 'color-contrast': { enabled: false } },
  });
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`,
  );
  expect(summary).toEqual([]);
}
