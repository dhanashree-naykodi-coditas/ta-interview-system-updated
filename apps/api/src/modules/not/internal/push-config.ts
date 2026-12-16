import { ConfigError } from '../../../platform/config.js';
import { DEFAULT_PUSH_HOSTS, type EndpointPolicy } from './endpoint-policy.js';
import { WebPushSender } from './push-sender.js';

export interface PushConfig {
  /** Null until VAPID keys are set: the app still runs, alerts are recorded but cannot be pushed. */
  readonly sender: WebPushSender | null;
  readonly publicKey: string | null;
  readonly policy: EndpointPolicy;
}

/**
 * `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a mailto: or https: address the push
 * services can contact), optional `PUSH_HOST_ALLOWLIST` (comma separated). Errors name the variable,
 * never its value.
 */
export function loadPushConfig(env: Record<string, string | undefined>): PushConfig {
  const hosts = env.PUSH_HOST_ALLOWLIST?.split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  const policy: EndpointPolicy = {
    hosts: hosts && hosts.length > 0 ? hosts : DEFAULT_PUSH_HOSTS,
    allowInsecureLoopback: env.PUSH_ALLOW_LOOPBACK === 'true' && env.NODE_ENV !== 'production',
  };
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey && !privateKey && !subject) return { sender: null, publicKey: null, policy };
  const bad: string[] = [];
  if (!publicKey || !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)) bad.push('VAPID_PUBLIC_KEY');
  if (!privateKey || !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)) bad.push('VAPID_PRIVATE_KEY');
  if (!subject || !/^(mailto:|https:\/\/)\S+$/.test(subject)) bad.push('VAPID_SUBJECT');
  if (bad.length > 0) throw new ConfigError(bad);
  return {
    sender: new WebPushSender({
      publicKey: publicKey as string,
      privateKey: privateKey as string,
      subject: subject as string,
    }),
    publicKey: publicKey as string,
    policy,
  };
}
