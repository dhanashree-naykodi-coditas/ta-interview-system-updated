import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * WCAG 2.1 AA scan of the current screen (DEC-36, TC-PLAT-14). Every screen's end-to-end test calls
 * this once per distinct state. Automated checks find about a third of accessibility problems, so the
 * keyboard-only and screen-reader passes in docs/testing-strategy.md remain manual and required.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.length} element(s)`,
  );
  expect(summary, 'accessibility violations').toEqual([]);
}
