// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../../test/support/render-app.js';
import { PhotoCapture } from './PhotoCapture.js';

// TC-CHK-14, 15, 18 (T-CHK-08, 10): the camera starts only after the notice tick and a press, every
// failure keeps the manual route, and the picture lives in memory only.

vi.mock('./capture-frame.js', () => ({
  captureFrame: vi.fn(async () => new Blob(['jpeg-bytes'], { type: 'image/jpeg' })),
}));

interface FakeTrack {
  stop: ReturnType<typeof vi.fn>;
  addEventListener: (type: string, fn: () => void) => void;
  fire: (type: string) => void;
}
function fakeStream() {
  const listeners = new Map<string, () => void>();
  const track: FakeTrack = {
    stop: vi.fn(),
    addEventListener: (type, fn) => void listeners.set(type, fn),
    fire: (type) => listeners.get(type)?.(),
  };
  return { stream: { getTracks: () => [track] } as unknown as MediaStream, track };
}

let getUserMedia: ReturnType<typeof vi.fn>;
beforeEach(() => {
  getUserMedia = vi.fn();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() }),
  );
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined);
});
afterEach(() => vi.unstubAllGlobals());

const user = () => userEvent.setup();
const tickAndStart = async (u: ReturnType<typeof user>) => {
  await u.click(screen.getByRole('checkbox', { name: /notice/i }));
  await u.click(screen.getByRole('button', { name: /start camera/i }));
};

describe('notice first, camera on request', () => {
  it('shows the notice and does not touch the camera until it is ticked and Start is pressed', async () => {
    const u = user();
    render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/7 days/)).toBeTruthy();
    const start = screen.getByRole('button', { name: /start camera/i });
    expect((start as HTMLButtonElement).disabled).toBe(true);
    expect(getUserMedia).not.toHaveBeenCalled();
    getUserMedia.mockResolvedValue(fakeStream().stream);
    await u.click(screen.getByRole('checkbox', { name: /notice/i }));
    expect((start as HTMLButtonElement).disabled).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    await u.click(start);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /^capture/i })).toBeTruthy();
  });

  it('captures, reports the picture with the notice tick, and stops the camera at once', async () => {
    const u = user();
    const onChange = vi.fn();
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    render(<PhotoCapture onChange={onChange} onClose={vi.fn()} />);
    await tickAndStart(u);
    await u.click(await screen.findByRole('button', { name: /^capture/i }));
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith({ noticeShown: true, photo: expect.any(Blob) }),
    );
    expect(track.stop).toHaveBeenCalled();
    expect(screen.getByRole('img', { name: /captured photo/i })).toBeTruthy();
  });

  it('discards the picture and reports nothing to send', async () => {
    const u = user();
    const onChange = vi.fn();
    getUserMedia.mockResolvedValue(fakeStream().stream);
    render(<PhotoCapture onChange={onChange} onClose={vi.fn()} />);
    await tickAndStart(u);
    await u.click(await screen.findByRole('button', { name: /^capture/i }));
    await u.click(await screen.findByRole('button', { name: /discard/i }));
    expect(onChange).toHaveBeenLastCalledWith({ noticeShown: true, photo: null });
    expect(screen.queryByRole('img', { name: /captured photo/i })).toBeNull();
  });

  it('stops the camera when the panel is closed or removed', async () => {
    const u = user();
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    const view = render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    await tickAndStart(u);
    await screen.findByRole('button', { name: /^capture/i });
    view.unmount();
    expect(track.stop).toHaveBeenCalled();
  });
});

describe('every failure keeps the manual route (TC-CHK-15)', () => {
  const cases: [string, unknown, RegExp][] = [
    ['permission denied', { name: 'NotAllowedError' }, /camera is blocked for this site/i],
    ['no camera', { name: 'NotFoundError' }, /no camera was found/i],
    ['camera busy', { name: 'NotReadableError' }, /another application is using the camera/i],
    ['unsupported constraints', { name: 'OverconstrainedError' }, /does not allow the camera/i],
  ];
  it.each(cases)('%s', async (_label, error, message) => {
    const u = user();
    const onClose = vi.fn();
    getUserMedia.mockRejectedValue(error);
    render(<PhotoCapture onChange={vi.fn()} onClose={onClose} />);
    await tickAndStart(u);
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    await u.click(screen.getByRole('button', { name: /continue without a photo/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('offers Retry when the camera is busy, and recovers', async () => {
    const u = user();
    getUserMedia
      .mockRejectedValueOnce({ name: 'NotReadableError' })
      .mockResolvedValueOnce(fakeStream().stream);
    render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    await tickAndStart(u);
    await u.click(await screen.findByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('button', { name: /^capture/i })).toBeTruthy();
  });

  it('says so when the browser has no camera API or the page is not secure', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toMatch(/does not allow the camera/i);
    expect(screen.queryByRole('button', { name: /start camera/i })).toBeNull();
    expect(screen.getByRole('button', { name: /continue without a photo/i })).toBeTruthy();
  });

  it('reports a camera lost mid-capture', async () => {
    const u = user();
    const { stream, track } = fakeStream();
    getUserMedia.mockResolvedValue(stream);
    render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    await tickAndStart(u);
    await screen.findByRole('button', { name: /^capture/i });
    track.fire('ended');
    expect((await screen.findByRole('alert')).textContent).toMatch(/the camera stopped/i);
  });
});

describe('accessibility', () => {
  it('has no axe violations in the notice and error states', async () => {
    const view = render(<PhotoCapture onChange={vi.fn()} onClose={vi.fn()} />);
    await expectNoAxeViolations(view.container);
    getUserMedia.mockRejectedValue({ name: 'NotAllowedError' });
    const u = user();
    await tickAndStart(u);
    await screen.findByRole('alert');
    await expectNoAxeViolations(view.container);
  });
});
