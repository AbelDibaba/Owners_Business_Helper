// Live connection: who is updating a record now, and "it changed, reload" (PRD ACT-2;
// Architecture.md "Live updates", presence kept in memory on the one API instance;
// API_Documentation.md §10 live paragraph). Agreed on Day 18:
//   * the session token comes as the first message (never in the address); no token within 5 s,
//     or a bad one, closes the connection;
//   * a person counts as "updating" from starting a form on the record until saving, leaving, or
//     2 minutes without activity; merely viewing shows nothing;
//   * after a save the API tells everyone on that record to reload (`changed`).
// Day 23: every signed-in screen keeps the connection open; a new notification (PostgreSQL NOTIFY on
// channel `obh_notification`, see `listenForNotifications`) is pushed to that person as
// `{ type: "notification", id }`.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { WebSocket } from 'ws';
import type { Auth } from './auth.ts';
import { withUser } from './db.ts';

const AUTH_TIMEOUT_MS = 5_000;
export const EDITING_IDLE_MS = 2 * 60_000;
const MAX_ROOMS = 10;
const ROOM = /^pipeline_record:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Conn = {
  socket: WebSocket;
  userId: string | null;
  name: string | null;
  rooms: Set<string>;
  /** Room → last time this person showed activity while editing. */
  editing: Map<string, number>;
};

export type LiveHub = ReturnType<typeof createLiveHub>;

export function createLiveHub(opts: { now?: () => number; idleMs?: number } = {}) {
  const now = opts.now ?? Date.now;
  const idleMs = opts.idleMs ?? EDITING_IDLE_MS;
  const rooms = new Map<string, Set<Conn>>();
  /** Signed-in connections per person (one person may have several screens open). */
  const people = new Map<string, Set<Conn>>();
  const send = (c: Conn, msg: object) => {
    if (c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify(msg));
  };

  function presence(room: string) {
    const members = rooms.get(room);
    if (!members) return;
    const seen = new Map<string, { userId: string; name: string | null }>();
    for (const c of members) {
      if (c.userId && c.editing.has(room)) seen.set(c.userId, { userId: c.userId, name: c.name });
    }
    const editing = [...seen.values()];
    for (const c of members) send(c, { type: 'presence', record: room, editing });
  }

  function leave(c: Conn, room: string) {
    c.rooms.delete(room);
    c.editing.delete(room);
    const members = rooms.get(room);
    if (!members) return;
    members.delete(c);
    if (members.size === 0) rooms.delete(room);
    else presence(room);
  }

  /** Drops "updating" for people idle longer than the limit. */
  const sweep = () => {
    const cutoff = now() - idleMs;
    for (const [room, members] of rooms) {
      let changed = false;
      for (const c of members) {
        const at = c.editing.get(room);
        if (at !== undefined && at < cutoff) { c.editing.delete(room); changed = true; }
      }
      if (changed) presence(room);
    }
  };
  const timer = setInterval(sweep, 15_000);
  timer.unref();

  return {
    connect(socket: WebSocket): Conn {
      return { socket, userId: null, name: null, rooms: new Set(), editing: new Map() };
    },
    join(c: Conn, room: string) {
      if (c.rooms.has(room)) return presence(room);
      if (c.rooms.size >= MAX_ROOMS) return send(c, { type: 'error', code: 'too_many_records' });
      c.rooms.add(room);
      rooms.set(room, (rooms.get(room) ?? new Set()).add(c));
      presence(room);
    },
    leave,
    editing(c: Conn, room: string, on: boolean) {
      if (!c.rooms.has(room)) return;
      const was = c.editing.has(room);
      if (on) c.editing.set(room, now()); else c.editing.delete(room);
      if (was !== on) presence(room);
    },
    /** Called once the connection's token is checked. */
    signedIn(c: Conn) {
      if (c.userId) people.set(c.userId, (people.get(c.userId) ?? new Set()).add(c));
    },
    disconnect(c: Conn) {
      for (const room of [...c.rooms]) leave(c, room);
      const mine = c.userId ? people.get(c.userId) : undefined;
      if (mine) { mine.delete(c); if (mine.size === 0) people.delete(c.userId!); }
    },
    /** Sends a message to every open screen of one person. */
    toUser(userId: string, msg: object) {
      for (const c of people.get(userId) ?? []) send(c, msg);
    },
    /** Tells everyone on the record that it was saved, so they reload. */
    changed(room: string, by: { userId: string }) {
      for (const c of rooms.get(room) ?? []) send(c, { type: 'changed', record: room, by });
    },
    sweep,
    close() { clearInterval(timer); },
  };
}

export function liveRoutes(v1: FastifyInstance, opts: { apiPool: pg.Pool; auth: Auth; hub: LiveHub }) {
  const { apiPool, auth, hub } = opts;

  v1.get('/live', { websocket: true, schema: { hide: true } }, (socket: WebSocket) => {
    const conn = hub.connect(socket);
    const close = (code: number, reason: string) => socket.close(code, reason);
    const authTimer = setTimeout(() => { if (!conn.userId) close(4401, 'auth required'); }, AUTH_TIMEOUT_MS);
    // Messages are handled one at a time, so "join" never runs before "auth" has finished.
    let queue = Promise.resolve();

    socket.on('message', (raw) => {
      queue = queue.then(async () => {
        let msg: any;
        try { msg = JSON.parse(String(raw)); } catch { return; }
        if (!msg || typeof msg.type !== 'string') return;

        if (!conn.userId) {
          if (msg.type !== 'auth' || typeof msg.token !== 'string' || msg.token.length > 512) return close(4401, 'auth required');
          const session = await auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${msg.token}` }) }).catch(() => null);
          if (!session) return close(4401, 'bad token');
          conn.userId = session.user.id;
          conn.name = await withUser(apiPool, conn.userId, async (db) =>
            (await db.query(`select full_name from profile where id = $1`, [conn.userId])).rows[0]?.full_name ?? null);
          clearTimeout(authTimer);
          hub.signedIn(conn);
          return void socket.send(JSON.stringify({ type: 'ready' }));
        }

        const room = typeof msg.record === 'string' && ROOM.test(msg.record) ? msg.record as string : null;
        if (!room) return;
        if (msg.type === 'join') {
          // Only records the person can see (row-level rules: members, or an outside party's grant).
          const id = room.slice(room.indexOf(':') + 1);
          const visible = await withUser(apiPool, conn.userId, async (db) =>
            (await db.query(`select 1 from pipeline_record where id = $1`, [id])).rowCount === 1);
          if (!visible) return void socket.send(JSON.stringify({ type: 'error', code: 'not_found', record: room }));
          hub.join(conn, room);
        } else if (msg.type === 'leave') hub.leave(conn, room);
        else if (msg.type === 'editing') hub.editing(conn, room, msg.on === true);
      }).catch(() => close(1011, 'error'));
    });
    socket.on('close', () => { clearTimeout(authTimer); hub.disconnect(conn); });
  });
}

/**
 * Listens for new notifications (`pg_notify('obh_notification', {id, user_id})`, sent by a trigger
 * once the saving transaction commits) and pushes each to the person's open screens. Reconnects after
 * a lost connection. Returns a function that stops listening.
 */
export function listenForNotifications(
  pool: pg.Pool,
  hub: LiveHub,
  log?: { warn: (o: object, m: string) => void },
  /** Also called for each new notification (Day 24: queue its Telegram delivery). */
  onNotification?: (id: string) => void,
) {
  let client: pg.PoolClient | null = null;
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const start = async () => {
    try {
      const c = await pool.connect();
      if (stopped) return c.release();
      client = c;
      c.on('notification', (m) => {
        if (m.channel !== 'obh_notification' || !m.payload) return;
        try {
          const { id, user_id: userId } = JSON.parse(m.payload) as { id: string; user_id: string };
          hub.toUser(userId, { type: 'notification', id });
          onNotification?.(id);
        } catch { /* not ours */ }
      });
      c.on('error', (err) => {
        log?.warn({ err }, 'notification listener lost its connection');
        c.release(err);
        client = null;
        if (!stopped) retry = setTimeout(start, 5_000);
      });
      await c.query('listen obh_notification');
    } catch (err) {
      log?.warn({ err }, 'notification listener could not connect');
      if (!stopped) retry = setTimeout(start, 5_000);
    }
  };
  void start();
  return async () => {
    stopped = true;
    clearTimeout(retry);
    if (client) {
      const c = client;
      client = null;
      await c.query('unlisten *').catch(() => {});
      c.release();
    }
  };
}
