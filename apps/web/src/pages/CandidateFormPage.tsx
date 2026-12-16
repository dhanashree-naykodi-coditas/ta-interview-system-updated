import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import type { CandidateView } from '@ta/contracts';
import { CandidateForm, type CandidateValues } from '../components/CandidateForm.js';
import { useIntentKey } from '../hooks.js';
import { useApi } from '../session/context.js';

const BLANK: CandidateValues = { fullName: '', email: '', phone: '' };

/** Creating a candidate (FR-CAND-01). The duplicate panel and field errors live in the form. */
export function CandidateFormPage() {
  const api = useApi();
  const navigate = useNavigate();
  const client = useQueryClient();
  const keyFor = useIntentKey();

  async function run(values: CandidateValues, confirm: boolean) {
    const body = {
      fullName: values.fullName,
      email: values.email.trim() || undefined,
      phone: values.phone.trim() || undefined,
    };
    const created = await api.post<CandidateView>(
      '/api/v1/candidates',
      confirm ? { ...body, confirm: ['possible_duplicate_candidate'] } : body,
      { idempotencyKey: keyFor(body) },
    );
    client.setQueryData(['candidate', created.id], created);
    void navigate(`/candidates/${created.id}`);
  }

  return (
    <div className="narrow">
      <h1>New candidate</h1>
      <CandidateForm initial={BLANK} submitLabel="Save candidate" run={run} />
    </div>
  );
}
