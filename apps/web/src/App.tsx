import { EXTENSION_MINUTES, MAX_EXTENSIONS } from '@ta/contracts';

// Placeholder shell for milestone M0. The real screens arrive with their modules (docs/ui-design.md).
export function App() {
  return (
    <main>
      <h1>TA Interviews</h1>
      <p>
        Extensions are {EXTENSION_MINUTES} minutes each, at most {MAX_EXTENSIONS} per interview.
      </p>
    </main>
  );
}
