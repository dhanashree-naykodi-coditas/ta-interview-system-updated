// Public surface of SET (docs/modules/SET/design.md section 4).
export {
  SETTING_KEYS,
  checkSettingValue,
  type SettingKey,
  type SettingValues,
} from './internal/definitions.js';
export { SettingsService } from './internal/settings.js';
export { registerSettingsCommands } from './internal/commands.js';
