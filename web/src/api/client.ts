import type {
  CalculationSelection,
  CompareItemResult,
  GemReference,
  GemCatalogEntry,
  ImportItemResult,
  ItemImportPreview,
  PassiveTreeData,
  Poe2DbEnrichment,
  PoeAuthStatus,
  PoeCharacterSummary,
  StoredBuildDetail,
  StoredBuildMeta,
  SupportGemOption,
  UpsertGemRequest,
} from '../../../shared/types';

export interface HealthResponse {
  ok: boolean;
  engineReady: boolean;
  treeVersion: string;
}

export interface PoeLoginStartResponse {
  authorizeUrl: string;
  port: number;
}

export interface BuildFileImportResponse extends StoredBuildDetail {
  warnings: string[];
}

export interface ExportXmlResponse {
  xml: string;
  filename: string;
}

export interface ExportCodeResponse {
  code: string;
}

export interface ExportBuildFileRequest {
  author?: string;
  description?: string;
  saveToGameDir?: boolean;
  targetPath?: string;
}

export interface ExportBuildFileResponse {
  json: string;
  filename: string;
  defaultDir: string;
  savedPath?: string;
}

export interface ImportItemResponse extends ImportItemResult {
  build: StoredBuildDetail;
}

export type Poe2DbKind = 'gem' | 'item' | 'passive';

export class ApiError extends Error {
  public readonly status: number;
  public readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

const API_BASE = '/api';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? `网络请求失败: ${err.message}` : '无法连接到后端服务器',
      0,
      err
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  let payload: unknown = null;

  if (isJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  } else {
    try {
      payload = await response.text();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    let message = `请求失败 (${response.status})`;
    if (payload && typeof payload === 'object') {
      const record = payload as Record<string, unknown>;
      if (typeof record.error === 'string' && record.error.trim()) {
        message = record.error;
      } else if (typeof record.message === 'string' && record.message.trim()) {
        message = record.message;
      }
    } else if (typeof payload === 'string' && payload.trim()) {
      message = payload.slice(0, 240);
    }
    throw new ApiError(message, response.status, payload);
  }

  return payload as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  // Health & Metadata
  health(): Promise<HealthResponse> {
    return request<HealthResponse>('/health');
  },

  getTree(): Promise<PassiveTreeData> {
    return request<PassiveTreeData>('/tree');
  },

  searchGems(
    query = '',
    limit = 50,
    opts?: { supportOnly?: boolean }
  ): Promise<GemCatalogEntry[]> {
    return request<GemCatalogEntry[]>(
      `/gems${buildQuery({ q: query, limit, supportOnly: opts?.supportOnly ? 'true' : undefined })}`
    );
  },

  lookupPoe2Db(kind: Poe2DbKind, name: string): Promise<Poe2DbEnrichment> {
    return request<Poe2DbEnrichment>(`/poe2db/lookup${buildQuery({ kind, name })}`);
  },

  batchLookupPoe2Db(
    items: Array<{ kind: Poe2DbKind; name: string }>
  ): Promise<Record<string, Poe2DbEnrichment>> {
    return request<Record<string, Poe2DbEnrichment>>('/poe2db/batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  previewItemImport(rawText: string): Promise<ItemImportPreview> {
    return request<ItemImportPreview>('/items/preview-import', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    });
  },

  // PoE Official OAuth & Characters
  auth: {
    status(): Promise<PoeAuthStatus> {
      return request<PoeAuthStatus>('/auth/poe/status');
    },

    login(): Promise<PoeLoginStartResponse> {
      return request<PoeLoginStartResponse>('/auth/poe/login', {
        method: 'POST',
      });
    },

    logout(): Promise<{ ok: true }> {
      return request<{ ok: true }>('/auth/poe/logout', {
        method: 'POST',
      });
    },

    refresh(): Promise<PoeAuthStatus> {
      return request<PoeAuthStatus>('/auth/poe/refresh', {
        method: 'POST',
      });
    },

    characters(realm = 'poe2'): Promise<{ characters: PoeCharacterSummary[] }> {
      return request<{ characters: PoeCharacterSummary[] }>(
        `/auth/poe/characters${buildQuery({ realm })}`
      );
    },

    importCharacter(params: {
      characterName: string;
      realm?: string;
      existingBuildId?: string;
    }): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>('/auth/poe/import', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },
  },

  // Builds / Character Library
  builds: {
    list(): Promise<{ builds: StoredBuildMeta[] }> {
      return request<{ builds: StoredBuildMeta[] }>('/builds');
    },

    create(params: {
      name?: string;
      classId?: number;
      level?: number;
    }): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>('/builds', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    get(id: string): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}`);
    },

    updateMeta(
      id: string,
      patch: { name?: string; notes?: string; tags?: string[] }
    ): Promise<StoredBuildMeta> {
      return request<StoredBuildMeta>(`/builds/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    },

    delete(id: string): Promise<{ ok: true }> {
      return request<{ ok: true }>(`/builds/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    duplicate(id: string): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/duplicate`, {
        method: 'POST',
      });
    },

    refreshPoe(id: string): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/refresh-poe`, {
        method: 'POST',
      });
    },

    // Imports
    importUrl(params: { url: string; name?: string }): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>('/builds/import/url', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    importCode(params: { code: string; name?: string }): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>('/builds/import/code', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    importBuildFile(params: {
      content: string;
      name?: string;
    }): Promise<BuildFileImportResponse> {
      return request<BuildFileImportResponse>('/builds/import/build-file', {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    // Exports
    exportXml(id: string): Promise<ExportXmlResponse> {
      return request<ExportXmlResponse>(`/builds/${encodeURIComponent(id)}/export/xml`);
    },

    exportCode(id: string): Promise<ExportCodeResponse> {
      return request<ExportCodeResponse>(`/builds/${encodeURIComponent(id)}/export/code`);
    },

    exportBuildFile(
      id: string,
      params: ExportBuildFileRequest = {}
    ): Promise<ExportBuildFileResponse> {
      return request<ExportBuildFileResponse>(
        `/builds/${encodeURIComponent(id)}/export/build-file`,
        {
          method: 'POST',
          body: JSON.stringify(params),
        }
      );
    },

    // Mutations & Recalculation
    setLevel(id: string, level: number): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/level`, {
        method: 'POST',
        body: JSON.stringify({ level }),
      });
    },

    setNotes(id: string, notes: string): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ notes }),
      });
    },

    setMainSkill(id: string, index: number): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/main-skill`, {
        method: 'POST',
        body: JSON.stringify({ index }),
      });
    },

    togglePassive(id: string, nodeId: number, allocMode?: number): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/passives/toggle`, {
        method: 'POST',
        body: JSON.stringify(allocMode !== undefined ? { nodeId, allocMode } : { nodeId }),
      });
    },

    toggleSkillGroup(
      id: string,
      index: number,
      enabled: boolean
    ): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(
        `/builds/${encodeURIComponent(id)}/skills/toggle-group`,
        {
          method: 'POST',
          body: JSON.stringify({ index, enabled }),
        }
      );
    },

    toggleGem(
      id: string,
      groupIndex: number,
      gemIndex: number,
      enabled: boolean
    ): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(
        `/builds/${encodeURIComponent(id)}/skills/toggle-gem`,
        {
          method: 'POST',
          body: JSON.stringify({ groupIndex, gemIndex, enabled }),
        }
      );
    },

    configureCalculation(id: string, selection: CalculationSelection): Promise<StoredBuildDetail> {
      return request(`/builds/${encodeURIComponent(id)}/calculation`, {
        method: 'POST', body: JSON.stringify(selection),
      });
    },

    removeGem(id: string, reference: GemReference): Promise<StoredBuildDetail> {
      return request(`/builds/${encodeURIComponent(id)}/skills/remove-gem`, {
        method: 'POST', body: JSON.stringify(reference),
      });
    },

    upsertGem(id: string, params: UpsertGemRequest): Promise<StoredBuildDetail> {
      return request(`/builds/${encodeURIComponent(id)}/skills/upsert-gem`, {
        method: 'POST', body: JSON.stringify(params),
      });
    },

    async getSupportOptions(
      id: string,
      groupIndex: number,
      gemIndex?: number
    ): Promise<SupportGemOption[]> {
      const res = await request<{ options: SupportGemOption[] }>(
        `/builds/${encodeURIComponent(id)}/skills/support-options`,
        {
          method: 'POST',
          body: JSON.stringify({ groupIndex, ...(gemIndex !== undefined ? { gemIndex } : {}) }),
        }
      );
      return res.options;
    },

    addSocketGroup(id: string, pasteText: string): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/skills/add`, {
        method: 'POST',
        body: JSON.stringify({ pasteText }),
      });
    },

    importItem(
      id: string,
      params: { rawText: string; slotName?: string; equip?: boolean }
    ): Promise<ImportItemResponse> {
      return request<ImportItemResponse>(`/builds/${encodeURIComponent(id)}/items/import`, {
        method: 'POST',
        body: JSON.stringify(params),
      });
    },

    compareItem(
      id: string,
      itemId: number,
      slotName?: string
    ): Promise<CompareItemResult> {
      return request<CompareItemResult>(
        `/builds/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/compare`,
        {
          method: 'POST',
          body: JSON.stringify(slotName ? { slotName } : {}),
        }
      );
    },

    equipItem(
      id: string,
      itemId: number,
      slotName?: string
    ): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(`/builds/${encodeURIComponent(id)}/items/equip`, {
        method: 'POST',
        body: JSON.stringify({ itemId, slotName }),
      });
    },

    removeItem(id: string, itemId: number): Promise<StoredBuildDetail> {
      return request<StoredBuildDetail>(
        `/builds/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,
        {
          method: 'DELETE',
        }
      );
    },
  },
};

export default api;
