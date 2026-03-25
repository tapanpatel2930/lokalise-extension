import * as vscode from 'vscode';

const API_BASE = 'https://api.lokalise.com/api2';

export class LokaliseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LokaliseConfigError';
  }
}

export class LokaliseApiError extends Error {
  readonly status: number;
  readonly body?: string;

  constructor(message: string, status: number, body?: string) {
    super(message);
    this.name = 'LokaliseApiError';
    this.status = status;
    this.body = body;
  }
}

export interface LokaliseTranslationRow {
  translation_id: number;
  language_iso: string;
  translation: string;
}

export interface LokaliseKey {
  key_id: number;
  key_name: string | Record<string, string>;
  translations?: LokaliseTranslationRow[];
  is_plural?: boolean;
}

export interface ProjectLanguage {
  lang_id: number;
  lang_iso: string;
  lang_name: string;
}

interface ListKeysResponse {
  keys: LokaliseKey[];
  has_more?: boolean;
  next_cursor?: string;
}

interface ListLanguagesResponse {
  languages: ProjectLanguage[];
}

interface CreateKeysResponse {
  keys: LokaliseKey[];
  errors?: unknown[];
}

interface UpdateTranslationResponse {
  translation_id?: number;
  project_id?: string;
  key_id?: number;
  language_iso?: string;
  translation?: string;
}

export function keyNameToString(keyName: LokaliseKey['key_name']): string {
  if (typeof keyName === 'string') {
    return keyName;
  }
  if (keyName && typeof keyName === 'object') {
    const web = (keyName as Record<string, string>).web;
    if (typeof web === 'string') {
      return web;
    }
    const first = Object.values(keyName).find((v) => typeof v === 'string');
    if (first) {
      return first;
    }
  }
  return '';
}

interface CacheEntry {
  key: LokaliseKey | null;
  expires: number;
}

export class LokaliseClient {
  private readonly cache = new Map<string, CacheEntry>();
  private getToken: () => Thenable<string | undefined>;
  private getWorkspaceConfig: () => vscode.WorkspaceConfiguration;

  constructor(deps: {
    getToken: () => Thenable<string | undefined>;
    getWorkspaceConfig: () => vscode.WorkspaceConfiguration;
  }) {
    this.getToken = deps.getToken;
    this.getWorkspaceConfig = deps.getWorkspaceConfig;
  }

  private getTtlMs(): number {
    const n = this.getWorkspaceConfig().get<number>('cacheTtlMs', 60_000);
    return typeof n === 'number' && n >= 0 ? n : 0;
  }

  private cacheKey(filterKey: string): string {
    const c = this.getWorkspaceConfig();
    const projectId = (c.get<string>('projectId') ?? '').trim();
    const branch = (c.get<string>('branch') ?? '').trim();
    return `${projectId}\n${branch}\n${filterKey}`;
  }

  invalidateKeyCache(filterKey: string): void {
    this.cache.delete(this.cacheKey(filterKey));
  }

  private projectRefForKeys(): string {
    const c = this.getWorkspaceConfig();
    const projectId = (c.get<string>('projectId') ?? '').trim();
    if (!projectId) {
      throw new LokaliseConfigError('Set lokalise.projectId in settings.');
    }
    const branch = (c.get<string>('branch') ?? '').trim();
    return branch ? `${projectId}:${branch}` : projectId;
  }

  /** Languages endpoint uses project id only (no branch segment in Lokalise docs). */
  private projectIdOnly(): string {
    const c = this.getWorkspaceConfig();
    const projectId = (c.get<string>('projectId') ?? '').trim();
    if (!projectId) {
      throw new LokaliseConfigError('Set lokalise.projectId in settings.');
    }
    return projectId;
  }

  private defaultPlatforms(): string[] {
    const c = this.getWorkspaceConfig();
    const p = c.get<string[]>('defaultPlatforms');
    if (Array.isArray(p) && p.length > 0) {
      return p.filter((x) => typeof x === 'string' && x.length > 0);
    }
    return ['web'];
  }

  private async authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
    const token = await this.getToken();
    if (!token?.trim()) {
      throw new LokaliseConfigError('Set your API token: run “Lokalise: Set API Token”.');
    }
    const url = `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
    const headers = new Headers(init?.headers);
    headers.set('X-Api-Token', token.trim());
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, { ...init, headers });
  }

  private async parseError(res: Response): Promise<string> {
    const text = await res.text();
    try {
      const j = JSON.parse(text) as { error?: { message?: string }; message?: string };
      if (j.error?.message) {
        return j.error.message;
      }
      if (typeof j.message === 'string') {
        return j.message;
      }
    } catch {
      /* ignore */
    }
    return text || res.statusText;
  }

  async listKeysPage(params: {
    filter_keys?: string;
    include_translations: 0 | 1;
    limit?: number;
    cursor?: string;
  }): Promise<ListKeysResponse> {
    const ref = this.projectRefForKeys();
    const q = new URLSearchParams();
    if (params.filter_keys !== undefined) {
      q.set('filter_keys', params.filter_keys);
    }
    q.set('include_translations', String(params.include_translations));
    q.set('limit', String(params.limit ?? 5000));
    if (params.cursor) {
      q.set('cursor', params.cursor);
    }
    const path = `/projects/${ref}/keys?${q.toString()}`;
    const res = await this.authorizedFetch(path);
    if (!res.ok) {
      throw new LokaliseApiError(await this.parseError(res), res.status);
    }
    return (await res.json()) as ListKeysResponse;
  }

  /**
   * Resolves a key by exact filter_keys match, following cursor pages until found or exhausted.
   */
  async findKeyByName(keyName: string): Promise<LokaliseKey | null> {
    const trimmed = keyName.trim();
    if (!trimmed) {
      return null;
    }
    const ttl = this.getTtlMs();
    const ck = this.cacheKey(trimmed);
    if (ttl > 0) {
      const hit = this.cache.get(ck);
      if (hit && hit.expires > Date.now()) {
        return hit.key;
      }
    }

    let cursor: string | undefined;
    for (;;) {
      const page = await this.listKeysPage({
        filter_keys: trimmed,
        include_translations: 1,
        limit: 5000,
        cursor,
      });
      for (const k of page.keys ?? []) {
        if (keyNameToString(k.key_name) === trimmed) {
          if (ttl > 0) {
            this.cache.set(ck, { key: k, expires: Date.now() + ttl });
          }
          return k;
        }
      }
      if (page.has_more && page.next_cursor) {
        cursor = page.next_cursor;
        continue;
      }
      break;
    }

    if (ttl > 0) {
      this.cache.set(ck, { key: null, expires: Date.now() + ttl });
    }
    return null;
  }

  async listProjectLanguages(): Promise<ProjectLanguage[]> {
    const id = this.projectIdOnly();
    const res = await this.authorizedFetch(`/projects/${id}/languages`);
    if (!res.ok) {
      throw new LokaliseApiError(await this.parseError(res), res.status);
    }
    const body = (await res.json()) as ListLanguagesResponse;
    return body.languages ?? [];
  }

  async createKey(keyName: string, translations: { language_iso: string; translation: string }[]): Promise<LokaliseKey> {
    const ref = this.projectRefForKeys();
    const payload = {
      keys: [
        {
          key_name: keyName,
          platforms: this.defaultPlatforms(),
          translations,
        },
      ],
    };
    const res = await this.authorizedFetch(`/projects/${ref}/keys`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new LokaliseApiError(await this.parseError(res), res.status);
    }
    const body = (await res.json()) as CreateKeysResponse;
    const key = body.keys?.[0];
    if (!key) {
      throw new LokaliseApiError('Create key succeeded but no key was returned.', res.status);
    }
    return key;
  }

  async updateTranslation(translationId: number, translation: string): Promise<void> {
    const ref = this.projectRefForKeys();
    const res = await this.authorizedFetch(`/projects/${ref}/translations/${translationId}`, {
      method: 'PUT',
      body: JSON.stringify({ translation }),
    });
    if (!res.ok) {
      throw new LokaliseApiError(await this.parseError(res), res.status);
    }
    await res.json().catch(() => ({} as UpdateTranslationResponse));
  }
}
