import type { FastifyInstance } from 'fastify';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { errorResponseSchema, toJsonSchema } from '@obh/shared';

/**
 * OpenAPI reference (Architecture: "@fastify/swagger + Swagger UI (OpenAPI 3.1)").
 * Swagger UI at /api/docs, raw file at /api/docs/json — import that URL into Postman.
 * Only switched on where API_DOCS_ENABLED=true (local and staging, not production).
 */

/** JSON schema of the shared error shape, for route `response` entries. */
export const errorSchema = toJsonSchema(errorResponseSchema);

/** A route response entry that returns the shared error shape. */
export const errorReply = (description: string) => ({ description, ...errorSchema });

/**
 * Better Auth serves these itself through the /auth/* catch-all, so they are written here by hand.
 * Only the ones the app uses are listed (API_Documentation.md §2).
 */
const authPaths = {
  '/api/v1/auth/sign-in/phone-number': {
    post: {
      tags: ['Auth'],
      summary: 'Sign in with phone and password',
      description:
        'Returns the session token in the `set-auth-token` response header (and as `token` in the body). ' +
        'Send it on later calls as `Authorization: Bearer <token>`.',
      security: [],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['phoneNumber', 'password'],
              properties: {
                phoneNumber: { type: 'string', example: '+251911000001' },
                password: { type: 'string', minLength: 8, example: 'owner-dev-pass' },
                rememberMe: { type: 'boolean' },
              },
            },
          },
        },
      },
      responses: {
        '200': {
          description: 'Signed in',
          headers: { 'set-auth-token': { schema: { type: 'string' }, description: 'Session token' } },
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { token: { type: 'string' }, user: { type: 'object' } },
              },
            },
          },
        },
        '401': { description: 'Wrong phone number or password (Better Auth error format)' },
      },
    },
  },
  '/api/v1/auth/change-password': {
    post: {
      tags: ['Auth'],
      summary: 'Change own password',
      description:
        'Clears `mustChangePassword`. With `revokeOtherSessions: true` a new token is returned in `set-auth-token`.',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['currentPassword', 'newPassword'],
              properties: {
                currentPassword: { type: 'string' },
                newPassword: { type: 'string', minLength: 8 },
                revokeOtherSessions: { type: 'boolean', default: true },
              },
            },
          },
        },
      },
      responses: {
        '200': { description: 'Password changed' },
        '400': { description: 'Current password wrong or new password too short (Better Auth error format)' },
        '401': { description: 'Not signed in' },
      },
    },
  },
  '/api/v1/auth/get-session': {
    get: {
      tags: ['Auth'],
      summary: 'Current session',
      responses: { '200': { description: 'The session and user, or null when not signed in' } },
    },
  },
  '/api/v1/auth/sign-out': {
    post: {
      tags: ['Auth'],
      summary: 'Sign out (ends this session)',
      requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
      responses: { '200': { description: 'Signed out' } },
    },
  },
};

export function registerOpenApi(app: FastifyInstance, serverUrl: string) {
  app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Owner Business Helper API',
        version: '0.1.0',
        description:
          'Sign in with POST /api/v1/auth/sign-in/phone-number, copy the `set-auth-token` header, ' +
          'then use it as the Bearer token for every other call.',
      },
      servers: [{ url: serverUrl }],
      tags: [
        { name: 'Auth', description: 'Login and sessions (Better Auth)' },
        { name: 'Me', description: 'The signed-in user' },
        { name: 'Businesses', description: 'Businesses, templates, modules, locations and setup checklist' },
        { name: 'Members', description: 'People in a business: invites, roles, money visibility, password resets' },
        { name: 'Roles', description: 'Standard and custom roles and their permissions' },
        { name: 'Escalations', description: 'Items needing the owner: raise, inbox, decisions' },
        { name: 'Tasks', description: 'Work to do: create, assign, due dates, complete (business or General)' },
        { name: 'Money', description: 'Money in and out per business; duplicate check' },
        { name: 'Contacts', description: 'Suppliers, agents, transporters, dealers, shops; phone duplicate check; money with a contact' },
        { name: 'Documents', description: 'Photos and PDFs on any record: signed upload and download links, expiry dates' },
        { name: 'Quick log', description: 'Anything that does not fit a form yet; turn it into a task, money entry or escalation' },
        { name: 'Notes', description: 'Notes and decisions on a record or a business; they follow their record' },
        { name: 'Pipelines', description: 'Staged flows (EV shipments, local orders, ...): pipelines and their stages' },
        { name: 'Pipeline records', description: 'Shipments and other records moving through a pipeline, and their stage entries' },
        { name: 'Purchase orders', description: 'Orders to suppliers, local assemblers or plants, with lines' },
        { name: 'Products', description: 'Bajaj models, spare parts and drink products' },
        { name: 'Activity', description: 'Who did what, and when' },
        { name: 'System', description: 'Health and monitoring' },
      ],
      components: {
        securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
        schemas: { Error: errorSchema },
      },
      security: [{ bearerAuth: [] }],
    },
    transformObject: (doc) => {
      if (!('openapiObject' in doc)) return doc.swaggerObject;
      const { openapiObject } = doc;
      return { ...openapiObject, paths: { ...authPaths, ...openapiObject.paths } } as typeof openapiObject;
    },
  });
  app.register(swaggerUi, { routePrefix: '/api/docs' });
}
