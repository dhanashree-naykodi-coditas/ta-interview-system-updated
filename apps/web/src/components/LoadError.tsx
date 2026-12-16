import { ApiError } from '../api/client.js';

/** A failed load: what went wrong in plain words, a Retry button, and the request id for support (ui-design.md section 7). */
export function LoadError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
  const requestId = error instanceof ApiError ? error.requestId : null;
  return (
    <div className="form-alert" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      ) : null}
      {requestId ? <p className="small">Request id: {requestId}</p> : null}
    </div>
  );
}
