import type { FastifyRequest } from 'fastify';
import { SESSION_COOKIE_NAME } from '@ta/contracts';
import type { AuthService, AuthSession } from '../modules/auth/index.js';
import type { Actor } from '../platform/request-context.js';

/**
 * Connects the request pipeline to AUTH: finds the session cookie, asks AUTH who it belongs to, and
 * keeps the full session for the handlers that need its expiry times. Background polling is a GET
 * that says so with `X-Background-Poll: 1`; anything else counts as the user being active (DEC-34).
 */

const sessions = new WeakMap<FastifyRequest, AuthSession>();

/** The session behind an authenticated request, or undefined on a public route. */
export function sessionOf(request: FastifyRequest): AuthSession | undefined {
  return sessions.get(request);
}

/** Reads one cookie from the `Cookie` header without a parser dependency. */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

export function sessionTokenOf(request: FastifyRequest): string | null {
  return readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
}

export function createAuthenticate(
  auth: AuthService,
): (request: FastifyRequest) => Promise<Actor | null> {
  return async (request) => {
    const token = sessionTokenOf(request);
    if (!token) return null;
    const session = await auth.authenticate({
      token,
      backgroundPoll: request.method === 'GET' && request.headers['x-background-poll'] === '1',
    });
    if (!session) return null;
    sessions.set(request, session);
    return {
      userId: session.user.id,
      username: session.user.username,
      csrfToken: session.csrfToken,
      mustChangePassword: session.mustChangePassword,
    };
  };
}
