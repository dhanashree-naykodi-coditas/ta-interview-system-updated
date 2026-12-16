import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { InterviewerDeactivationResult, InterviewerView } from '@ta/contracts';
import { ApiError } from '../api/client.js';
import { Field } from '../components/Field.js';
import { LoadError } from '../components/LoadError.js';
import { useIntentKey } from '../hooks.js';
import { errorFor, failureText } from '../interview-errors.js';
import { formatDateTime, useOfficeTimeZone } from '../office-time.js';
import { useInterviewers } from '../queries.js';
import { useApi } from '../session/context.js';

/** The managed list of interviewers (FR-INT-09): add, rename, deactivate. They do not sign in. */
export function InterviewersPage() {
  const api = useApi();
  const client = useQueryClient();
  const zone = useOfficeTimeZone();
  const keyFor = useIntentKey();
  const list = useInterviewers();
  const [editing, setEditing] = useState<InterviewerView | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [nameError, setNameError] = useState<string | undefined>();
  const [emailError, setEmailError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<InterviewerDeactivationResult | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => client.invalidateQueries({ queryKey: ['interviewers'] });
  const startEdit = (item: InterviewerView | null) => {
    setEditing(item);
    setName(item?.name ?? '');
    setEmail(item?.email ?? '');
    setNameError(undefined);
    setEmailError(undefined);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setNameError(undefined);
    setEmailError(undefined);
    setFailure(null);
    if (!name.trim()) {
      setNameError('Enter a name.');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api.patch(`/api/v1/interviewers/${editing.id}`, {
          name: name.trim(),
          email: email.trim() || null,
          version: editing.version,
        });
      } else {
        const body = { name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}) };
        await api.post('/api/v1/interviewers', body, { idempotencyKey: keyFor(body) });
        keyFor.settle();
      }
      startEdit(null);
      await reload();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'name_in_use') setNameError(error.message);
      else if (error instanceof ApiError && error.code === 'validation_failed') {
        setNameError(errorFor(error.fieldErrors, 'name'));
        setEmailError(errorFor(error.fieldErrors, 'email'));
      } else if (error instanceof ApiError && error.code === 'version_conflict') {
        setFailure(
          'This interviewer was changed by someone else. The list has been reloaded; try again.',
        );
        await reload();
      } else setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  }

  async function setActive(item: InterviewerView, active: boolean) {
    setFailure(null);
    setNotice(null);
    try {
      const result = await api.patch<InterviewerDeactivationResult>(
        `/api/v1/interviewers/${item.id}`,
        {
          active,
          version: item.version,
        },
      );
      if (!active) setNotice(result);
      await reload();
    } catch (error) {
      setFailure(failureText(error));
    }
  }

  return (
    <div>
      <h1>Interviewers</h1>
      {notice ? (
        <div role="status" className="form-alert">
          <p>{notice.name} is no longer active and cannot be chosen for new interviews.</p>
          {notice.futureInterviews && notice.futureInterviews.length > 0 ? (
            <>
              <p>
                These future interviews still name them. Open each one to reschedule or reassign it:
              </p>
              <ul>
                {notice.futureInterviews.map((interview) => (
                  <li key={interview.id}>
                    <Link to={`/interviews/${interview.id}`}>
                      {formatDateTime(interview.start, zone)}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
      {failure ? (
        <div className="form-alert" role="alert">
          {failure}
        </div>
      ) : null}

      <form onSubmit={(event) => void submit(event)} noValidate className="narrow">
        <h2>{editing ? `Edit ${editing.name}` : 'Add an interviewer'}</h2>
        <Field
          label="Name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
        />
        <Field
          label="Email (optional)"
          type="email"
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
        />
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {editing ? 'Save interviewer' : 'Add interviewer'}
          </button>
          {editing ? (
            <button type="button" onClick={() => startEdit(null)}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>

      {list.isError ? <LoadError error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isSuccess ? (
        <div className="table-wrap">
          <table>
            <caption>Interviewers</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.email ?? ''}</td>
                  <td>{item.active ? 'Active' : 'Not active'}</td>
                  <td>
                    <button
                      type="button"
                      className="link"
                      onClick={() => startEdit(item)}
                      aria-label={`Edit ${item.name}`}
                    >
                      Edit
                    </button>{' '}
                    {item.active ? (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void setActive(item, false)}
                        aria-label={`Deactivate ${item.name}`}
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void setActive(item, true)}
                        aria-label={`Reactivate ${item.name}`}
                      >
                        Reactivate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
