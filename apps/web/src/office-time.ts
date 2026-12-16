import { useQuery } from '@tanstack/react-query';
import type { PublicSettings } from '@ta/contracts';
import { useApi } from './session/context.js';

const FALLBACK_ZONE = 'Asia/Kolkata';

/** The office time zone from the public settings (DEC-20); every time on screen is shown in it. */
export function useOfficeTimeZone(): string {
  const api = useApi();
  const settings = useQuery({
    queryKey: ['settings', 'public'],
    queryFn: () => api.get<PublicSettings>('/api/v1/settings/public'),
    staleTime: 5 * 60_000,
  });
  return settings.data?.officeTimeZone ?? FALLBACK_ZONE;
}

export function formatDateTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** The date and time parts of an instant as the `date` and `time` inputs want them, in the office zone. */
export function toInputParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

/**
 * A date and a time typed in the office zone, as an instant. The offset of the zone on that day is
 * found by formatting a guess back into the zone, so a daylight-saving zone also comes out right.
 */
export function fromInputParts(date: string, time: string, timeZone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  let guess = asUtc;
  for (let i = 0; i < 2; i += 1) {
    const shown = toInputParts(new Date(guess).toISOString(), timeZone);
    const shownUtc = Date.parse(`${shown.date}T${shown.time}:00Z`);
    guess += asUtc - shownUtc;
  }
  return new Date(guess).toISOString();
}

/** "1 minute", "20 minutes": a count with its unit in the right number. */
export function minutesText(count: number): string {
  return `${count} ${count === 1 ? 'minute' : 'minutes'}`;
}
