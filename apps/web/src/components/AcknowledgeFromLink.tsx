import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useApi } from '../session/context.js';

const ALERT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A notification opens the app with `?ack=<alertId>`. The page, which holds the session, tells the
 * server a person has seen it; the service worker never calls the API itself (NOT design section 8).
 */
export function AcknowledgeFromLink() {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const done = useRef<string | null>(null);
  const id = params.get('ack');
  useEffect(() => {
    if (!id || done.current === id) return;
    done.current = id;
    if (ALERT_ID.test(id)) {
      void api.post(`/api/v1/alerts/${id}/acknowledge`).catch(() => undefined);
    }
    const next = new URLSearchParams(params);
    next.delete('ack');
    setParams(next, { replace: true });
  }, [api, id, params, setParams]);
  return null;
}
