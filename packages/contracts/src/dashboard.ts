import { z } from 'zod';

export const DASHBOARD_STATUS_FILTERS = [
  'active',
  'expected',
  'in',
  'out',
  'cancelled',
  'rescheduled',
  'all',
] as const;
export type DashboardStatusFilter = (typeof DASHBOARD_STATUS_FILTERS)[number];

/** `GET /dashboard/day` query (docs/modules/DASH/design.md section 2). */
export const dashboardDayQuerySchema = z.strictObject({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  interviewerId: z.uuid().optional(),
  status: z.enum(DASHBOARD_STATUS_FILTERS).optional(),
});
export type DashboardDayQuery = z.infer<typeof dashboardDayQuerySchema>;

export type DashboardStatus = 'Expected' | 'IN' | 'OUT' | 'Cancelled' | 'Rescheduled';

export interface DashboardRow {
  readonly interviewId: string;
  readonly candidate: {
    readonly id: string;
    readonly name: string;
    readonly email: string | null;
    readonly phone: string | null;
  };
  readonly interviewer: { readonly id: string; readonly name: string };
  readonly start: string;
  readonly scheduledEnd: string;
  readonly effectiveEnd: string;
  readonly durationMinutes: number;
  readonly status: DashboardStatus;
  readonly visit: {
    readonly id: string;
    readonly checkedInAt: string;
    readonly checkedOutAt: string | null;
  } | null;
  readonly extensionsUsed: number;
  readonly extensionsRemaining: number;
  readonly flags: {
    readonly overrun: boolean;
    readonly minutesOver: number;
    readonly late: boolean;
    readonly noCheckIn: boolean;
  };
  readonly alert: { readonly state: string; readonly acknowledged: boolean } | null;
  readonly actions: {
    readonly checkIn: boolean;
    readonly extend: boolean;
    readonly checkOut: boolean;
    readonly cancel: boolean;
  };
}

export interface DashboardAlertBanner {
  readonly alertId: string;
  readonly interviewId: string;
  readonly candidateName: string;
  readonly interviewer: string;
  readonly minutesOver: number;
  readonly state: string;
  readonly recipientMode: string;
}

export interface DashboardDay {
  readonly date: string;
  readonly serverNow: string;
  readonly zone: string;
  readonly summary: {
    readonly expected: number;
    readonly in: number;
    readonly out: number;
    readonly overrun: number;
    readonly cancelled: number;
    readonly rescheduled: number;
  };
  readonly rows: DashboardRow[];
  readonly truncated: boolean;
  readonly banners: {
    readonly openAlerts: DashboardAlertBanner[];
    readonly myPushActive: boolean;
  };
}
