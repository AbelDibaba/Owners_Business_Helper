import {
  meResponseSchema,
  type Business,
  type BusinessModule,
  type ChecklistItem,
  type CreateBusinessRequest,
  type CreateChecklistItemRequest,
  type CreateLocationRequest,
  type Location,
  type MeResponse,
  type Template,
  type UpdateBusinessRequest,
  type UpdateChecklistItemRequest,
  type UpdateLocationRequest,
  type TodayResponse,
  type MoneyTodayResponse,
  type FollowStatus,
  type FollowLevel,
  type Notification,
  type NotificationList,
  type NotificationPrefs,
  type TelegramLink,
  type UpdateNotificationPrefs,
  type BusinessCardsResponse,
  type CreateRoleRequest,
  type InviteMemberRequest,
  type InviteMemberResponse,
  type Member,
  type ResetPasswordResponse,
  type Role,
  type UpdateMemberRequest,
  type UpdateRoleRequest,
  type Activity,
  type CreateEscalationRequest,
  type DecisionRequest,
  type DecisionResponse,
  type Escalation,
  type EscalationListQuery,
  type UpdateEscalationRequest,
  type CompleteTaskRequest,
  type CreateTaskRequest,
  type Task,
  type TaskListQuery,
  type UpdateTaskRequest,
  type CreateListOptionRequest,
  type CreateMoneyEntryRequest,
  type ListOption,
  type MoneyEntry,
  type MoneyEntryListQuery,
  type UpdateListOptionRequest,
  type UpdateMoneyEntryRequest,
  type CompleteUploadRequest,
  type DocumentInfo,
  type DocumentListQuery,
  type DownloadUrlResponse,
  type UpdateDocumentRequest,
  type UploadUrlRequest,
  type UploadUrlResponse,
  type Contact,
  type ContactListQuery,
  type ContactSummary,
  type CreateContactRequest,
  type UpdateContactRequest,
  type ConvertQuickLogRequest,
  type ConvertQuickLogResponse,
  type CreateQuickLogRequest,
  type QuickLog,
  type QuickLogListQuery,
  type UpdateQuickLogRequest,
  type CreateNoteRequest,
  type Note,
  type NoteListQuery,
  type UpdateNoteRequest,
  type CreatePipelineRequest,
  type Pipeline,
  type ReplaceStagesRequest,
  type CreateProductRequest,
  type CreatePurchaseOrderRequest,
  type CreateShipmentRequest,
  type ChangePipelineRequest,
  type CorrectStageRequest,
  type Product,
  type PurchaseOrder,
  type PurchaseOrderListQuery,
  type RecordStageRequest,
  type RecordStageResponse,
  type Shipment,
  type ShipmentListQuery,
  type ShipmentSummary,
  type UpdateProductRequest,
  type UpdatePurchaseOrderRequest,
  type UpdateShipmentRequest,
  type UpdatePipelineRequest,
  type BulkUnitsRequest,
  type BulkUnitsResponse,
  type CreateUnitRequest,
  type MoveUnitRequest,
  type ReceiveOrderRequest,
  type ReceiveOrderResponse,
  type Unit,
  type UnitCounts,
  type UnitListQuery,
  type UnitSummary,
  type UpdateUnitRequest,
  type GiveAccessRequest,
  type GiveAccessResponse,
  type RecordAccess,
} from '@obh/shared';

// The session token from sign-in (Better Auth bearer plugin, API_Documentation.md §2).
const TOKEN_KEY = 'obh.session';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Where the API lives. Empty locally (Vite forwards /api to the local API); on staging the build
 * sets VITE_API_URL to the Render address, e.g. https://obh-api-staging.onrender.com.
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (init.body) headers.set('content-type', 'application/json');
  const res = await fetch(`${API_BASE}/api/v1${path}`, { ...init, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // API errors use { error: { code, message } }; Better Auth uses { code, message }.
    const err = body.error ?? body;
    if (res.status === 401 && path !== '/auth/sign-in/phone-number') clearToken();
    throw new ApiError(res.status, err.code ?? 'UNKNOWN', err.message ?? res.statusText, err.details ?? {});
  }
  return res;
}

export async function signIn(phoneNumber: string, password: string): Promise<void> {
  const res = await call('/auth/sign-in/phone-number', {
    method: 'POST',
    body: JSON.stringify({ phoneNumber, password }),
  });
  const token = res.headers.get('set-auth-token');
  if (!token) throw new ApiError(500, 'NO_TOKEN', 'Sign-in returned no session');
  setToken(token);
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await call('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword, revokeOtherSessions: true }),
  });
  // Revoking other sessions issues a new session for this device.
  const token = res.headers.get('set-auth-token') ?? (await res.json().catch(() => ({}))).token;
  if (token) setToken(token);
}

export async function signOut(): Promise<void> {
  try {
    await call('/auth/sign-out', { method: 'POST', body: '{}' });
  } finally {
    clearToken();
  }
}

export async function fetchMe(): Promise<MeResponse> {
  const res = await call('/me');
  return meResponseSchema.parse(await res.json());
}

// ---------------------------------------------------------------- JSON helpers

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await call(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return (await res.json()) as T;
}
const get = <T>(path: string) => send<T>('GET', path);
type List<T> = { data: T[]; nextCursor: string | null };

// ---------------------------------------------------------------- businesses (API_Documentation.md §4)

export const listTemplates = () => get<List<Template>>('/templates').then((r) => r.data);
export const listBusinesses = (includeArchived = false) =>
  get<List<Business>>(`/businesses${includeArchived ? '?includeArchived=true' : ''}`).then((r) => r.data);
export const createBusiness = (body: CreateBusinessRequest) => send<Business>('POST', '/businesses', body);
export const getBusiness = (id: string) => get<Business>(`/businesses/${id}`);
export const updateBusiness = (id: string, body: UpdateBusinessRequest) => send<Business>('PATCH', `/businesses/${id}`, body);
export const archiveBusiness = (id: string) => send<Business>('DELETE', `/businesses/${id}`);

export const getModules = (id: string) => get<List<BusinessModule>>(`/businesses/${id}/modules`).then((r) => r.data);
export const setModules = (id: string, modules: BusinessModule[]) =>
  send<List<BusinessModule>>('PUT', `/businesses/${id}/modules`, { modules }).then((r) => r.data);

export const listLocations = (id: string) => get<List<Location>>(`/businesses/${id}/locations`).then((r) => r.data);
export const createLocation = (id: string, body: CreateLocationRequest) => send<Location>('POST', `/businesses/${id}/locations`, body);
export const updateLocation = (id: string, locationId: string, body: UpdateLocationRequest) =>
  send<Location>('PATCH', `/businesses/${id}/locations/${locationId}`, body);
export const archiveLocation = (id: string, locationId: string) =>
  send<Location>('DELETE', `/businesses/${id}/locations/${locationId}`);

export const listChecklist = (id: string) => get<List<ChecklistItem>>(`/businesses/${id}/checklist`).then((r) => r.data);
export const createChecklistItem = (id: string, body: CreateChecklistItemRequest) =>
  send<ChecklistItem>('POST', `/businesses/${id}/checklist`, body);
export const updateChecklistItem = (id: string, itemId: string, body: UpdateChecklistItemRequest) =>
  send<ChecklistItem>('PATCH', `/businesses/${id}/checklist/${itemId}`, body);

// ---------------------------------------------------------------- roles and members (API_Documentation.md §5)

export const listRoles = () => get<List<Role>>('/roles').then((r) => r.data);
export const createRole = (body: CreateRoleRequest) => send<Role>('POST', '/roles', body);
export const updateRole = (roleId: string, body: UpdateRoleRequest) => send<Role>('PATCH', `/roles/${roleId}`, body);

export const listMembers = (businessId: string) => get<List<Member>>(`/businesses/${businessId}/members`).then((r) => r.data);
export const inviteMember = (businessId: string, body: InviteMemberRequest) =>
  send<InviteMemberResponse>('POST', `/businesses/${businessId}/members`, body);
export const updateMember = (businessId: string, membershipId: string, body: UpdateMemberRequest) =>
  send<Member>('PATCH', `/businesses/${businessId}/members/${membershipId}`, body);
export const removeMember = (businessId: string, membershipId: string) =>
  send<Member>('DELETE', `/businesses/${businessId}/members/${membershipId}`);
export const resetMemberPassword = (businessId: string, userId: string) =>
  send<ResetPasswordResponse>('POST', `/businesses/${businessId}/members/${userId}/reset-password`);

// ---------------------------------------------------------------- escalations and activity (API_Documentation.md §6, §10)

const qs = (q: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
export const listEscalations = (businessId: string, q: EscalationListQuery = {}) =>
  get<List<Escalation>>(`/businesses/${businessId}/escalations${qs(q)}`);
export const getEscalation = (businessId: string, id: string) => get<Escalation>(`/businesses/${businessId}/escalations/${id}`);
export const raiseEscalation = (businessId: string, body: CreateEscalationRequest) =>
  send<Escalation>('POST', `/businesses/${businessId}/escalations`, body);
export const updateEscalation = (businessId: string, id: string, body: UpdateEscalationRequest) =>
  send<Escalation>('PATCH', `/businesses/${businessId}/escalations/${id}`, body);
export const withdrawEscalation = (businessId: string, id: string) =>
  send<Escalation>('DELETE', `/businesses/${businessId}/escalations/${id}`);
export const decideEscalation = (businessId: string, id: string, body: DecisionRequest) =>
  send<DecisionResponse>('POST', `/businesses/${businessId}/escalations/${id}/decision`, body);
// ---------------------------------------------------------------- tasks (API_Documentation.md §6 "Tasks")
// `space` is a business id, or "general" for the owner's General space.

export const listTasks = (space: string, q: TaskListQuery = {}) =>
  get<List<Task>>(`/businesses/${space}/tasks${qs(q)}`);
export const getTask = (space: string, id: string) => get<Task>(`/businesses/${space}/tasks/${id}`);
export const createTask = (space: string, body: CreateTaskRequest) => send<Task>('POST', `/businesses/${space}/tasks`, body);
export const updateTask = (space: string, id: string, body: UpdateTaskRequest) =>
  send<Task>('PATCH', `/businesses/${space}/tasks/${id}`, body);
export const completeTask = (space: string, id: string, body: CompleteTaskRequest) =>
  send<Task>('POST', `/businesses/${space}/tasks/${id}/complete`, body);
export const archiveTask = (space: string, id: string) => send<Task>('DELETE', `/businesses/${space}/tasks/${id}`);

export const listActivity = (businessId: string, q: { recordType?: string; recordId?: string } = {}) =>
  get<List<Activity>>(`/businesses/${businessId}/activity${qs(q)}`).then((r) => r.data);

// ---------------------------------------------------------------- money (API_Documentation.md §6 "Money entries")

/** Every entry of the business for the query (all pages). */
export async function listMoneyEntries(businessId: string, q: MoneyEntryListQuery = {}) {
  const all: MoneyEntry[] = [];
  let cursor: string | undefined;
  do {
    const res = await get<List<MoneyEntry>>(`/businesses/${businessId}/money-entries${qs({ ...q, limit: 200, cursor } as Record<string, string | number | undefined>)}`);
    all.push(...res.data);
    cursor = res.nextCursor ?? undefined;
  } while (cursor);
  return all;
}
export const getMoneyEntry = (businessId: string, id: string) => get<MoneyEntry>(`/businesses/${businessId}/money-entries/${id}`);
export const createMoneyEntry = (businessId: string, body: CreateMoneyEntryRequest) =>
  send<MoneyEntry>('POST', `/businesses/${businessId}/money-entries`, body);
export const updateMoneyEntry = (businessId: string, id: string, body: UpdateMoneyEntryRequest) =>
  send<MoneyEntry>('PATCH', `/businesses/${businessId}/money-entries/${id}`, body);
export const archiveMoneyEntry = (businessId: string, id: string) =>
  send<MoneyEntry>('DELETE', `/businesses/${businessId}/money-entries/${id}`);

// ---------------------------------------------------------------- configurable lists (§4)

export const listOptions = (businessId: string, listKey: string, includeInactive = false) =>
  get<List<ListOption>>(`/businesses/${businessId}/lists/${listKey}${includeInactive ? '?includeInactive=true' : ''}`).then((r) => r.data);
export const createListOption = (businessId: string, listKey: string, body: CreateListOptionRequest) =>
  send<ListOption>('POST', `/businesses/${businessId}/lists/${listKey}`, body);
export const updateListOption = (businessId: string, listKey: string, id: string, body: UpdateListOptionRequest) =>
  send<ListOption>('PATCH', `/businesses/${businessId}/lists/${listKey}/${id}`, body);

// ---------------------------------------------------------------- documents (API_Documentation.md §6 "Documents (file upload)")

export const listDocuments = (businessId: string, q: DocumentListQuery = {}) =>
  get<List<DocumentInfo>>(`/businesses/${businessId}/documents${qs({ ...q, limit: 200 } as Record<string, string | number | undefined>)}`)
    .then((r) => r.data);
export const updateDocument = (businessId: string, id: string, body: UpdateDocumentRequest) =>
  send<DocumentInfo>('PATCH', `/businesses/${businessId}/documents/${id}`, body);
export const archiveDocument = (businessId: string, id: string) =>
  send<DocumentInfo>('DELETE', `/businesses/${businessId}/documents/${id}`);
export const documentLink = (businessId: string, id: string, inline = true) =>
  get<DownloadUrlResponse>(`/businesses/${businessId}/documents/${id}/download-url${inline ? '?inline=true' : ''}`);

/**
 * The three upload steps: ask for a link, send the file straight to storage, then complete.
 * `onProgress` gets 0..1 while the file is sent.
 */
export async function uploadDocument(
  businessId: string,
  target: Pick<UploadUrlRequest, 'recordType' | 'recordId'>,
  file: Blob,
  fileName: string,
  details: Omit<CompleteUploadRequest, 'uploadToken'> = {},
  onProgress?: (part: number) => void,
): Promise<DocumentInfo> {
  const up = await send<UploadUrlResponse>('POST', `/businesses/${businessId}/documents/upload-url`, {
    ...target, fileName, mimeType: file.type as UploadUrlRequest['mimeType'], sizeBytes: file.size,
  } satisfies UploadUrlRequest);
  // XMLHttpRequest rather than fetch: it reports upload progress on slow connections.
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', up.uploadUrl);
    xhr.setRequestHeader('content-type', file.type);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'The file could not be uploaded.')));
    xhr.onerror = () => reject(new ApiError(0, 'UPLOAD_FAILED', 'The file could not be uploaded. Check the connection.'));
    xhr.send(file);
  });
  return send<DocumentInfo>('POST', `/businesses/${businessId}/documents/${up.documentId}/complete`, {
    uploadToken: up.uploadToken, ...details,
  } satisfies CompleteUploadRequest);
}

// ---------------------------------------------------------------- contacts (API_Documentation.md §6 "Contacts")
// `space` is a business id, or "general" for the owner's General space.

/** Every contact for the query (all pages). */
export async function listContacts(space: string, q: ContactListQuery = {}) {
  const all: Contact[] = [];
  let cursor: string | undefined;
  do {
    const res = await get<List<Contact>>(`/businesses/${space}/contacts${qs({ ...q, limit: 200, cursor } as Record<string, string | number | undefined>)}`);
    all.push(...res.data);
    cursor = res.nextCursor ?? undefined;
  } while (cursor);
  return all;
}
export const getContact = (space: string, id: string) => get<Contact>(`/businesses/${space}/contacts/${id}`);
export const getContactSummary = (space: string, id: string) => get<ContactSummary>(`/businesses/${space}/contacts/${id}/summary`);
export const createContact = (space: string, body: CreateContactRequest) => send<Contact>('POST', `/businesses/${space}/contacts`, body);
export const updateContact = (space: string, id: string, body: UpdateContactRequest) =>
  send<Contact>('PATCH', `/businesses/${space}/contacts/${id}`, body);
export const archiveContact = (space: string, id: string) => send<Contact>('DELETE', `/businesses/${space}/contacts/${id}`);

// ---------------------------------------------------------------- quick log (API_Documentation.md §6 "Quick log")
// `space` is a business id, or "general" for the owner's General space.

export const listQuickLogs = (q: QuickLogListQuery = {}) =>
  get<List<QuickLog>>(`/quick-logs${qs({ ...q, limit: Number(q.limit ?? 100) } as Record<string, string | number | undefined>)}`);
export const getQuickLog = (space: string, id: string) => get<QuickLog>(`/businesses/${space}/quick-logs/${id}`);
export const createQuickLog = (space: string, body: CreateQuickLogRequest) => send<QuickLog>('POST', `/businesses/${space}/quick-logs`, body);
export const updateQuickLog = (space: string, id: string, body: UpdateQuickLogRequest) =>
  send<QuickLog>('PATCH', `/businesses/${space}/quick-logs/${id}`, body);
export const convertQuickLog = (space: string, id: string, body: ConvertQuickLogRequest) =>
  send<ConvertQuickLogResponse>('POST', `/businesses/${space}/quick-logs/${id}/convert`, body);

// ---------------------------------------------------------------- notes (API_Documentation.md §6 "Notes")
// `space` is a business id, or "general" for the owner's General space.

export const listNotes = (space: string, q: NoteListQuery = {}) =>
  get<List<Note>>(`/businesses/${space}/notes${qs({ ...q, limit: Number(q.limit ?? 200) } as Record<string, string | number | undefined>)}`);
export const createNote = (space: string, body: CreateNoteRequest) => send<Note>('POST', `/businesses/${space}/notes`, body);
export const updateNote = (space: string, id: string, body: UpdateNoteRequest) => send<Note>('PATCH', `/businesses/${space}/notes/${id}`, body);
export const archiveNote = (space: string, id: string) => send<Note>('DELETE', `/businesses/${space}/notes/${id}`);

// ---------------------------------------------------------------- pipelines (API_Documentation.md §7)

export const listPipelines = (businessId: string, includeArchived = false) =>
  get<List<Pipeline>>(`/businesses/${businessId}/pipelines${includeArchived ? '?includeArchived=true' : ''}`).then((r) => r.data);
export const createPipeline = (businessId: string, body: CreatePipelineRequest) =>
  send<Pipeline>('POST', `/businesses/${businessId}/pipelines`, body);
export const updatePipeline = (businessId: string, id: string, body: UpdatePipelineRequest) =>
  send<Pipeline>('PATCH', `/businesses/${businessId}/pipelines/${id}`, body);
export const replaceStages = (businessId: string, id: string, body: ReplaceStagesRequest) =>
  send<Pipeline>('PUT', `/businesses/${businessId}/pipelines/${id}/stages`, body);

// ---------------------------------------------------------------- models, orders, shipments (API_Documentation.md §7, §8)

export const listProducts = (businessId: string, includeArchived = false) =>
  get<List<Product>>(`/businesses/${businessId}/products${includeArchived ? '?includeArchived=true' : ''}`).then((r) => r.data);
export const createProduct = (businessId: string, body: CreateProductRequest) => send<Product>('POST', `/businesses/${businessId}/products`, body);
export const updateProduct = (businessId: string, id: string, body: UpdateProductRequest) =>
  send<Product>('PATCH', `/businesses/${businessId}/products/${id}`, body);

export const listPurchaseOrders = (businessId: string, q: PurchaseOrderListQuery = {}) =>
  get<List<PurchaseOrder>>(`/businesses/${businessId}/purchase-orders${qs({ ...q, limit: Number(q.limit ?? 200) } as Record<string, string | number | undefined>)}`);
export const getPurchaseOrder = (businessId: string, id: string) => get<PurchaseOrder>(`/businesses/${businessId}/purchase-orders/${id}`);
export const createPurchaseOrder = (businessId: string, body: CreatePurchaseOrderRequest) =>
  send<PurchaseOrder>('POST', `/businesses/${businessId}/purchase-orders`, body);
export const updatePurchaseOrder = (businessId: string, id: string, body: UpdatePurchaseOrderRequest) =>
  send<PurchaseOrder>('PATCH', `/businesses/${businessId}/purchase-orders/${id}`, body);

export const listShipments = (businessId: string, q: ShipmentListQuery = {}) =>
  get<List<ShipmentSummary>>(`/businesses/${businessId}/records${qs({ ...q, limit: Number(q.limit ?? 200) } as Record<string, string | number | undefined>)}`);
export const getShipment = (businessId: string, id: string) => get<Shipment>(`/businesses/${businessId}/records/${id}`);
export const createShipment = (businessId: string, body: CreateShipmentRequest) => send<Shipment>('POST', `/businesses/${businessId}/records`, body);
export const updateShipment = (businessId: string, id: string, body: UpdateShipmentRequest) =>
  send<Shipment>('PATCH', `/businesses/${businessId}/records/${id}`, body);
export const recordStage = (businessId: string, id: string, body: RecordStageRequest) =>
  send<RecordStageResponse>('POST', `/businesses/${businessId}/records/${id}/stage-events`, body);
export const confirmStage = (businessId: string, id: string, eventId: string) =>
  send<Shipment>('POST', `/businesses/${businessId}/records/${id}/stage-events/${eventId}/confirm`, {});
export const correctStage = (businessId: string, id: string, eventId: string, body: CorrectStageRequest) =>
  send<Shipment>('POST', `/businesses/${businessId}/records/${id}/stage-events/${eventId}/correct`, body);
export const cancelStage = (businessId: string, id: string, eventId: string) =>
  send<Shipment>('POST', `/businesses/${businessId}/records/${id}/stage-events/${eventId}/cancel`, {});
export const changePipeline = (businessId: string, id: string, body: ChangePipelineRequest) =>
  send<Shipment>('POST', `/businesses/${businessId}/records/${id}/change-pipeline`, body);

// Units (bajajs) and receiving an order into stock (API_Documentation.md §8; Day 19)
export const listUnits = (businessId: string, q: UnitListQuery = {}) =>
  get<List<UnitSummary>>(`/businesses/${businessId}/units${qs({ ...q, limit: Number(q.limit ?? 200) } as Record<string, string | number | undefined>)}`);
export const getUnitCounts = (businessId: string, locationId?: string | null) =>
  get<UnitCounts>(`/businesses/${businessId}/units/summary${locationId ? `?locationId=${locationId}` : ''}`);

// ---------------------------------------------------------------- owner dashboard (Day 21)
const dashQuery = (q: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  return p.size ? `?${p}` : '';
};
export const getToday = (q: { businessId?: string | null; locationId?: string | null }) =>
  get<TodayResponse>(`/dashboard/today${dashQuery(q)}`);
export const getBusinessCards = (q: { businessId?: string | null; locationId?: string | null }) =>
  get<BusinessCardsResponse>(`/dashboard/businesses${dashQuery(q)}`);
export const getMoneyToday = (q: { businessId?: string | null; locationId?: string | null; date?: string }) =>
  get<MoneyTodayResponse>(`/dashboard/money${dashQuery(q)}`);
export const getUnit = (businessId: string, id: string) => get<Unit>(`/businesses/${businessId}/units/${id}`);
export const createUnit = (businessId: string, body: CreateUnitRequest) => send<Unit>('POST', `/businesses/${businessId}/units`, body);
export const createUnits = (businessId: string, body: BulkUnitsRequest) => send<BulkUnitsResponse>('POST', `/businesses/${businessId}/units/bulk`, body);
export const updateUnit = (businessId: string, id: string, body: UpdateUnitRequest) =>
  send<Unit>('PATCH', `/businesses/${businessId}/units/${id}`, body);
export const moveUnit = (businessId: string, id: string, body: MoveUnitRequest) =>
  send<Unit>('POST', `/businesses/${businessId}/units/${id}/move`, body);
export const receiveOrder = (businessId: string, orderId: string, body: ReceiveOrderRequest) =>
  send<ReceiveOrderResponse>('POST', `/businesses/${businessId}/purchase-orders/${orderId}/receive`, body);

// Outside-party access to one shipment (API_Documentation.md §7 records/{id}/access; Day 20)
export const listAccess = (businessId: string, recordId: string) =>
  get<List<RecordAccess>>(`/businesses/${businessId}/records/${recordId}/access`).then((r) => r.data);
export const giveAccess = (businessId: string, recordId: string, body: GiveAccessRequest) =>
  send<GiveAccessResponse>('POST', `/businesses/${businessId}/records/${recordId}/access`, body);
export const removeAccess = (businessId: string, recordId: string, grantId: string) =>
  send<List<RecordAccess>>('DELETE', `/businesses/${businessId}/records/${recordId}/access/${grantId}`);

// ---------------------------------------------------------------- notifications and following (Day 23)
export const listNotifications = (q: { unread?: boolean; limit?: number; cursor?: string | null } = {}) => {
  const p = new URLSearchParams();
  if (q.unread) p.set('unread', 'true');
  if (q.limit) p.set('limit', String(q.limit));
  if (q.cursor) p.set('cursor', q.cursor);
  return get<NotificationList>(`/notifications${p.size ? `?${p}` : ''}`);
};
export const readNotification = (id: string) => send<Notification>('POST', `/notifications/${id}/read`);
export const readAllNotifications = () => send<{ updated: number; unreadCount: 0 }>('POST', '/notifications/read-all');
export const getFollow = (recordType: string, recordId: string) => get<FollowStatus>(`/followers/${recordType}/${recordId}`);
export const setFollow = (recordType: string, recordId: string, level: FollowLevel) =>
  send<FollowStatus>('PUT', `/followers/${recordType}/${recordId}`, { level });

// Day 24: Telegram and notification settings; the app language is saved to the profile.
export const updateMyLanguage = (language: 'am' | 'en') => send<MeResponse>('PATCH', '/me', { language });
export const getNotificationPrefs = () => get<NotificationPrefs>('/notification-preferences');
export const setNotificationPrefs = (body: UpdateNotificationPrefs) => send<NotificationPrefs>('PUT', '/notification-preferences', body);
export const createTelegramLink = () => send<TelegramLink>('POST', '/me/telegram-link');
export const disconnectTelegram = () => send<NotificationPrefs>('DELETE', '/me/telegram-link');
