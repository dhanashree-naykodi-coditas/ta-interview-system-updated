import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { captureFrame } from './capture-frame.js';

export interface PhotoChange {
  /** True once the TA ticked that the notice was shown; sent with the check-in (BR-P-01). */
  readonly noticeShown: boolean;
  readonly photo: Blob | null;
}

type Phase = 'notice' | 'starting' | 'live' | 'captured' | 'error';
type Problem = 'blocked' | 'none' | 'busy' | 'unsupported' | 'stopped' | 'failed';

const MESSAGES: Record<Problem, string> = {
  blocked: 'The camera is blocked for this site. You can check in without a photo.',
  none: 'No camera was found on this device.',
  busy: 'Another application is using the camera.',
  unsupported: 'This browser or connection does not allow the camera.',
  stopped: 'The camera stopped.',
  failed: 'The photo could not be taken.',
};

function problemFor(error: unknown): Problem {
  switch ((error as { name?: string } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'blocked';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'none';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy';
    default:
      return 'unsupported';
  }
}

const canUseCamera = () =>
  typeof navigator !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  window.isSecureContext !== false;

export interface PhotoCaptureProps {
  readonly onChange: (change: PhotoChange) => void;
  /** Leave the photo step: check-in carries on without one. */
  readonly onClose: () => void;
}

/**
 * The optional photo step (docs/modules/CHK/design.md section 6, docs/ui-design.md section 8).
 * The notice comes first and must be ticked; the camera starts only after the TA presses Start; the
 * picture exists only in memory and is thrown away on discard or when the screen is left. No part of
 * this component analyses the picture, and every failure leaves the manual route open.
 */
export function PhotoCapture({ onChange, onClose }: PhotoCaptureProps) {
  const noticeId = useId();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<Phase>(canUseCamera() ? 'notice' : 'error');
  const [problem, setProblem] = useState<Problem | null>(canUseCamera() ? null : 'unsupported');
  const [ticked, setTicked] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
  }, []);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') stopCamera();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(
    () => () => {
      if (preview && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(preview);
    },
    [preview],
  );

  async function start() {
    if (!canUseCamera()) {
      setProblem('unsupported');
      setPhase('error');
      return;
    }
    setPhase('starting');
    setProblem(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 1280 },
      });
      stream.current = media;
      for (const track of media.getTracks()) {
        track.addEventListener('ended', () => {
          stopCamera();
          setProblem('stopped');
          setPhase('error');
        });
      }
      setPhase('live');
    } catch (e) {
      setProblem(problemFor(e));
      setPhase('error');
    }
  }

  // Attach the stream once the video element exists.
  useEffect(() => {
    if (phase === 'live' && video.current && stream.current) {
      video.current.srcObject = stream.current;
      void video.current.play?.();
    }
  }, [phase]);

  async function capture() {
    if (!video.current) return;
    try {
      const blob = await captureFrame(video.current);
      stopCamera();
      setPreview(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null);
      setPhase('captured');
      onChange({ noticeShown: ticked, photo: blob });
    } catch {
      stopCamera();
      setProblem('failed');
      setPhase('error');
    }
  }

  function discard() {
    setPreview(null);
    setPhase('notice');
    onChange({ noticeShown: ticked, photo: null });
  }

  return (
    <section className="photo-capture" aria-labelledby={`${noticeId}-title`}>
      <h2 id={`${noticeId}-title`}>Photo (optional)</h2>

      {phase === 'notice' || phase === 'starting' ? (
        <div>
          <p>
            Tell the candidate that a photo is taken only to help you find their name, that it is
            kept for 7 days and then deleted, and that they can say no. A photo is never required.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={ticked}
              onChange={(event) => setTicked(event.target.checked)}
            />{' '}
            I have shown the candidate this notice
          </label>
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={!ticked || phase === 'starting'}
              onClick={() => void start()}
            >
              Start camera
            </button>
            <button type="button" onClick={onClose}>
              Continue without a photo
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'live' ? (
        <div>
          <video ref={video} muted playsInline aria-label="Live camera preview" />
          <div className="actions">
            <button type="button" className="primary" onClick={() => void capture()}>
              Capture
            </button>
            <button type="button" onClick={onClose}>
              Continue without a photo
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'captured' ? (
        <div>
          {preview ? <img src={preview} alt="Captured photo" className="photo-preview" /> : null}
          <p role="status">Photo ready. Choose who this is below, then confirm the check-in.</p>
          <div className="actions">
            <button type="button" onClick={discard}>
              Discard and retake
            </button>
            <button type="button" onClick={onClose}>
              Continue without a photo
            </button>
          </div>
        </div>
      ) : null}

      {phase === 'error' && problem ? (
        <div>
          <p role="alert" className="form-alert">
            {MESSAGES[problem]}
          </p>
          <div className="actions">
            {problem !== 'unsupported' && problem !== 'none' ? (
              <button
                type="button"
                onClick={() => {
                  setPhase('notice');
                  void start();
                }}
              >
                Retry
              </button>
            ) : null}
            <button type="button" className="primary" onClick={onClose}>
              Continue without a photo
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
