import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PaintEditor } from './PaintEditor';
import type { PaintSessionSnapshot } from '../../types/paint';

const snapshot: PaintSessionSnapshot = {
  sessionId: 'session-1', channelId: 5, hostUserId: 1, status: 'active', expiresAt: '',
  source: { mimeType: 'image/png', width: 100, height: 100, sizeBytes: 1 },
  participants: [], strokes: [], generation: 0, revision: 0,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('saving after paint edits', () => {
  it.each(['Undo', 'Clear'] as const)('waits for %s before fetching the snapshot', async action => {
    let finishEdit!: () => void;
    const edit = new Promise<void>(resolve => { finishEdit = resolve; });
    const paintApi = {
      getSource: vi.fn().mockResolvedValue(new Blob(['image'])),
      getSnapshot: vi.fn().mockResolvedValue(snapshot),
      commitStroke: vi.fn(), sendPreview: vi.fn(), end: vi.fn(),
      undo: vi.fn().mockReturnValue(edit), clear: vi.fn().mockReturnValue(edit),
    };
    const onSave = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:source'), revokeObjectURL: vi.fn() });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => 100 });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      clearRect: vi.fn(), drawImage, beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['png'])));
    render(<PaintEditor sessionId="session-1" paintApi={paintApi} snapshot={snapshot} currentUserId={1} onSave={onSave} />);
    await waitFor(() => expect(drawImage).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: action }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to chat' }));
    await act(async () => {});
    expect(paintApi.getSnapshot).not.toHaveBeenCalled();
    await act(async () => { finishEdit(); });
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(paintApi.getSnapshot).toHaveBeenCalledOnce();
  });
});
