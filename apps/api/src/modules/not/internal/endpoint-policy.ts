/**
 * Which push endpoints may be stored and called (docs/security-design.md section 5): https only and
 * a host on the allow-list, so a subscription can never make the server call an internal address.
 * Plain http to loopback exists for local tests only and is off unless asked for.
 */
export interface EndpointPolicy {
  /** Host names; an entry starting with `*.` matches any sub-domain. */
  readonly hosts: readonly string[];
  readonly allowInsecureLoopback: boolean;
}

export const DEFAULT_PUSH_HOSTS: readonly string[] = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  '*.push.services.mozilla.com',
  '*.notify.windows.com',
  'web.push.apple.com',
  '*.push.apple.com',
];

export function endpointAllowed(endpoint: string, policy: EndpointPolicy): boolean {
  if (endpoint.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'http:') {
    return policy.allowInsecureLoopback && (host === '127.0.0.1' || host === 'localhost');
  }
  if (url.protocol !== 'https:') return false;
  return policy.hosts.some((entry) => {
    const allowed = entry.toLowerCase();
    return allowed.startsWith('*.') ? host.endsWith(allowed.slice(1)) : host === allowed;
  });
}
