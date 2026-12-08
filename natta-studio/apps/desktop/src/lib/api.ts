import { connectionErrorMessage, serverReachable } from './net-error';
import { outdatedServerMessage, type PortraitAiTask, type ServerHealth } from '@natta/shared';
import type {
  TextRegionInfo,
  VectorizeOutput,
  VectorizeParams,
  AssetInfo,
  AssetKind,
  LoginResponse,
  ProjectSummary,
  PublicUser,
  RevisionSummary,
  DesignDocument,
  AiDesignRequest,
  AiUsageSummary,
  ImageProcessOp,
} from '@natta/shared';

const LS_URL = 'natta.serverUrl';
const LS_TOKEN = 'natta.token';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export interface AiDesignVariant {
  title: string;
  concept: string;
  document: DesignDocument;
  warnings: string[];
  restoredTexts: number;
}

export interface AiStatus {
  /** AI จัดเลย์เอาต์ (Claude หรือ GPT) — เซิร์ฟเวอร์รุ่นเก่าส่งมาแค่ claude */
  layout?: { configured: boolean; provider?: 'anthropic' | 'openai'; model?: string };
  claude: { configured: boolean; model?: string };
  imageProvider: { configured: boolean; name?: string; model?: string };
  usage: AiUsageSummary;
}

export interface TemplateList {
  categories: Array<{ id: string; label: string }>;
  builtin: Array<{ id: string; name: string; category: string; description: string }>;
  custom: Array<{ id: string; name: string; category: string; description: string; hasThumbnail: boolean; createdBy: string }>;
}

/** เซิร์ฟเวอร์เริ่มต้น: กำหนดตอน build ด้วย VITE_DEFAULT_SERVER_URL (เช่น Render) ไม่งั้นใช้เครื่องนี้ */
function defaultServerUrl(): string {
  const v = (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined)?.trim();
  if (!v) return 'http://localhost:8787';
  return (/^https?:\/\//.test(v) ? v : `https://${v}`).replace(/\/+$/, '');
}

/** ตัวเชื่อมต่อ Backend — ไม่มี API Key ใด ๆ อยู่ฝั่งนี้ ใช้แค่ token ของผู้ใช้ */
class ApiClient {
  baseUrl = localStorage.getItem(LS_URL) ?? defaultServerUrl();
  token = localStorage.getItem(LS_TOKEN) ?? '';
  onUnauthorized: (() => void) | null = null;

  setBaseUrl(url: string) {
    this.healthCache = null;
    this.baseUrl = url.replace(/\/+$/, '');
    localStorage.setItem(LS_URL, this.baseUrl);
  }

  setToken(t: string) {
    this.token = t;
    if (t) localStorage.setItem(LS_TOKEN, t);
    else localStorage.removeItem(LS_TOKEN);
  }

  get loggedIn() {
    return !!this.token;
  }

  private async raw(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api${path}`, { ...init, headers });
    } catch {
      const origin = typeof location !== 'undefined' ? location.origin : null;
      throw new ApiError(0, connectionErrorMessage(this.baseUrl, await serverReachable(this.baseUrl), origin));
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (res.status === 401 && path !== '/auth/login') {
        this.setToken('');
        this.onUnauthorized?.();
      }
      if (res.status === 404 && path !== '/health') {
        // route ไม่มีบนเซิร์ฟเวอร์ → ส่วนใหญ่เพราะหน้าจอใหม่กว่าเซิร์ฟเวอร์ API (ยังไม่ได้ Deploy)
        const outdated = await this.outdatedMessage();
        if (outdated) throw new ApiError(404, outdated, 'server_outdated');
      }
      throw new ApiError(res.status, body.error ?? `เซิร์ฟเวอร์ตอบกลับ ${res.status}`, body.code);
    }
    return res;
  }

  private healthCache: { at: number; value: ServerHealth | null } | null = null;

  /** สถานะเซิร์ฟเวอร์ (เก็บไว้ 60 วินาที) — null ถ้าติดต่อไม่ได้ */
  async serverHealth(force = false): Promise<ServerHealth | null> {
    if (!force && this.healthCache && Date.now() - this.healthCache.at < 60_000) return this.healthCache.value;
    let value: ServerHealth | null = null;
    try {
      const res = await fetch(`${this.baseUrl}/api/health`, { cache: 'no-store' });
      value = (await res.json()) as ServerHealth;
    } catch {
      value = null;
    }
    this.healthCache = { at: Date.now(), value };
    return value;
  }

  /** ข้อความเตือนเมื่อเซิร์ฟเวอร์เก่ากว่าหน้าจอ (null = ปกติหรือติดต่อไม่ได้) */
  async outdatedMessage(force = false): Promise<string | null> {
    const h = await this.serverHealth(force);
    return h ? outdatedServerMessage(h) : null;
  }

  private async json<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await this.raw(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return res.json() as Promise<T>;
  }

  /** Feature Flags ของโมดูล (ไม่ต้องเข้าสู่ระบบ) */
  features() {
    return this.json<{ disabledModules: string[] }>('/features');
  }

  health() {
    return this.json<ServerHealth>('/health');
  }

  async login(username: string, password: string): Promise<LoginResponse> {
    const r = await this.json<LoginResponse>('/auth/login', 'POST', { username, password });
    this.setToken(r.token);
    return r;
  }

  me() {
    return this.json<{ user: PublicUser }>('/auth/me');
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.json('/auth/change-password', 'POST', { currentPassword, newPassword });
  }

  listUsers() {
    return this.json<{ users: PublicUser[] }>('/users');
  }

  createUser(u: { username: string; displayName: string; password: string; role: 'admin' | 'employee' }) {
    return this.json<{ user: PublicUser }>('/users', 'POST', u);
  }

  updateUser(id: number, patch: Partial<{ displayName: string; role: 'admin' | 'employee'; active: boolean; password: string }>) {
    return this.json<{ user: PublicUser }>(`/users/${id}`, 'PATCH', patch);
  }

  // ----- assets -----
  async uploadAsset(file: File, kind: AssetKind | 'icc', name?: string): Promise<AssetInfo & { fontWarning?: string }> {
    const fd = new FormData();
    fd.append('kind', kind);
    if (name) fd.append('name', name);
    fd.append('file', file);
    const res = await this.raw('/assets', { method: 'POST', body: fd });
    return ((await res.json()) as { asset: AssetInfo & { fontWarning?: string } }).asset;
  }

  async listAssets(kind?: string): Promise<AssetInfo[]> {
    return (await this.json<{ assets: AssetInfo[] }>(`/assets${kind ? `?kind=${kind}` : ''}`)).assets;
  }

  async fetchAssetBlob(id: string): Promise<Blob> {
    const res = await this.raw(`/assets/${encodeURIComponent(id)}/file`);
    return res.blob();
  }

  async fetchAssetThumb(id: string): Promise<string> {
    const res = await this.raw(`/assets/${encodeURIComponent(id)}/thumb`);
    return URL.createObjectURL(await res.blob());
  }

  async getAsset(id: string) {
    return (await this.json<{ asset: AssetInfo & { fontWeight?: number; fontStyle?: string } }>(`/assets/${encodeURIComponent(id)}`)).asset;
  }

  deleteAsset(id: string) {
    return this.json(`/assets/${encodeURIComponent(id)}`, 'DELETE');
  }

  // ----- projects -----
  async listProjects(q = '', status = ''): Promise<ProjectSummary[]> {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (status) p.set('status', status);
    return (await this.json<{ projects: ProjectSummary[] }>(`/projects?${p}`)).projects;
  }

  createProject(body: { name: string; customerName: string; status?: string; note?: string; document: DesignDocument; thumbnail?: string | null }) {
    return this.json<{ id: string; jobNo: string }>('/projects', 'POST', body);
  }

  getProject(id: string) {
    return this.json<{ project: { id: string; jobNo: string; name: string; customerName: string; status: string; note: string; document: DesignDocument; updatedAt: string } }>(`/projects/${id}`);
  }

  updateProject(id: string, body: Record<string, unknown>) {
    return this.json<{ ok: boolean; revision: boolean; updatedAt: string }>(`/projects/${id}`, 'PUT', body);
  }

  duplicateProject(id: string) {
    return this.json<{ id: string; jobNo: string }>(`/projects/${id}/duplicate`, 'POST');
  }

  deleteProject(id: string) {
    return this.json(`/projects/${id}`, 'DELETE');
  }

  async projectThumb(id: string): Promise<string> {
    const res = await this.raw(`/projects/${id}/thumbnail`);
    return URL.createObjectURL(await res.blob());
  }

  async listRevisions(id: string): Promise<RevisionSummary[]> {
    return (await this.json<{ revisions: RevisionSummary[] }>(`/projects/${id}/revisions`)).revisions;
  }

  async getRevision(id: string, rev: number): Promise<DesignDocument> {
    return (await this.json<{ document: DesignDocument }>(`/projects/${id}/revisions/${rev}`)).document;
  }

  // ----- templates -----
  listTemplates() {
    return this.json<TemplateList>('/templates');
  }

  async getTemplate(id: string): Promise<{ id: string; name: string; category: string; document: DesignDocument }> {
    return (await this.json<{ template: { id: string; name: string; category: string; document: DesignDocument } }>(`/templates/${id}`)).template;
  }

  saveTemplate(body: { name: string; category: string; description: string; document: DesignDocument; thumbnail?: string | null }) {
    return this.json<{ id: string }>('/templates', 'POST', body);
  }

  async templateThumb(id: string): Promise<string> {
    const res = await this.raw(`/templates/${id}/thumbnail`);
    return URL.createObjectURL(await res.blob());
  }

  deleteTemplate(id: string) {
    return this.json(`/templates/${id}`, 'DELETE');
  }

  // ----- ตั้งค่า AI (ผู้ดูแล) — เซิร์ฟเวอร์ไม่ส่ง Key ค่าเต็มกลับมา -----
  aiSettings() {
    return this.json<AiSettings>('/admin/ai-settings');
  }

  saveAiSettings(body: { keys?: Partial<Record<AiKeyName, string | null>>; imageProvider?: string; layoutProvider?: string }) {
    return this.json<AiSettings>('/admin/ai-settings', 'PUT', body);
  }

  testAiKey(name: AiKeyName, key?: string) {
    return this.json<{ ok: boolean; message: string }>('/admin/ai-settings/test', 'POST', { name, key });
  }

  // ----- AI -----
  aiStatus() {
    return this.json<AiStatus>('/ai/status');
  }

  /** แต่งภาพบุคคลด้วย AI (เปลี่ยนชุด/ลงสี/ตัดสิ่งของ) — ใบหน้าเป็นพิกเซลเดิมเสมอ ต้องยืนยันส่งรูปทุกครั้ง */
  aiPortrait(body: { assetId: string; task: PortraitAiTask; outfitId?: string; outfitAssetId?: string; extra?: string; subject?: string; sendPhotosToAi: boolean }) {
    return this.json<{ asset: AssetInfo; notes: string[] }>('/ai/portrait', 'POST', body);
  }

  aiDesign(req: AiDesignRequest) {
    return this.json<{ variants: AiDesignVariant[]; usage: { costUsd: number; model: string } }>('/ai/design', 'POST', req);
  }

  aiEdit(document: DesignDocument, selectedIds: string[], instruction: string) {
    return this.json<{ document: DesignDocument; summary: string; warnings: string[] }>('/ai/edit', 'POST', { document, selectedIds, instruction });
  }

  async aiBackground(prompt: string, widthMm: number, heightMm: number): Promise<AssetInfo> {
    return (await this.json<{ asset: AssetInfo }>('/ai/background', 'POST', { prompt, widthMm, heightMm })).asset;
  }

  async aiImageEdit(body: { assetId: string; mode: 'inpaint' | 'outpaint'; prompt: string; mask?: string; extend?: { top: number; right: number; bottom: number; left: number }; preserveOriginal: boolean }): Promise<AssetInfo> {
    return (await this.json<{ asset: AssetInfo }>('/ai/image-edit', 'POST', body)).asset;
  }

  /** ออกแบบป้ายเป็นภาพสมจริงด้วย Image Provider ของร้าน (ใช้เครดิต) */
  aiSignDesign(body: { prompt: string; widthMm: number; heightMm: number; referenceAssetIds: string[]; sendReferences: boolean }) {
    return this.json<{ asset: AssetInfo; referencesSent: number }>('/ai/sign-design', 'POST', body);
  }

  /** ให้ AI ลบตัวอักษรออกจากภาพ (ได้ฉากหลังขนาดเท่าเดิม) */
  async aiRemoveText(assetId: string): Promise<AssetInfo> {
    return (await this.json<{ asset: AssetInfo }>('/ai/remove-text', 'POST', { assetId })).asset;
  }

  /** ให้ AI ปรับภาพของเลเยอร์ตามคำสั่ง (ภาพใหม่ขนาดเท่าเดิม) */
  async aiLayerEdit(body: { assetId: string; prompt: string; preserveOriginal: boolean; kind: 'background' | 'element' }): Promise<AssetInfo> {
    return (await this.json<{ asset: AssetInfo }>('/ai/layer-edit', 'POST', body)).asset;
  }

  async imageText(assetId: string, rect?: { x: number; y: number; width: number; height: number }): Promise<TextRegionInfo[]> {
    return (await this.json<{ regions: TextRegionInfo[] }>('/image/text', 'POST', { assetId, rect })).regions;
  }

  async vectorize(assetId: string, opts: VectorizeParams): Promise<VectorizeOutput> {
    return this.json<VectorizeOutput>('/image/vectorize', 'POST', { assetId, ...opts });
  }

  async processImage(assetId: string, ops: ImageProcessOp[], name?: string): Promise<AssetInfo> {
    return (await this.json<{ asset: AssetInfo }>('/image/process', 'POST', { assetId, ops, name })).asset;
  }

  /** ส่งชิ้นภาพให้เซิร์ฟเวอร์ประกอบและเข้ารหัส (โหมดเว็บ) */
  async exportOnServer(meta: Record<string, unknown>, tiles: Array<{ field: string; blob: Blob }>): Promise<Blob> {
    const fd = new FormData();
    fd.append('meta', JSON.stringify(meta));
    for (const t of tiles) fd.append(t.field, t.blob, `${t.field}.png`);
    const res = await this.raw('/print/export', { method: 'POST', body: fd });
    return res.blob();
  }
}

export const api = new ApiClient();

export type AiKeyName = 'openai' | 'gemini' | 'anthropic';
export interface AiKeyInfo {
  source: 'app' | 'env' | 'none';
  hint?: string;
  updatedAt?: string;
  envAlsoSet?: boolean;
  envName?: string;
  unreadable: boolean;
}
export interface AiSettings {
  keys: Record<AiKeyName, AiKeyInfo>;
  choice: { imageProvider: string; layoutProvider: string };
  effective: { imageProvider: string; layoutProvider: string };
  active: { layout: { provider: string; model: string } | null; image: { name: string; model: string } | null };
  models: { openaiImage: string; openaiLayout: string; geminiImage: string; claude: string };
  limits: { dailyUsd: number; monthlyUsd: number; perUserDailyUsd: number };
}
