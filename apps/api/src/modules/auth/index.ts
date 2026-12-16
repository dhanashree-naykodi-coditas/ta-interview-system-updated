// Public surface of AUTH (docs/modules/AUTH/design.md section 3).
export {
  AuthService,
  UserLifecycleHandlerPort,
  type AuthServiceDeps,
  type AuthSession,
  type SessionUser,
  type SignInResult,
  type UserLifecycleHandler,
} from './internal/auth-service.js';
export {
  PASSWORD_PROBLEM_MESSAGES,
  checkPassword,
  type PasswordProblem,
} from './internal/password.js';
export { registerAuthCommands } from './internal/commands.js';
