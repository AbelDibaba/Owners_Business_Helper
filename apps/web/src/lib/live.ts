import { useCallback, useEffect, useRef, useState } from 'react';
import { getToken } from './api.ts';

// The live connection to the API (API_Documentation.md §10 live paragraph; Architecture.md "Live
// updates"; PRD ACT-2, ACT-3). One WebSocket for the whole app. Since Day 23 it stays open on every
// signed-in screen so new notifications arrive at once; record pages also join their record. The
// session token goes in the first message, never in the address (agreed on Day 18). It reconnects
// on its own and joins its records again.

type Person = { userId: string; name: string | null };
type Message =
  | { type: 'ready' }
  | { type: 'presence'; record: string; editing: Person[] }
  | { type: 'changed'; record: string; by: { userId: string } }
  | { type: 'notification'; id: string }
  | { type: 'error'; code: string; record?: string };

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const liveUrl = () =>
  API_BASE
    ? `${API_BASE.replace(/^http/, 'ws')}/api/v1/live`
    : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/live`;

/** While someone keeps typing, "updating" is sent again at most this often (the server forgets after 2 minutes). */
const KEEP_EDITING_MS = 30_000;

const rooms = new Map<string, number>();        // record → how many screens use it
const editing = new Map<string, number>();      // record → when "updating" was last sent
const listeners = new Set<(m: Message) => void>();
const readyListeners = new Set<(ready: boolean) => void>();
let keepers = 0;                                // screens that want the connection open anyway (the bell)
const needed = () => rooms.size > 0 || keepers > 0;
const setReady = (v: boolean) => { ready = v; for (const l of readyListeners) l(v); };
let socket: WebSocket | null = null;
let ready = false;
let retryMs = 1_000;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const send = (m: object) => { if (ready && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); };

function connect() {
  const token = getToken();
  if (socket || !token) return;
  const ws = new WebSocket(liveUrl());
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
  ws.onmessage = (e) => {
    let m: Message;
    try { m = JSON.parse(String(e.data)); } catch { return; }
    if (m.type === 'ready') {
      setReady(true);
      retryMs = 1_000;
      for (const record of rooms.keys()) send({ type: 'join', record });
      for (const record of editing.keys()) send({ type: 'editing', record, on: true });
    }
    for (const l of listeners) l(m);
  };
  ws.onclose = () => {
    socket = null;
    setReady(false);
    if (!needed()) return;
    // Try again later; a bad token (sign-out) stops once the token is gone.
    retryTimer = setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 30_000);
  };
}

function join(record: string) {
  clearTimeout(idleTimer);
  rooms.set(record, (rooms.get(record) ?? 0) + 1);
  if (!socket) { clearTimeout(retryTimer); connect(); } else send({ type: 'join', record });
}

function leave(record: string) {
  const left = (rooms.get(record) ?? 1) - 1;
  if (left > 0) return void rooms.set(record, left);
  rooms.delete(record);
  editing.delete(record);
  send({ type: 'leave', record });
  // Closes the connection when no screen needs it for a while.
  if (!needed()) idleTimer = setTimeout(() => { if (!needed()) socket?.close(); }, 10_000);
}

function setEditing(record: string, on: boolean) {
  if (!rooms.has(record)) return;
  const last = editing.get(record);
  if (on) {
    if (last !== undefined && Date.now() - last < KEEP_EDITING_MS) return;
    editing.set(record, Date.now());
  } else {
    if (last === undefined) return;
    editing.delete(record);
  }
  send({ type: 'editing', record, on });
}

/** Closes the live connection (sign-out). */
export function closeLive() {
  clearTimeout(retryTimer);
  keepers = 0;
  rooms.clear();
  editing.clear();
  socket?.close();
}

/**
 * Presence on one record: who else is updating it now, a way to say "I am updating it", and a call
 * when someone else saved it (so the screen reloads).
 */
export function useLiveRecord(record: string, meId: string, onChanged: () => void) {
  const [others, setOthers] = useState<Person[]>([]);
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    const listener = (m: Message) => {
      if (m.type === 'presence' && m.record === record) setOthers(m.editing.filter((p) => p.userId !== meId));
      if (m.type === 'changed' && m.record === record && m.by.userId !== meId) changed.current();
    };
    listeners.add(listener);
    join(record);
    return () => {
      listeners.delete(listener);
      leave(record);
      setOthers([]);
    };
  }, [record, meId]);

  const updating = useCallback((on: boolean) => setEditing(record, on), [record]);
  return { others, updating };
}

/**
 * Keeps the live connection open while mounted and calls `onNotification` for each new notification
 * pushed by the server (API §10, Day 23). Returns whether the connection is up, so callers can fall
 * back to asking now and then while it is down.
 */
export function useLiveNotifications(onNotification: (id: string) => void) {
  const [up, setUp] = useState(ready);
  const cb = useRef(onNotification);
  cb.current = onNotification;

  useEffect(() => {
    const listener = (m: Message) => { if (m.type === 'notification') cb.current(m.id); };
    listeners.add(listener);
    readyListeners.add(setUp);
    keepers += 1;
    clearTimeout(idleTimer);
    if (!socket) { clearTimeout(retryTimer); connect(); }
    setUp(ready);
    return () => {
      listeners.delete(listener);
      readyListeners.delete(setUp);
      keepers = Math.max(0, keepers - 1);
      if (!needed()) idleTimer = setTimeout(() => { if (!needed()) socket?.close(); }, 10_000);
    };
  }, []);
  return up;
}
