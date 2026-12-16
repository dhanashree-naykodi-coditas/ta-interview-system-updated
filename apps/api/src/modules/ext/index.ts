// Public surface of EXT (docs/modules/EXT/design.md). EXT calls AUD, INT and VIS; VIS reads the
// counts through the `ExtensionCountProvider` port that `countProvider()` implements.
export {
  ExtensionService,
  type ExtensionServiceDeps,
  type ExtensionUsage,
} from './internal/extension-service.js';
