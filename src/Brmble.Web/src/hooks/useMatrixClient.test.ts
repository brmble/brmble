import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, renderHook, screen, act } from '@testing-library/react';
import React from 'react';
import { transformEventToChatMessage, useMatrixClient } from './useMatrixClient';
import type { MatrixCredentials } from './useMatrixClient';
import { ServiceStatusProvider, useServiceStatus } from './useServiceStatus';

// --- mock bridge ---
vi.mock('../bridge', () => ({
  default: {
    send: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  },
}));

const deleteMessageRequest = vi.hoisted(() => vi.fn());

vi.mock('../api/messages', () => ({
  messageApi: {
    delete: deleteMessageRequest,
  },
}));

// --- mock matrix-js-sdk ---
const mockClient = {
  startClient: vi.fn(),
  stopClient: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
  once: vi.fn(),
  getRoom: vi.fn(),
  getRooms: vi.fn().mockReturnValue([]),
  getAccountData: vi.fn(),
  setAccountData: vi.fn().mockResolvedValue(undefined),
  createRoom: vi.fn().mockResolvedValue({ room_id: '!new:example.com' }),
  scrollback: vi.fn().mockResolvedValue(undefined),
  sendMessage: vi.fn().mockResolvedValue({ event_id: '$sent-event' }),
  makeTxnId: vi.fn().mockReturnValue('txn-1'),
  sendEvent: vi.fn().mockResolvedValue({ event_id: '$sent-event' }),
  cancelPendingEvent: vi.fn(),
  sendTyping: vi.fn().mockResolvedValue(undefined),
  redactEvent: vi.fn().mockResolvedValue(undefined),
  mxcUrlToHttp: vi.fn((url: string) => url.replace('mxc://', 'https://matrix.example.com/_matrix/media/v3/download/')),
};

function fakeRoomMessage(id: string | undefined, sender: string, body: string, ts: number, content?: Record<string, unknown>, txnId?: string) {
  return {
    getType: () => 'm.room.message',
    getId: () => id,
    getSender: () => sender,
    getContent: () => ({ body, ...content }),
    getTs: () => ts,
    getTxnId: () => txnId,
    isRedacted: () => false,
  };
}

function withNoTypingMembers<T extends object>(room: T): T & { getMembers: () => unknown[] } {
  return { ...room, getMembers: () => [] };
}

vi.mock('matrix-js-sdk', () => ({
  createClient: vi.fn(() => mockClient),
  RoomEvent: { Timeline: 'Room.timeline' },
  RoomMemberEvent: { Typing: 'RoomMember.typing' },
  RoomStateEvent: { Members: 'RoomState.members' },
  ClientEvent: { Sync: 'sync', AccountData: 'accountData' },
  EventType: { RoomMessage: 'm.room.message', Direct: 'm.direct', RoomRedaction: 'm.room.redaction', Reaction: 'm.reaction' },
  EventStatus: { NOT_SENT: 'not_sent' },
  MsgType: { Text: 'm.text' },
  RelationType: { Annotation: 'm.annotation' },
  Preset: { TrustedPrivateChat: 'trusted_private_chat' },
  KnownMembership: { Join: 'join', Invite: 'invite', Leave: 'leave' },
}));

const creds: MatrixCredentials = {
  homeserverUrl: 'https://matrix.example.com',
  accessToken: 'tok_abc',
  userId: '@1:example.com',
  botUserId: '@brmble:test',
  roomMap: { '42': '!room:example.com' },
};

/** Wrapper that provides required context providers */
function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(ServiceStatusProvider, null, children);
}

function MatrixClientStatusProbe({ credentials }: { credentials: MatrixCredentials }) {
  useMatrixClient(credentials);
  const { statuses } = useServiceStatus();
  return React.createElement('div', { 'data-testid': 'chat-state' }, statuses.chat.state);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useMatrixClient', () => {
  it('uses trusted bridged author metadata as the effective sender ID', () => {
    const event = fakeRoomMessage(
      '$bridged',
      '@brmble:test',
      '[Alice]: hello',
      Date.now(),
      { 'com.brmble.author_matrix_user_id': '@alice:test' },
    );
    const room = { getMember: () => undefined };

    const message = transformEventToChatMessage(event as never, room as never, '42', mockClient as never, '@brmble:test');

    expect(message).toEqual(expect.objectContaining({
      sender: 'Alice',
      senderMatrixUserId: '@alice:test',
    }));
  });

  it('ignores forged bridged author metadata from a non-bot sender', () => {
    const event = fakeRoomMessage(
      '$forged',
      '@mallory:test',
      'forged',
      Date.now(),
      { 'com.brmble.author_matrix_user_id': '@alice:test' },
    );
    const room = { getMember: () => undefined };

    const message = transformEventToChatMessage(event as never, room as never, '42', mockClient as never, '@brmble:test');

    expect(message?.senderMatrixUserId).toBe('@mallory:test');
  });

  it('falls back to the Matrix sender when bridged author metadata is absent', () => {
    const event = fakeRoomMessage('$legacy', '@brmble:test', '[Alice]: hello', Date.now());
    const room = { getMember: () => undefined };

    const message = transformEventToChatMessage(event as never, room as never, '42', mockClient as never);

    expect(message?.senderMatrixUserId).toBe('@brmble:test');
  });

  it('replaces a local echo with its canonical event instead of duplicating it', () => {
    const room = {
      roomId: '!room:example.com',
      getMember: () => undefined,
      getMembers: () => [],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((event: unknown, timelineRoom: unknown) => void)
      | undefined;

    act(() => result.current.setActiveChannel('42'));
    act(() => onTimeline?.(
      fakeRoomMessage(undefined, '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      room,
    ));
    expect(result.current.activeMessages[0]?.id).not.toMatch(/^\$/);

    act(() => onTimeline?.(
      fakeRoomMessage('$sent', '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      room,
    ));

    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$sent', content: 'hello' })]);
  });

  it('keeps the channel active when the inactive DM is cleared', () => {
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => [] }) };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onTimeline = mockClient.on.mock.calls.find(c => c[0] === 'Room.timeline')?.[1];
    act(() => { result.current.setActiveChannel('42'); result.current.setActiveDmContact(null); });
    act(() => onTimeline(fakeRoomMessage('$incoming', '@alice:test', 'hello', 1000), room));
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$incoming' })]);
  });

  it('shows a pending channel send and retains it when the server accepts without a timeline event', async () => {
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => [] }) };
    mockClient.getRoom.mockReturnValue(room);
    let resolve!: (value: {event_id: string}) => void;
    mockClient.sendMessage.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    let sending!: Promise<void>;
    act(() => { sending = result.current.sendMessage('42', 'hello'); });
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ content: 'hello', pending: true })]);
    await act(async () => { resolve({event_id: '$accepted'}); await sending; });
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$accepted', content: 'hello', pending: false })]);
  });

  it('keeps a failed channel send visible after switching away and back', async () => {
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => [] }) };
    mockClient.getRoom.mockReturnValue(room);
    mockClient.sendMessage.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    await act(async () => { await expect(result.current.sendMessage('42', 'failed')).rejects.toThrow('offline'); });
    act(() => { result.current.setActiveDmContact('@bob:test'); result.current.setActiveChannel('42'); });
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ content: 'failed', error: true, pending: false })]);
  });

  it('reloads missed channel events after sync recovery', () => {
    const events: ReturnType<typeof fakeRoomMessage>[] = [];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onSync = mockClient.on.mock.calls.find(c => c[0] === 'sync')?.[1];
    act(() => { result.current.setActiveChannel('42'); onSync('RECONNECTING'); });
    events.push(fakeRoomMessage('$missed', '@alice:test', 'missed', 1000));
    act(() => onSync('SYNCING'));
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$missed' })]);
  });

  it('preserves displayed channel history and adds backfill after sync recovery', async () => {
    let events = [fakeRoomMessage('$before-outage', '@alice:test', 'older visible history', 1000)];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    mockClient.scrollback.mockImplementation(async () => {
      events = [fakeRoomMessage('$backfill', '@alice:test', 'recovered context', 2000), ...events];
    });
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onSync = mockClient.on.mock.calls.find(c => c[0] === 'sync')?.[1];
    act(() => { result.current.setActiveChannel('42'); onSync('RECONNECTING'); });

    events = [fakeRoomMessage('$after-gap', '@alice:test', 'new timeline event', 3000)];
    await act(async () => { onSync('SYNCING'); await Promise.resolve(); });

    expect(mockClient.scrollback).toHaveBeenCalledWith(room, 50);
    expect(result.current.activeMessages.map(message => message.id)).toEqual([
      '$before-outage', '$backfill', '$after-gap',
    ]);
  });

  it('retains a successful DM when the timeline event is delayed', async () => {
    const dmCredentials = { ...creds, dmRoomMap: { '@bob:test': '!dm:test' } };
    const room = { roomId: '!dm:test', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => [] }) };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(dmCredentials), { wrapper });
    const onSync = mockClient.on.mock.calls.find(c => c[0] === 'sync')?.[1];
    act(() => { onSync('PREPARED'); result.current.setActiveDmContact('@bob:test'); });
    await act(async () => { await result.current.sendDMMessage('@bob:test', 'hello'); });
    expect(result.current.activeDmMessages).toEqual([expect.objectContaining({ id: '$sent-event', content: 'hello', pending: false })]);
  });

  it('reconciles a delayed timeline echo without duplicating the accepted send', async () => {
    const events: ReturnType<typeof fakeRoomMessage>[] = [];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onTimeline = mockClient.on.mock.calls.find(c => c[0] === 'Room.timeline')?.[1];
    act(() => result.current.setActiveChannel('42'));
    await act(async () => { await result.current.sendMessage('42', 'hello'); });
    const event = fakeRoomMessage('$sent-event', '@1:example.com', 'hello', 1000, undefined, 'txn-1');
    events.push(event);
    act(() => onTimeline(event, room));
    act(() => { result.current.setActiveDmContact('@bob:test'); result.current.setActiveChannel('42'); });
    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$sent-event', content: 'hello' })]);
  });

  it('rebuilds one pending message from the SDK local echo after a channel reload', async () => {
    const localEcho = Object.assign(
      fakeRoomMessage('~!room:example.com:txn-1', '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      { status: 'sending' },
    );
    const events: ReturnType<typeof fakeRoomMessage>[] = [];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    let resolveSend!: (value: { event_id: string }) => void;
    mockClient.sendMessage.mockImplementationOnce(() => {
      events.push(localEcho);
      return new Promise(resolve => { resolveSend = resolve; });
    });
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    let sending!: Promise<void>;
    act(() => { sending = result.current.sendMessage('42', 'hello'); });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toEqual([
      expect.objectContaining({ transactionId: 'txn-1', content: 'hello', pending: true }),
    ]);
    await act(async () => { resolveSend({ event_id: '$sent-event' }); await sending; });
  });

  it('rebuilds one accepted canonical event from the SDK-updated local echo after a channel reload', async () => {
    const localEcho = Object.assign(
      fakeRoomMessage('~!room:example.com:txn-1', '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      { status: 'sending' },
    );
    const events: ReturnType<typeof fakeRoomMessage>[] = [];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    let resolveSend!: (value: { event_id: string }) => void;
    mockClient.sendMessage.mockImplementationOnce(() => {
      events.push(localEcho);
      localEcho.getId = () => '$sent-event';
      localEcho.status = 'sent';
      return new Promise(resolve => { resolveSend = resolve; });
    });
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    let sending!: Promise<void>;
    act(() => { sending = result.current.sendMessage('42', 'hello'); });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toEqual([
      expect.objectContaining({ id: '$sent-event', transactionId: 'txn-1', content: 'hello' }),
    ]);
    await act(async () => { resolveSend({ event_id: '$sent-event' }); await sending; });
  });

  it('rebuilds one failed message from the SDK NOT_SENT local echo after a channel reload', async () => {
    const localEcho = Object.assign(
      fakeRoomMessage('~!room:example.com:txn-1', '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      { status: 'not_sent' },
    );
    const events: ReturnType<typeof fakeRoomMessage>[] = [];
    const room = { roomId: '!room:example.com', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    mockClient.sendMessage.mockImplementationOnce(async () => {
      events.push(localEcho);
      throw new Error('offline');
    });
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    await act(async () => { await expect(result.current.sendMessage('42', 'hello')).rejects.toThrow('offline'); });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toEqual([
      expect.objectContaining({ transactionId: 'txn-1', content: 'hello', pending: false, error: true }),
    ]);
  });

  it('shows failed DM sends and allows dismissal', async () => {
    const dmCredentials = { ...creds, dmRoomMap: { '@bob:test': '!dm:test' } };
    const failedEcho = { ...fakeRoomMessage('~!dm:test:txn-1', '@1:example.com', 'hello', 1000, undefined, 'txn-1'), status: 'not_sent' };
    const events = [failedEcho];
    const room = { roomId: '!dm:test', getMember: () => undefined, getMembers: () => [], getLiveTimeline: () => ({ getEvents: () => events }) };
    mockClient.getRoom.mockReturnValue(room);
    mockClient.cancelPendingEvent.mockImplementation(() => { events.splice(events.indexOf(failedEcho), 1); });
    mockClient.sendMessage.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useMatrixClient(dmCredentials), { wrapper });
    const onSync = mockClient.on.mock.calls.find(c => c[0] === 'sync')?.[1];
    act(() => { onSync('PREPARED'); result.current.setActiveDmContact('@bob:test'); });
    await act(async () => { await expect(result.current.sendDMMessage('@bob:test', 'hello')).rejects.toThrow('offline'); });
    expect(result.current.activeDmMessages).toEqual([expect.objectContaining({ content: 'hello', error: true })]);
    act(() => result.current.dismissOutgoing(result.current.activeDmMessages[0].id));
    expect(mockClient.cancelPendingEvent).toHaveBeenCalledWith(failedEcho);
    act(() => { result.current.setActiveChannel('42'); result.current.setActiveDmContact('@bob:test'); });
    expect(result.current.activeDmMessages).toEqual([]);
  });

  it('updates a local echo with the canonical ID returned by sendMessage', async () => {
    const room = {
      roomId: '!room:example.com',
      getMember: () => undefined,
      getMembers: () => [],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((event: unknown, timelineRoom: unknown) => void)
      | undefined;

    act(() => result.current.setActiveChannel('42'));
    act(() => onTimeline?.(
      fakeRoomMessage(undefined, '@1:example.com', 'hello', 1_000, undefined, 'txn-1'),
      room,
    ));

    await act(async () => { await result.current.sendMessage('42', 'hello'); });

    expect(result.current.activeMessages).toEqual([expect.objectContaining({ id: '$sent-event', content: 'hello' })]);
  });

  it('deletes from the active channel room and redacts local content after success', async () => {
    deleteMessageRequest.mockResolvedValue(undefined);
    const room = {
      roomId: '!room:example.com',
      getMember: () => undefined,
      getMembers: () => [],
      getLiveTimeline: () => ({
        getEvents: () => [fakeRoomMessage('$message', '@1:example.com', 'delete me', Date.now())],
      }),
    };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    await act(async () => { await result.current.setActiveChannel('42'); });
    await act(async () => { await result.current.deleteMessage('!room:example.com', '$message'); });

    expect(deleteMessageRequest).toHaveBeenCalledWith('!room:example.com', '$message');
    expect(result.current.activeMessages).toEqual([expect.objectContaining({
      id: '$message', redacted: true, content: '', media: undefined,
    })]);
  });

  it('deletes from the active DM room', async () => {
    deleteMessageRequest.mockResolvedValue(undefined);
    const dmCredentials: MatrixCredentials = { ...creds, dmRoomMap: { '@bob:test': '!dm:test' } };
    const room = {
      roomId: '!dm:test',
      getMember: () => undefined,
      getMembers: () => [],
      getLiveTimeline: () => ({
        getEvents: () => [fakeRoomMessage('$dm-message', '@1:example.com', 'delete me', Date.now())],
      }),
    };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(dmCredentials), { wrapper });

    await act(async () => { result.current.setActiveDmContact('@bob:test'); });
    await act(async () => { await result.current.deleteMessage('!dm:test', '$dm-message'); });

    expect(deleteMessageRequest).toHaveBeenCalledWith('!dm:test', '$dm-message');
  });

  it('reconciles a DM local echo to its canonical event ID without reloading', async () => {
    const room = withNoTypingMembers({
      roomId: '!dm:test',
      getMember: () => undefined,
      getLiveTimeline: () => ({ getEvents: () => [] }),
    });
    const dmCredentials: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@bob:test': '!dm:test' },
    };
    mockClient.getRoom.mockReturnValue(room);
    const { result } = renderHook(() => useMatrixClient(dmCredentials), { wrapper });
    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((event: unknown, timelineRoom: unknown) => void)
      | undefined;

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    act(() => onSync?.('PREPARED'));
    act(() => result.current.setActiveDmContact('@bob:test'));
    mockClient.sendMessage.mockImplementationOnce(async (_roomId: string, _content: unknown, txnId: string) => {
      onTimeline?.(fakeRoomMessage(undefined, '@1:example.com', 'hello', 1_000, undefined, txnId), room);
      return { event_id: '$dm-sent' };
    });

    await act(async () => { await result.current.sendDMMessage('@bob:test', 'hello'); });

    expect(mockClient.sendMessage).toHaveBeenCalledWith(
      '!dm:test',
      { msgtype: 'm.text', body: 'hello' },
      'txn-1',
    );
    expect(result.current.activeDmMessages).toEqual([
      expect.objectContaining({ id: '$dm-sent', transactionId: 'txn-1', content: 'hello' }),
    ]);
  });

  it('calls onDirectMessage only for incoming DM messages', () => {
    mockClient.getRoom.mockReturnValue(null);
    const onDirectMessage = vi.fn();
    const credsWithDm: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@alice:example.com': '!dm:example.com' },
    };
    const callbacks = { onDirectMessage };

    renderHook(() => useMatrixClient(credsWithDm, callbacks), { wrapper });

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    vi.useFakeTimers();
    try {
      vi.setSystemTime(2_000);
      act(() => onSync?.('PREPARED'));

      const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
        | ((ev: unknown, r: unknown) => void)
        | undefined;

      const oldIncoming = {
        getType: () => 'm.room.message',
        getId: () => '$dm-old',
        getSender: () => '@alice:example.com',
        getContent: () => ({ body: 'old' }),
        getTs: () => 1_999,
      };
      const incoming = {
        getType: () => 'm.room.message',
        getId: () => '$dm-1',
        getSender: () => '@alice:example.com',
        getContent: () => ({ body: 'ping' }),
        getTs: () => 2_001,
      };
      const outgoing = {
        getType: () => 'm.room.message',
        getId: () => '$dm-2',
        getSender: () => '@1:example.com',
        getContent: () => ({ body: 'pong' }),
        getTs: () => 2_002,
      };
      const dmRoom = {
        roomId: '!dm:example.com',
        getMember: (userId: string) =>
          userId === '@alice:example.com'
            ? { name: 'Alice', rawDisplayName: 'Alice', getAvatarUrl: () => null }
            : null,
      };

      act(() => {
        onTimeline?.(oldIncoming, dmRoom);
        onTimeline?.(incoming, dmRoom);
        onTimeline?.(outgoing, dmRoom);
      });

      expect(onDirectMessage).toHaveBeenCalledTimes(1);
      expect(onDirectMessage).toHaveBeenCalledWith(
        '@alice:example.com',
        expect.objectContaining({ sender: 'Alice', content: 'ping' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls startClient when credentials are provided', () => {
    renderHook(() => useMatrixClient(creds), { wrapper });
    expect(mockClient.startClient).toHaveBeenCalledWith({ initialSyncLimit: 5 });
  });

  it('does not reconnect when callback object identity changes', () => {
    const { rerender } = renderHook(
      ({ callbacks }: { callbacks: { onDirectMessage: () => void } }) => useMatrixClient(creds, callbacks),
      { initialProps: { callbacks: { onDirectMessage: vi.fn() } }, wrapper },
    );

    expect(mockClient.startClient).toHaveBeenCalledTimes(1);
    expect(mockClient.stopClient).not.toHaveBeenCalled();

    act(() => rerender({ callbacks: { onDirectMessage: vi.fn() } }));

    expect(mockClient.startClient).toHaveBeenCalledTimes(1);
    expect(mockClient.stopClient).not.toHaveBeenCalled();
  });

  it('maps Matrix reconnect sync states to chat status', () => {
    render(
      React.createElement(
        ServiceStatusProvider,
        null,
        React.createElement(MatrixClientStatusProbe, { credentials: creds }),
      ),
    );

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    expect(onSync).toBeDefined();

    act(() => onSync!('RECONNECTING'));
    expect(screen.getByTestId('chat-state').textContent).toBe('connecting');

    act(() => onSync!('PREPARED'));
    expect(screen.getByTestId('chat-state').textContent).toBe('connected');
  });

  it('does not call startClient when credentials are null', () => {
    renderHook(() => useMatrixClient(null), { wrapper });
    expect(mockClient.startClient).not.toHaveBeenCalled();
  });

  it('calls stopClient on unmount', () => {
    const { unmount } = renderHook(() => useMatrixClient(creds), { wrapper });
    unmount();
    expect(mockClient.stopClient).toHaveBeenCalled();
  });

  it('calls stopClient and clears state when credentials become null', () => {
    const { result, rerender } = renderHook(
      ({ c }: { c: MatrixCredentials | null }) => useMatrixClient(c),
      { initialProps: { c: creds as MatrixCredentials | null }, wrapper }
    );
    act(() => rerender({ c: null }));
    expect(mockClient.stopClient).toHaveBeenCalled();
    expect(result.current.lastMessages.size).toBe(0);
    expect(result.current.dmLastMessages.size).toBe(0);
    expect(result.current.activeMessages).toEqual([]);
    expect(result.current.activeDmMessages).toEqual([]);
  });

  it('registers RoomEvent.Timeline listener', () => {
    renderHook(() => useMatrixClient(creds), { wrapper });
    expect(mockClient.on).toHaveBeenCalledWith('Room.timeline', expect.any(Function));
  });

  it('replaces active channel typers from the latest typing change and excludes the local user', () => {
    vi.useFakeTimers();
    try {
      const members = [
        { userId: '@alice:example.com', typing: false, name: 'Alice', rawDisplayName: 'Alice' },
        { userId: '@bob:example.com', typing: false, name: 'Bob', rawDisplayName: 'Bob' },
        { userId: '@1:example.com', typing: false, name: 'Me', rawDisplayName: 'Me' },
      ];
      const room = {
        roomId: '!room:example.com',
        getMember: (userId: string) => members.find((member) => member.userId === userId) ?? null,
        getMembers: () => members,
        getLiveTimeline: () => ({ getEvents: () => [] }),
      };
      mockClient.getRoom.mockReturnValue(room);

      const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
      act(() => result.current.setActiveChannel('42'));

      const onTyping = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'RoomMember.typing')?.[1] as
        | ((ev: unknown, member: unknown) => void)
        | undefined;

      members[0].typing = true;
      members[2].typing = true;
      act(() => onTyping?.({ getRoomId: () => '!room:example.com' }, members[0]));
      expect(result.current.activeTypingText).toBe('Alice is typing...');

      members[0].typing = false;
      members[1].typing = true;
      members[2].typing = false;
      act(() => onTyping?.({ getRoomId: () => '!room:example.com' }, members[1]));
      expect(result.current.activeTypingText).toBe('Bob is typing...');
    } finally {
      vi.useRealTimers();
    }
  });

  it('expires active typers after 10 seconds of inactivity', () => {
    vi.useFakeTimers();
    try {
      const member = { userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' };
      const room = {
        roomId: '!room:example.com',
        getMember: () => member,
        getMembers: () => [member],
        getLiveTimeline: () => ({ getEvents: () => [] }),
      };
      mockClient.getRoom.mockReturnValue(room);

      const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
      act(() => result.current.setActiveChannel('42'));

      const onTyping = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'RoomMember.typing')?.[1] as
        | ((ev: unknown, member: unknown) => void)
        | undefined;

      act(() => onTyping?.({ getRoomId: () => '!room:example.com' }, member));
      expect(result.current.activeTypingText).toBe('Alice is typing...');

      act(() => vi.advanceTimersByTime(10_001));
      expect(result.current.activeTypingText).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('recomputes typing text for the new active conversation and clears the opposite active ref', () => {
    const roomA = {
      roomId: '!room-a:example.com',
      getMember: () => ({ userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' }),
      getMembers: () => [{ userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' }],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    const roomB = {
      roomId: '!room-b:example.com',
      getMember: () => ({ userId: '@bob:example.com', typing: true, name: 'Bob', rawDisplayName: 'Bob' }),
      getMembers: () => [{ userId: '@bob:example.com', typing: true, name: 'Bob', rawDisplayName: 'Bob' }],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockImplementation((id: string) =>
      id === '!room-a:example.com' ? roomA : id === '!room-b:example.com' ? roomB : null);

    const roomCreds: MatrixCredentials = {
      ...creds,
      roomMap: { A: '!room-a:example.com', B: '!room-b:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(roomCreds), { wrapper });

    act(() => result.current.setActiveChannel('A'));
    expect(result.current.activeTypingText).toBe('Alice is typing...');

    act(() => result.current.setActiveChannel('B'));
    expect(result.current.activeTypingText).toBe('Bob is typing...');
  });

  it('clears the previous indicator when the new active room has no typers', () => {
    const roomA = {
      roomId: '!room-a:example.com',
      getMembers: () => [{ userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' }],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    const roomB = {
      roomId: '!room-b:example.com',
      getMembers: () => [],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockImplementation((id: string) =>
      id === '!room-a:example.com' ? roomA : id === '!room-b:example.com' ? roomB : null);

    const roomCreds: MatrixCredentials = {
      ...creds,
      roomMap: { A: '!room-a:example.com', B: '!room-b:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(roomCreds), { wrapper });

    act(() => result.current.setActiveChannel('A'));
    expect(result.current.activeTypingText).toBe('Alice is typing...');

    act(() => result.current.setActiveChannel('B'));
    expect(result.current.activeTypingText).toBeNull();
  });

  it('uses the room member name so duplicate display names stay disambiguated', () => {
    const members = [
      { userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' },
      { userId: '@alice-mobile:example.com', typing: true, name: 'Alice (mobile)', rawDisplayName: 'Alice' },
    ];
    const room = {
      roomId: '!room:example.com',
      getMember: (userId: string) => members.find((member) => member.userId === userId) ?? null,
      getMembers: () => members,
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockReturnValue(room);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeTypingText).toBe('Alice and Alice (mobile) are typing...');
  });

  it('clears active typing text when the room typing replacement becomes empty', () => {
    const alice = { userId: '@alice:example.com', typing: true, name: 'Alice', rawDisplayName: 'Alice' };
    const room = {
      roomId: '!room:example.com',
      getMember: () => alice,
      getMembers: () => [alice],
      getLiveTimeline: () => ({ getEvents: () => [] }),
    };
    mockClient.getRoom.mockReturnValue(room);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));
    expect(result.current.activeTypingText).toBe('Alice is typing...');

    alice.typing = false;
    const onTyping = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'RoomMember.typing')?.[1] as
      | ((ev: unknown, member: unknown) => void)
      | undefined;
    act(() => onTyping?.({ getRoomId: () => '!room:example.com' }, alice));

    expect(result.current.activeTypingText).toBeNull();
  });

  it('sendMessage posts to correct Matrix room', async () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    await act(() => result.current.sendMessage('42', 'hello'));
    expect(mockClient.sendMessage).toHaveBeenCalledWith('!room:example.com', {
      msgtype: 'm.text',
      body: 'hello',
    }, expect.any(String));
    expect(mockClient.sendTyping).toHaveBeenLastCalledWith('!room:example.com', false, 0);
  });

  it('sendMessage does nothing when channelId has no room mapping', async () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    await act(() => result.current.sendMessage('999', 'hello'));
    expect(mockClient.sendMessage).not.toHaveBeenCalled();
  });

  it('sends typing true with a 10000ms timeout and throttles refreshes', async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
      await act(async () => result.current.startTyping('42'));
      await act(async () => result.current.startTyping('42'));

      expect(mockClient.sendTyping).toHaveBeenCalledTimes(1);
      expect(mockClient.sendTyping).toHaveBeenCalledWith('!room:example.com', true, 10_000);

      act(() => vi.advanceTimersByTime(5_001));
      expect(mockClient.sendTyping).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not schedule a refresh loop when sendTyping(true) fails', async () => {
    vi.useFakeTimers();
    try {
      mockClient.sendTyping.mockRejectedValueOnce(new Error('network'));
      const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
      await act(async () => result.current.startTyping('42'));
      act(() => vi.advanceTimersByTime(5_001));
      expect(mockClient.sendTyping).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears timers on unmount and stops typing for the active room', async () => {
    vi.useFakeTimers();
    try {
      const { result, unmount } = renderHook(() => useMatrixClient(creds), { wrapper });
      await act(async () => result.current.startTyping('42'));
      unmount();
      expect(mockClient.sendTyping).toHaveBeenLastCalledWith('!room:example.com', false, 0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetchHistory calls scrollback on the room', async () => {
    const mockRoom = { roomId: '!room:example.com' };
    mockClient.getRoom.mockReturnValue(mockRoom);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    await act(() => result.current.fetchHistory('42'));
    expect(mockClient.scrollback).toHaveBeenCalledWith(mockRoom, 50);
  });

  it('timeline handler uses member display name as sender', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    // Activate channel '42' so timeline events populate activeMessages
    act(() => result.current.setActiveChannel('42'));

    // Extract the registered timeline handler
    const onCall = mockClient.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'Room.timeline'
    );
    expect(onCall).toBeDefined();
    const handler = onCall![1] as (event: unknown, room: unknown) => void;

    const mockEvent = {
      getType: () => 'm.room.message',
      getSender: () => '@1:example.com',
      getId: () => 'evt1',
      getContent: () => ({ body: 'hello' }),
      getTs: () => Date.now(),
    };
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: (userId: string) =>
        userId === '@1:example.com'
          ? { name: 'Alice', rawDisplayName: 'Alice' }
          : null,
    };

    act(() => handler(mockEvent, mockRoom));
    expect(result.current.activeMessages).toHaveLength(1);
    expect(result.current.activeMessages[0].sender).toBe('Alice');
  });

  it('hydrates mumbleDelivery from matrix image event content', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    act(() => result.current.setActiveChannel('42'));

    const onCall = mockClient.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'Room.timeline'
    );
    const handler = onCall![1] as (event: unknown, room: unknown) => void;

    const mockEvent = {
      getType: () => 'm.room.message',
      getSender: () => '@alice:example.com',
      getId: () => '$img-too-large',
      getContent: () => ({
        msgtype: 'm.image',
        body: 'oversized.png',
        url: 'mxc://example/oversized',
        info: { mimetype: 'image/png', size: 1234 },
        'com.brmble.mumble_delivery': 'too-large',
      }),
      getTs: () => Date.now(),
    };

    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ name: 'Alice', rawDisplayName: 'Alice' }),
    };

    act(() => handler(mockEvent, mockRoom));

    const last = result.current.activeMessages[result.current.activeMessages.length - 1];
    expect(last.media?.[0].url).toBe('https://matrix.example.com/_matrix/media/v3/download/example/oversized');
    expect(last.media?.[0].filename).toBe('oversized.png');
    expect(last.media?.[0].mimetype).toBe('image/png');
    expect(last.mumbleDelivery).toBe('too-large');
  });

  it('exposes the Matrix client instance', () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    expect(result.current.client).not.toBeNull();
  });

  it('client is null when credentials are null', () => {
    const { result } = renderHook(() => useMatrixClient(null), { wrapper });
    expect(result.current.client).toBeNull();
  });

  it('timeline handler falls back to senderId when member has no display name', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    // Activate channel '42' so timeline events populate activeMessages
    act(() => result.current.setActiveChannel('42'));

    const onCall = mockClient.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'Room.timeline'
    );
    const handler = onCall![1] as (event: unknown, room: unknown) => void;

    const mockEvent = {
      getType: () => 'm.room.message',
      getSender: () => '@99:example.com',
      getId: () => 'evt2',
      getContent: () => ({ body: 'hi' }),
      getTs: () => Date.now(),
    };
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => null,
    };

    act(() => handler(mockEvent, mockRoom));
    expect(result.current.activeMessages.length).toBeGreaterThanOrEqual(1);
    const last = result.current.activeMessages[result.current.activeMessages.length - 1];
    expect(last.sender).toBe('@99:example.com');
  });

  it('timeline handler extracts sender from bridge prefix when sent by bridge bot', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    // Activate channel '42' so timeline events populate activeMessages
    act(() => result.current.setActiveChannel('42'));

    const onCall = mockClient.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'Room.timeline'
    );
    const handler = onCall![1] as (event: unknown, room: unknown) => void;

    const mockEvent = {
      getType: () => 'm.room.message',
      getSender: () => '@brmble:example.com',
      getId: () => 'evt-bridge1',
      getContent: () => ({ body: '[Bob]: hello from bridge' }),
      getTs: () => Date.now(),
    };
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: (userId: string) =>
        userId === '@brmble:example.com'
          ? { name: 'Brmble Bridge', rawDisplayName: 'Brmble Bridge' }
          : null,
    };

    act(() => handler(mockEvent, mockRoom));
    expect(result.current.activeMessages.length).toBeGreaterThanOrEqual(1);
    const last = result.current.activeMessages[result.current.activeMessages.length - 1];
    expect(last.sender).toBe('Bob');
    expect(last.content).toBe('hello from bridge');
  });

  it('timeline handler does NOT parse bridge prefix for non-bot senders', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    // Activate channel '42' so timeline events populate activeMessages
    act(() => result.current.setActiveChannel('42'));

    const onCall = mockClient.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'Room.timeline'
    );
    const handler = onCall![1] as (event: unknown, room: unknown) => void;

    const mockEvent = {
      getType: () => 'm.room.message',
      getSender: () => '@1:example.com',
      getId: () => 'evt-nobridge',
      getContent: () => ({ body: '[Alice]: this is not bridged' }),
      getTs: () => Date.now(),
    };
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: (userId: string) =>
        userId === '@1:example.com'
          ? { name: 'Alice', rawDisplayName: 'Alice' }
          : null,
    };

    act(() => handler(mockEvent, mockRoom));
    expect(result.current.activeMessages.length).toBeGreaterThanOrEqual(1);
    const last = result.current.activeMessages[result.current.activeMessages.length - 1];
    // Sender should be the display name, not parsed from the prefix
    expect(last.sender).toBe('Alice');
    // Content should be the full body, not stripped
    expect(last.content).toBe('[Alice]: this is not bridged');
  });

  it('lastMessages and dmLastMessages start empty', () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    expect(result.current.lastMessages.size).toBe(0);
    expect(result.current.dmLastMessages.size).toBe(0);
  });

  it('updates lastMessages when a channel timeline event arrives', () => {
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: vi.fn(() => ({ rawDisplayName: 'Alice', name: 'Alice' })),
    };
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    expect(onTimeline).toBeDefined();

    const fakeEvent = {
      getType: () => 'm.room.message',
      getId: () => '$evt-1',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'hi there' }),
      getTs: () => 1_700_000_000_000,
    };

    act(() => onTimeline!(fakeEvent, mockRoom));

    expect(result.current.lastMessages.get('42')).toEqual({
      eventId: '$evt-1',
      content: 'hi there',
      ts: 1_700_000_000_000,
      sender: 'Alice',
    });
  });

  it('notifies when a Matrix room member avatar changes', () => {
    const onUserAvatarChanged = vi.fn();
    renderHook(() => useMatrixClient(creds, { onUserAvatarChanged }), { wrapper });

    const onMembers = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'RoomState.members')?.[1] as
      | ((ev: unknown, state: unknown, member: { userId: string; getAvatarUrl: (...args: unknown[]) => string | null }) => void)
      | undefined;
    expect(onMembers).toBeDefined();

    act(() => onMembers!(
      { getType: () => 'm.room.member' },
      {},
      { userId: '@alice:example.com', getAvatarUrl: () => 'https://matrix.example.com/avatar/alice.png' },
    ));

    expect(onUserAvatarChanged).toHaveBeenCalledWith('@alice:example.com', 'https://matrix.example.com/avatar/alice.png');
  });

  it('notifies when a Matrix room member avatar is removed', () => {
    const onUserAvatarChanged = vi.fn();
    renderHook(() => useMatrixClient(creds, { onUserAvatarChanged }), { wrapper });

    const onMembers = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'RoomState.members')?.[1] as
      | ((ev: unknown, state: unknown, member: { userId: string; getAvatarUrl: (...args: unknown[]) => string | null }) => void)
      | undefined;

    act(() => onMembers!(
      { getType: () => 'm.room.member' },
      {},
      { userId: '@alice:example.com', getAvatarUrl: () => null },
    ));

    expect(onUserAvatarChanged).toHaveBeenCalledWith('@alice:example.com', null);
  });

  it('setActiveChannel rebuilds activeMessages from SDK timeline', () => {
    const aliceMember = { rawDisplayName: 'Alice', name: 'Alice' };
    const fakeEvents = [
      fakeRoomMessage('$e1', '@alice:example.com', 'first', 1000),
      fakeRoomMessage('$e2', '@alice:example.com', 'second', 2000),
    ];
    const mockRoom = withNoTypingMembers({
      roomId: '!room:example.com',
      getMember: () => aliceMember,
      getLiveTimeline: () => ({ getEvents: () => fakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockRoom);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toHaveLength(2);
    expect(result.current.activeMessages[0].content).toBe('first');
    expect(result.current.activeMessages[1].content).toBe('second');
  });

  it('setActiveChannel(null) clears activeMessages', () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel(null));
    expect(result.current.activeMessages).toEqual([]);
  });

  it('rapid setActiveChannel switches commit only the latest load', () => {
    const roomA = withNoTypingMembers({
      roomId: '!a:example.com',
      getMember: () => ({ rawDisplayName: 'A', name: 'A' }),
      getLiveTimeline: () => ({ getEvents: () => [
        fakeRoomMessage('$a1', '@a:example.com', 'A-msg', 1),
      ]}),
    });
    const roomB = withNoTypingMembers({
      roomId: '!b:example.com',
      getMember: () => ({ rawDisplayName: 'B', name: 'B' }),
      getLiveTimeline: () => ({ getEvents: () => [
        fakeRoomMessage('$b1', '@b:example.com', 'B-msg', 1),
      ]}),
    });
    mockClient.getRoom.mockImplementation((id: string) =>
      id === '!a:example.com' ? roomA : id === '!b:example.com' ? roomB : null);

    const credsAB: MatrixCredentials = {
      ...creds,
      roomMap: { 'A': '!a:example.com', 'B': '!b:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsAB), { wrapper });

    act(() => {
      result.current.setActiveChannel('A');
      result.current.setActiveChannel('B');
      result.current.setActiveChannel('A');
    });

    expect(result.current.activeMessages).toHaveLength(1);
    expect(result.current.activeMessages[0].content).toBe('A-msg');
  });

  it('PREPARED reloads activeMessages when a channel was activated before sync completed', () => {
    // Initially the SDK has no room — setActiveChannel will bail out.
    mockClient.getRoom.mockReturnValue(null);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });

    // Activate before PREPARED — load returns [] because the room is not yet known.
    act(() => result.current.setActiveChannel('42'));
    expect(result.current.activeMessages).toEqual([]);

    // Now simulate the SDK having the room and the timeline populated.
    const aliceMember = { rawDisplayName: 'Alice', name: 'Alice' };
    const fakeEvents = [
      fakeRoomMessage('$e-prep-1', '@alice:example.com', 'sync-delivered', 5000),
    ];
    const mockRoom = withNoTypingMembers({
      roomId: '!room:example.com',
      getMember: () => aliceMember,
      getLiveTimeline: () => ({ getEvents: () => fakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockRoom);
    mockClient.getRooms.mockReturnValue([mockRoom]);

    // Fire the registered onSync handler with PREPARED.
    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    expect(onSync).toBeDefined();

    act(() => onSync!('PREPARED'));

    expect(result.current.activeMessages).toHaveLength(1);
    expect(result.current.activeMessages[0].content).toBe('sync-delivered');
  });

  /** The outer `sync` listener the hook registers on mount. */
  function firstSyncHandler() {
    return mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      (state: string) => void;
  }

  /**
   * waitForRoom registers its own `sync` listener while it waits, so the newest
   * one is the pending wait. Calling it is how a room "arrives" in these tests.
   */
  function latestSyncHandler() {
    const calls = mockClient.on.mock.calls.filter((c: unknown[]) => c[0] === 'sync');
    return calls[calls.length - 1][1] as () => void;
  }

  function fakeRoom(roomId: string) {
    return withNoTypingMembers({
      roomId,
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice', getAvatarUrl: () => null }),
      getLiveTimeline: () => ({ getEvents: () => [] }),
    });
  }

  it('backfills channel history after PREPARED when the room is already synced', async () => {
    const room = fakeRoom('!room:example.com');
    mockClient.getRoom.mockReturnValue(room);
    mockClient.getRooms.mockReturnValue([room]);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    await act(async () => firstSyncHandler()('PREPARED'));

    expect(mockClient.scrollback).toHaveBeenCalledWith(room, 50);
    expect(mockClient.scrollback).toHaveBeenCalledTimes(1);
  });

  it('waits for the room before backfilling when it is not synced yet at PREPARED', async () => {
    mockClient.getRoom.mockReturnValue(null);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    await act(async () => firstSyncHandler()('PREPARED'));

    // The room is still absent, so the wait is pending and nothing was fetched.
    expect(mockClient.scrollback).not.toHaveBeenCalled();

    const room = fakeRoom('!room:example.com');
    mockClient.getRoom.mockReturnValue(room);
    mockClient.getRooms.mockReturnValue([room]);
    await act(async () => { latestSyncHandler()(); });

    expect(mockClient.scrollback).toHaveBeenCalledWith(room, 50);
    expect(mockClient.scrollback).toHaveBeenCalledTimes(1);
  });

  it('backfills DM history after PREPARED', async () => {
    const dmRoom = fakeRoom('!dm-bob:example.com');
    mockClient.getRoom.mockReturnValue(dmRoom);
    mockClient.getRooms.mockReturnValue([dmRoom]);

    const credsWithDm: MatrixCredentials = {
      ...creds,
      roomMap: {},
      dmRoomMap: { '@bob:example.com': '!dm-bob:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDm), { wrapper });
    act(() => result.current.setActiveDmContact('@bob:example.com'));

    await act(async () => firstSyncHandler()('PREPARED'));

    expect(mockClient.scrollback).toHaveBeenCalledWith(dmRoom, 50);
    expect(mockClient.scrollback).toHaveBeenCalledTimes(1);
  });

  // ── DM activeDmMessages + setActiveDmContact ──

  it('setActiveDmContact rebuilds activeDmMessages from SDK timeline', () => {
    mockClient.getRoom.mockReturnValue(null); // reset from PREPARED bootstrap

    const credsWithDm: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@bob:example.com': '!dm-bob:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDm), { wrapper });

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    act(() => onSync!('PREPARED'));

    const bobMember = { rawDisplayName: 'Bob', name: 'Bob', getAvatarUrl: () => null };
    const dmFakeEvents = [
      fakeRoomMessage('$dm1', '@bob:example.com', 'hey', 1000),
      fakeRoomMessage('$dm2', '@bob:example.com', 'you there?', 2000),
    ];
    const mockDmRoom = withNoTypingMembers({
      roomId: '!dm-bob:example.com',
      getMember: () => bobMember,
      getLiveTimeline: () => ({ getEvents: () => dmFakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockDmRoom);

    act(() => result.current.setActiveDmContact('@bob:example.com'));

    expect(result.current.activeDmMessages).toHaveLength(2);
    expect(result.current.activeDmMessages[0].content).toBe('hey');
    expect(result.current.activeDmMessages[1].content).toBe('you there?');
  });

  it('setActiveDmContact(null) clears activeDmMessages', () => {
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveDmContact(null));
    expect(result.current.activeDmMessages).toEqual([]);
  });

  it('rapid setActiveDmContact switches commit only the latest load', () => {
    mockClient.getRoom.mockReturnValue(null); // reset from bootstrap

    const credsWithDms: MatrixCredentials = {
      ...creds,
      dmRoomMap: {
        '@bob:example.com': '!bob:example.com',
        '@carol:example.com': '!carol:example.com',
      },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDms), { wrapper });

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    act(() => onSync!('PREPARED'));

    const roomBob = withNoTypingMembers({
      roomId: '!bob:example.com',
      getMember: () => ({ rawDisplayName: 'Bob', name: 'Bob', getAvatarUrl: () => null }),
      getLiveTimeline: () => ({ getEvents: () => [
        fakeRoomMessage('$b1', '@bob:example.com', 'Bob-msg', 1),
      ]}),
    });
    const roomCarol = withNoTypingMembers({
      roomId: '!carol:example.com',
      getMember: () => ({ rawDisplayName: 'Carol', name: 'Carol', getAvatarUrl: () => null }),
      getLiveTimeline: () => ({ getEvents: () => [
        fakeRoomMessage('$c1', '@carol:example.com', 'Carol-msg', 1),
      ]}),
    });
    mockClient.getRoom.mockImplementation((id: string) =>
      id === '!bob:example.com' ? roomBob : id === '!carol:example.com' ? roomCarol : null);

    act(() => {
      result.current.setActiveDmContact('@bob:example.com');
      result.current.setActiveDmContact('@carol:example.com');
      result.current.setActiveDmContact('@bob:example.com');
    });

    expect(result.current.activeDmMessages).toHaveLength(1);
    expect(result.current.activeDmMessages[0].content).toBe('Bob-msg');
  });

  it('PREPARED reloads activeDmMessages when a DM was activated before sync completed', () => {
    mockClient.getRoom.mockReturnValue(null);

    const credsWithDm: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@bob:example.com': '!dm-bob:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDm), { wrapper });

    act(() => result.current.setActiveDmContact('@bob:example.com'));
    expect(result.current.activeDmMessages).toEqual([]);

    const bobMember = { rawDisplayName: 'Bob', name: 'Bob', getAvatarUrl: () => null };
    const dmFakeEvents = [
      fakeRoomMessage('$dm-prep-1', '@bob:example.com', 'late arrival', 5000),
    ];
    const mockDmRoom = withNoTypingMembers({
      roomId: '!dm-bob:example.com',
      getMember: () => bobMember,
      getLiveTimeline: () => ({ getEvents: () => dmFakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockDmRoom);
    mockClient.getRooms.mockReturnValue([mockDmRoom]);

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    expect(onSync).toBeDefined();
    act(() => onSync!('PREPARED'));

    expect(result.current.activeDmMessages).toHaveLength(1);
    expect(result.current.activeDmMessages[0].content).toBe('late arrival');
  });

  // ── dmLastMessages sidebar previews ──

  it('updates dmLastMessages when a DM timeline event arrives', () => {
    mockClient.getRoom.mockReturnValue(null);

    const credsWithDm: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@bob:example.com': '!dm-bob:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDm), { wrapper });

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    act(() => onSync!('PREPARED'));

    const dmMockRoom = {
      roomId: '!dm-bob:example.com',
      getMember: vi.fn(() => ({ rawDisplayName: 'Bob', name: 'Bob', getAvatarUrl: () => null })),
    };
    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    expect(onTimeline).toBeDefined();

    const fakeEvent = {
      getType: () => 'm.room.message',
      getId: () => '$dm-ev-1',
      getSender: () => '@bob:example.com',
      getContent: () => ({ body: 'dm preview text' }),
      getTs: () => 1_700_000_000_000,
    };

    act(() => onTimeline!(fakeEvent, dmMockRoom));

    expect(result.current.dmLastMessages.get('@bob:example.com')).toEqual({
      eventId: '$dm-ev-1',
      content: 'dm preview text',
      ts: 1_700_000_000_000,
      sender: 'Bob',
    });
  });

  it('dmLastMessages are bootstrapped on PREPARED from SDK timelines', () => {
    mockClient.getRoom.mockReturnValue(null);

    const dmRoom = withNoTypingMembers({
      roomId: '!dm-bob:example.com',
      getMember: vi.fn(() => ({ rawDisplayName: 'Bob', name: 'Bob', getAvatarUrl: () => null })),
      getLiveTimeline: () => ({ getEvents: () => [
        fakeRoomMessage('$e1', '@bob:example.com', 'first', 1000),
        fakeRoomMessage('$e2', '@bob:example.com', 'last one', 2000),
      ]}),
    });
    mockClient.getRooms.mockReturnValue([dmRoom]);

    const credsWithDm: MatrixCredentials = {
      ...creds,
      dmRoomMap: { '@bob:example.com': '!dm-bob:example.com' },
    };
    const { result } = renderHook(() => useMatrixClient(credsWithDm), { wrapper });

    expect(result.current.dmLastMessages.size).toBe(0);

    const onSync = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'sync')?.[1] as
      | ((state: string) => void)
      | undefined;
    act(() => onSync!('PREPARED'));

    expect(result.current.dmLastMessages.get('@bob:example.com')).toEqual({
      eventId: '$e2',
      content: 'last one',
      ts: 2000,
      sender: 'Bob',
    });
  });

  it('adds reaction events to active channel messages without creating sidebar previews', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
    };
    const messageEvent = {
      getType: () => 'm.room.message',
      getId: () => '$message',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'react to me' }),
      getTs: () => 1000,
    };
    const reactionEvent = {
      getType: () => 'm.reaction',
      getId: () => '$reaction',
      getSender: () => '@bob:example.com',
      getContent: () => ({
        'm.relates_to': {
          rel_type: 'm.annotation',
          event_id: '$message',
          key: '👍',
        },
      }),
      getTs: () => 1001,
    };

    act(() => {
      onTimeline?.(messageEvent, mockRoom);
      onTimeline?.(reactionEvent, mockRoom);
    });

    expect(result.current.activeMessages[0]).toEqual(expect.objectContaining({
      id: '$message',
      reactions: { '👍': ['@bob:example.com'] },
    }));
    expect(result.current.lastMessages.get('42')).toEqual({
      eventId: '$message',
      content: 'react to me',
      ts: 1000,
      sender: 'Alice',
    });
  });

  it('aggregates reaction events when loading active channel timeline', () => {
    const fakeEvents = [
      fakeRoomMessage('$message', '@alice:example.com', 'loaded from timeline', 1000),
      {
        getType: () => 'm.reaction',
        getId: () => '$reaction',
        getSender: () => '@bob:example.com',
        getContent: () => ({
          'm.relates_to': {
            rel_type: 'm.annotation',
            event_id: '$message',
            key: '😂',
          },
        }),
        getTs: () => 1001,
      },
    ];
    const mockRoom = withNoTypingMembers({
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
      getLiveTimeline: () => ({ getEvents: () => fakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockRoom);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toEqual([
      expect.objectContaining({
        id: '$message',
        content: 'loaded from timeline',
        reactions: { '😂': ['@bob:example.com'] },
      }),
    ]);
  });

  it('removes a reaction from an active channel message when the reaction event is redacted', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
    };
    const messageEvent = {
      getType: () => 'm.room.message',
      getId: () => '$message',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'react then redact' }),
      getTs: () => 1000,
    };
    const reactionEvent = {
      getType: () => 'm.reaction',
      getId: () => '$reaction',
      getSender: () => '@bob:example.com',
      getContent: () => ({
        'm.relates_to': { rel_type: 'm.annotation', event_id: '$message', key: '👍' },
      }),
      getTs: () => 1001,
    };
    const redactionEvent = {
      getType: () => 'm.room.redaction',
      getId: () => '$redaction',
      getSender: () => '@bob:example.com',
      getContent: () => ({}),
      getTs: () => 1002,
      getRedacts: () => '$reaction',
    };

    act(() => {
      onTimeline?.(messageEvent, mockRoom);
      onTimeline?.(reactionEvent, mockRoom);
      onTimeline?.(redactionEvent, mockRoom);
    });

    expect(result.current.activeMessages[0].reactions).toBeUndefined();
  });

  it('sendReaction sends a Matrix reaction event and optimistically marks the current user', async () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
    };
    const messageEvent = {
      getType: () => 'm.room.message',
      getId: () => '$message',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'reactable' }),
      getTs: () => 1000,
    };
    act(() => onTimeline?.(messageEvent, mockRoom));

    await act(() => result.current.sendReaction('42', '$message', '👍'));

    expect(mockClient.sendEvent).toHaveBeenCalledWith('!room:example.com', 'm.reaction', {
      'm.relates_to': {
        rel_type: 'm.annotation',
        event_id: '$message',
        key: '👍',
      },
    });
    expect(result.current.activeMessages[0].reactions).toEqual({ '👍': ['@1:example.com'] });
  });

  it('removeReaction redacts the cached reaction event and optimistically removes the current user', async () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
    };
    const messageEvent = {
      getType: () => 'm.room.message',
      getId: () => '$message',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'reactable' }),
      getTs: () => 1000,
    };
    act(() => onTimeline?.(messageEvent, mockRoom));
    await act(() => result.current.sendReaction('42', '$message', '👍'));
    await act(() => result.current.removeReaction('42', '$message', '👍'));

    expect(mockClient.redactEvent).toHaveBeenCalledWith('!room:example.com', '$sent-event');
    expect(result.current.activeMessages[0].reactions).toBeUndefined();
  });

  it('applies the latest replacement event to an existing active channel message', () => {
    mockClient.getRoom.mockReturnValue(null);
    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    const onTimeline = mockClient.on.mock.calls.find((c: unknown[]) => c[0] === 'Room.timeline')?.[1] as
      | ((ev: unknown, r: unknown) => void)
      | undefined;
    const mockRoom = {
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
    };

    const originalEvent = {
      getType: () => 'm.room.message',
      getId: () => '$message',
      getSender: () => '@alice:example.com',
      getContent: () => ({ body: 'before', msgtype: 'm.text' }),
      getTs: () => 1000,
    };
    const replacementEvent = {
      getType: () => 'm.room.message',
      getId: () => '$replacement',
      getSender: () => '@alice:example.com',
      getContent: () => ({
        body: '* after',
        msgtype: 'm.text',
        'm.new_content': { body: 'after', msgtype: 'm.text' },
        'm.relates_to': { rel_type: 'm.replace', event_id: '$message' },
      }),
      getTs: () => 1001,
    };

    act(() => {
      onTimeline?.(originalEvent, mockRoom);
      onTimeline?.(replacementEvent, mockRoom);
    });

    expect(result.current.activeMessages).toHaveLength(1);
    expect(result.current.activeMessages[0]).toEqual(expect.objectContaining({
      id: '$message',
      content: 'after',
      edited: true,
    }));
  });

  it('applies bundled replacement content when rebuilding active messages from timeline', () => {
    const fakeEvents = [
      {
        getType: () => 'm.room.message',
        getId: () => '$message',
        getSender: () => '@alice:example.com',
        getContent: () => ({ body: 'before', msgtype: 'm.text' }),
        getUnsigned: () => ({
          'm.relations': {
            'm.replace': {
              event_id: '$replacement',
              origin_server_ts: 1001,
              sender: '@alice:example.com',
              content: {
                body: '* after',
                msgtype: 'm.text',
                'm.new_content': { body: 'after', msgtype: 'm.text' },
              },
            },
          },
        }),
        getTs: () => 1000,
        isRedacted: () => false,
      },
    ];
    const mockRoom = withNoTypingMembers({
      roomId: '!room:example.com',
      getMember: () => ({ rawDisplayName: 'Alice', name: 'Alice' }),
      getLiveTimeline: () => ({ getEvents: () => fakeEvents }),
    });
    mockClient.getRoom.mockReturnValue(mockRoom);

    const { result } = renderHook(() => useMatrixClient(creds), { wrapper });
    act(() => result.current.setActiveChannel('42'));

    expect(result.current.activeMessages).toEqual([
      expect.objectContaining({
        id: '$message',
        content: 'after',
        edited: true,
      }),
    ]);
  });
});
