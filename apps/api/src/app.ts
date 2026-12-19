import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import type pg from 'pg';
import { fromNodeHeaders } from 'better-auth/node';
import { healthResponseSchema, meResponseSchema, toJsonSchema, updateMeSchema, type HealthResponse } from '@obh/shared';
import type { Auth } from './auth.ts';
import { withUser } from './db.ts';
import { loadMe } from './me.ts';
import { errorReply, registerOpenApi } from './openapi.ts';
import { installErrorHandler, parse, sendError } from './http.ts';
import { businessRoutes } from './routes/businesses.ts';
import { memberRoutes } from './routes/members.ts';
import { escalationRoutes } from './routes/escalations.ts';
import { dashboardRoutes } from './routes/dashboard.ts';
import { taskRoutes } from './routes/tasks.ts';
import { moneyRoutes } from './routes/money.ts';
import { documentRoutes } from './routes/documents.ts';
import { contactRoutes } from './routes/contacts.ts';
import { quickLogRoutes } from './routes/quick-logs.ts';
import { noteRoutes } from './routes/notes.ts';
import { pipelineRoutes } from './routes/pipelines.ts';
import { productRoutes } from './routes/products.ts';
import { shipmentRoutes } from './routes/shipments.ts';
import { unitRoutes } from './routes/units.ts';
import { accessRoutes } from './routes/access.ts';
import type { Storage } from './storage.ts';
import { createLiveHub, listenForNotifications, liveRoutes, type LiveHub } from './live.ts';
import { notificationRoutes } from './routes/notifications.ts';
import { telegramRoutes, type TelegramOptions } from './routes/telegram.ts';

export const API_VERSION = '0.1.0';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
  }
}

export { sendError };

export function buildApp(opts: {
  healthPool: pg.Pool;
  apiPool?: pg.Pool;
  /** Admin lookups across accounts (inviting by phone, reset checks). Member routes need it. */
  workerPool?: pg.Pool;
  auth?: Auth;
  logger?: boolean;
  /** Serve the OpenAPI reference at /api/docs; the value is the API's public base URL. */
  docsServerUrl?: string;
  /**
   * The web app's address when it is served from another origin (staging: the Cloudflare Worker
   * calls the Render API). Only this origin may call the API from a browser (Architecture §9
   * "strict CORS"); the sign-in token header is exposed so the web app can read it.
   */
  corsOrigin?: string;
  /** File storage for documents (R2, or SeaweedFS locally); without it uploads answer 500. */
  storage?: Storage | null;
  /** Signs upload tickets; the auth secret. */
  secret?: string;
  /** Live presence hub (one per API instance); tests may pass their own. */
  liveHub?: LiveHub;
  /** Listen for new notifications and push them live (default on). */
  liveNotifications?: boolean;
  /** Called for each new notification the listener hears of (Day 24: queue its Telegram delivery). */
  onNotification?: (id: string) => void;
  /** The Telegram bot (Day 24); null or absent: linking answers 503 and nothing goes to Telegram. */
  telegram?: TelegramOptions | null;
}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });
  const hub = opts.liveHub ?? createLiveHub();
  app.addHook('onClose', async () => hub.close());
  // The live connection (GET /api/v1/live): small messages only.
  app.register(websocket, { options: { maxPayload: 4096 } });

  // Route `response` schemas are there for the OpenAPI reference; replies are sent as plain JSON,
  // so the schemas never strip or reshape what a handler returns.
  app.setSerializerCompiler(() => (data) => JSON.stringify(data));
  // Likewise, request schemas are documentation: handlers validate input with the shared Zod schemas
  // (parse() in http.ts), so there is one set of rules and one error shape.
  app.setValidatorCompiler(() => () => true);
  installErrorHandler(app);

  if (opts.corsOrigin) {
    app.register(cors, {
      origin: [opts.corsOrigin],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['authorization', 'content-type', 'accept-language'],
      exposedHeaders: ['set-auth-token'],
      maxAge: 600,
    });
  }

  if (opts.docsServerUrl) registerOpenApi(app, opts.docsServerUrl);

  app.register(
    async (v1) => {
      // GET /api/v1/health — used by the uptime monitor (API_Documentation.md §12)
      v1.get(
        '/health',
        {
          schema: {
            tags: ['System'],
            summary: 'API and database health',
            security: [],
            response: {
              200: { description: 'API and database are up', ...toJsonSchema(healthResponseSchema) },
              503: { description: 'Database is down', ...toJsonSchema(healthResponseSchema) },
            },
          },
        },
        async (_req, reply) => {
        let db: HealthResponse['db'] = 'ok';
        try {
          await opts.healthPool.query('select 1');
        } catch {
          db = 'down';
        }
        const body: HealthResponse = { status: db === 'ok' ? 'ok' : 'degraded', db, version: API_VERSION };
        return reply.code(db === 'ok' ? 200 : 503).send(body);
        },
      );

      const { auth, apiPool } = opts;
      if (!auth || !apiPool) return;

      // Better Auth endpoints at /api/v1/auth/* (sign-in, sign-out, change-password, ...).
      v1.route({
        method: ['GET', 'POST'],
        url: '/auth/*',
        // Described by hand in openapi.ts (Better Auth owns these endpoints).
        schema: { hide: true },
        handler: async (req, reply) => {
          const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
          const response = await auth.handler(
            new Request(url, {
              method: req.method,
              headers: fromNodeHeaders(req.headers),
              body: req.method === 'GET' || req.body == null ? undefined : JSON.stringify(req.body),
            }),
          );
          reply.code(response.status);
          response.headers.forEach((value, key) => {
            if (key !== 'set-cookie') reply.header(key, value);
          });
          const cookies = response.headers.getSetCookie();
          if (cookies.length) reply.header('set-cookie', cookies);
          return reply.send(response.body ? await response.text() : null);
        },
      });

      // Every route below needs a signed-in user (bearer token from sign-in).
      const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
        if (!session) return sendError(reply, 401, 'UNAUTHENTICATED', 'Please sign in.');
        req.userId = session.user.id;
      };

      // GET /api/v1/me (API_Documentation.md §2)
      v1.get(
        '/me',
        {
          preHandler: requireUser,
          schema: {
            tags: ['Me'],
            summary: "Current user's profile and memberships",
            response: {
              200: { description: 'Profile, account and memberships', ...toJsonSchema(meResponseSchema) },
              401: errorReply('Not signed in'),
              404: errorReply('No profile for this login'),
            },
          },
        },
        async (req, reply) => {
        const me = await withUser(apiPool, req.userId!, (db) => loadMe(db, req.userId!));
        if (!me) return sendError(reply, 404, 'NOT_FOUND', 'No profile for this login.');
        return me;
        },
      );

      v1.patch(
        '/me',
        {
          preHandler: requireUser,
          schema: {
            tags: ['Me'],
            summary: 'Change your app language (also used for Telegram messages)',
            body: toJsonSchema(updateMeSchema, 'input'),
            response: { 200: { description: 'Profile, account and memberships', ...toJsonSchema(meResponseSchema) }, 400: errorReply('Not valid') },
          },
        },
        async (req, reply) => {
          const body = parse(updateMeSchema, req.body);
          const me = await withUser(apiPool, req.userId!, async (db) => {
            await db.query(`update profile set language = $2 where id = $1`, [req.userId, body.language]);
            return loadMe(db, req.userId!);
          });
          if (!me) return sendError(reply, 404, 'NOT_FOUND', 'No profile for this login.');
          return me;
        },
      );

      businessRoutes(v1, { apiPool, requireUser });
      escalationRoutes(v1, { apiPool, requireUser });
      dashboardRoutes(v1, { apiPool, requireUser });
      taskRoutes(v1, { apiPool, requireUser });
      moneyRoutes(v1, { apiPool, requireUser });
      contactRoutes(v1, { apiPool, requireUser });
      quickLogRoutes(v1, { apiPool, requireUser });
      noteRoutes(v1, { apiPool, requireUser });
      pipelineRoutes(v1, { apiPool, requireUser });
      productRoutes(v1, { apiPool, requireUser });
      shipmentRoutes(v1, { apiPool, requireUser, hub });
      unitRoutes(v1, { apiPool, requireUser, hub });
      liveRoutes(v1, { apiPool, auth, hub });
      notificationRoutes(v1, { apiPool, requireUser });
      telegramRoutes(v1, { apiPool, workerPool: opts.workerPool, telegram: opts.telegram ?? null, requireUser });
      // New notifications are pushed live to the person's open screens (Day 23).
      if (opts.liveNotifications !== false) {
        let stop: (() => Promise<void>) | undefined;
        app.addHook('onReady', async () => { stop = listenForNotifications(apiPool, hub, app.log, opts.onNotification); });
        app.addHook('onClose', async () => { await stop?.(); });
      }
      documentRoutes(v1, { apiPool, requireUser, storage: opts.storage ?? null, secret: opts.secret ?? '' });
      if (opts.workerPool) memberRoutes(v1, { apiPool, workerPool: opts.workerPool, auth, requireUser });
      if (opts.workerPool) accessRoutes(v1, { apiPool, workerPool: opts.workerPool, auth, requireUser, hub });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
