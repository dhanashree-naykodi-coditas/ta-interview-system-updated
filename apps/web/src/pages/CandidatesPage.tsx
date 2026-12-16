import { Link } from 'react-router';
import { CandidatePicker } from '../components/CandidatePicker.js';

/** Candidate search (FR-CAND-02): the way into a candidate's page, and into creating one. */
export function CandidatesPage() {
  return (
    <div>
      <div className="page-head">
        <h1>Candidates</h1>
        <Link className="button primary" to="/candidates/new">
          New candidate
        </Link>
      </div>
      <CandidatePicker label="Search by name, email or phone" />
    </div>
  );
}
