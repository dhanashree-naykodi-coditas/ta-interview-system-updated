import { useQuery } from '@tanstack/react-query';
import type { InterviewerView } from '@ta/contracts';
import { useApi } from './session/context.js';

/** Interviewers for a dropdown or a name lookup. Inactive ones stay in `all` so old interviews still show a name. */
export function useInterviewers() {
  const api = useApi();
  return useQuery({
    queryKey: ['interviewers'],
    queryFn: async () =>
      (await api.get<{ items: InterviewerView[] }>('/api/v1/interviewers')).items,
  });
}

export interface UserOption {
  readonly id: string;
  readonly displayName: string;
}

/** Active users for the "assigned TA" field (FR-INT-01). */
export function useUsers() {
  const api = useApi();
  return useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<UserOption[]>('/api/v1/users'),
    staleTime: 60_000,
  });
}
