import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PaintEditor } from './PaintEditor';
import type { PaintSessionSnapshot } from '../../types/paint';

const snapshot: PaintSessionSnapshot = {
  sessionId: 'session-1', channelId: 5, hostUserId: 1, status: 'active', expiresAt: '',
  source: { mimeType: 'image/png', width: 100, height: 100, sizeBytes: 1 },
  participants: [], strokes: [], generation: 0, revision: 0,
};

async function renderEditor() {
  const api = {
    getSource: vi.fn().mockResolvedValue(new Blob(['image'], { type: 'image/png' })),
    getSnapshot: vi.fn().mockResolvedValue(snapshot),
    commitStroke: vi.fn(),
    sendPreview: vi.fn(),
    undo: vi.fn(),
    clear: vi.fn(),
    end: vi.fn(),
  };
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:source'), revokeObjectURL: vi.fn() });
  Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(), drawImage, beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['png'], { type: 'image/png' })));
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<PaintEditor sessionId="session-1" paintApi={api} snapshot={snapshot} currentUserId={1} onSave={onSave} />);
  await waitFor(() => expect(drawImage).toHaveBeenCalled());
  const canvas = screen.getByTestId('paint-annotation-canvas');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 100 } as DOMRect);
  return { api, canvas, onSave };
}

describe('PaintEditor save guards', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('does not start a stroke while the save snapshot is pending', async () => {
    const { api, canvas, onSave } = await renderEditor();
    let finishSnapshot!: (value: PaintSessionSnapshot) => void;
    api.getSnapshot.mockImplementation(() => new Promise(resolve => { finishSnapshot = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to chat' }));
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());

    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(api.commitStroke).not.toHaveBeenCalled();

    await act(async () => { finishSnapshot(snapshot); });
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  });

  it('requires the current stroke to finish before saving', async () => {
    const { api, canvas, onSave } = await renderEditor();
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Save to chat' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Finish your current stroke before saving.');
    expect(api.getSnapshot).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.pointerUp(canvas, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(api.commitStroke).toHaveBeenCalledOnce();
  });
});
