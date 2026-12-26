import type { BuildChangeEvent, BuildState, StoredBuildDetail } from '../../../shared/types.js';
import type { BuildMutationResult, IPobClient } from '../engine/pobClient.js';
import { HttpError } from '../httpError.js';
import type { PoeAuthService } from '../services/poeAuth.js';
import { buildStatsPreview, type BuildStorage, type StoredBuildRecord } from '../services/storage.js';
import type { TranslatorService } from '../services/translator.js';
import type { IconCatalogService } from '../services/iconCatalog.js';
import type { ChineseItemImporter } from '../services/chineseItemImporter.js';
import type { BuildEventBus } from '../services/eventBus.js';

export class BuildSession {
  activeBuildId: string | null = null;
  private lock: Promise<void> = Promise.resolve();

  constructor(
    readonly pobClient: IPobClient,
    readonly storage: BuildStorage,
    readonly poeAuth: PoeAuthService,
    readonly translator?: TranslatorService,
    readonly iconCatalog?: IconCatalogService,
    readonly chineseItemImporter?: ChineseItemImporter,
    readonly eventBus?: BuildEventBus,
  ) {}

  notifyChange(action: BuildChangeEvent['action'], buildId?: string): void {
    this.eventBus?.emit(action, buildId);
  }

  convertImportItemText(rawText: string) {
    if (!this.chineseItemImporter) {
      return {
        wasChinese: false,
        englishText: rawText,
        baseRecognized: true,
        untranslatedLines: [] as string[],
        lines: [],
      };
    }
    return this.chineseItemImporter.convert(rawText);
  }

  enrichState(state: BuildState): BuildState {
    let out = this.translator ? this.translator.enrichBuildState(state) : state;
    out = this.iconCatalog ? this.iconCatalog.enrichBuildState(out) : out;
    return out;
  }

  withLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * Ensures the build with `id` is stored and loaded into the active PoB worker.
   * Must be called inside `withLock`.
   */
  async ensureActiveBuild(id: string): Promise<{ record: StoredBuildRecord; loaded?: BuildMutationResult }> {
    const record = await this.storage.get(id);
    if (!record) {
      throw new HttpError(404, `Build "${id}" not found`);
    }

    if (this.activeBuildId !== id) {
      const loaded = await this.pobClient.loadXml({ xml: record.xml, name: record.meta.name });
      this.activeBuildId = id;
      return { record, loaded };
    }

    return { record };
  }

  /**
   * Applies a mutation to the currently active build (loading it first if needed)
   * and persists updated XML + meta back to storage.
   */
  async mutateBuild(
    id: string,
    mutate: () => Promise<BuildMutationResult>,
  ): Promise<StoredBuildDetail> {
    const detail = await this.withLock(async () => {
      await this.ensureActiveBuild(id);
      const result = await mutate();
      const updated = await this.storage.updateXml(id, result.xml, {
        className: result.state.className,
        ascendClassName: result.state.ascendClassName,
        level: result.state.level,
        ...(typeof result.state.notes === 'string' ? { notes: result.state.notes } : {}),
        statsPreview: buildStatsPreview(result.state),
      });
      this.activeBuildId = updated.meta.id;
      return {
        meta: updated.meta,
        state: this.enrichState(result.state),
        xml: updated.xml,
      };
    });
    this.notifyChange('updated', detail.meta.id);
    return detail;
  }

  /**
   * Atomically replaces a build's XML (e.g. after external headless Lua sandbox simulation),
   * validating and recalculating through the warm PoB worker, updating index metadata,
   * and broadcasting a live SSE update to connected browsers.
   */
  async replaceBuildXml(id: string, xml: string, customName?: string): Promise<StoredBuildDetail> {
    const trimmed = xml.trim();
    if (!trimmed.startsWith('<')) {
      throw new HttpError(400, 'xml must be a valid PoB XML string');
    }
    const detail = await this.withLock(async () => {
      const existing = await this.storage.get(id);
      if (!existing) {
        throw new HttpError(404, `Build "${id}" not found`);
      }
      const nextName = customName?.trim() || existing.meta.name;
      const loaded = await this.pobClient.loadXml({ xml: trimmed, name: nextName });
      const updated = await this.storage.updateXml(id, loaded.xml, {
        name: nextName,
        className: loaded.state.className,
        ascendClassName: loaded.state.ascendClassName,
        level: loaded.state.level,
        ...(typeof loaded.state.notes === 'string' ? { notes: loaded.state.notes } : {}),
        statsPreview: buildStatsPreview(loaded.state),
      });
      this.activeBuildId = updated.meta.id;
      return {
        meta: updated.meta,
        state: this.enrichState(loaded.state),
        xml: updated.xml,
      };
    });
    this.notifyChange('updated', detail.meta.id);
    return detail;
  }

  /**
   * Imports a character from official PoE OAuth API and creates or refreshes a stored build.
   */
  async importPoeCharacter(options: {
    characterName: string;
    realm?: string;
    existingBuildId?: string;
  }): Promise<StoredBuildDetail> {
    const characterName = options.characterName.trim();
    if (!characterName) {
      throw new HttpError(400, 'characterName is required');
    }
    const realm = options.realm?.trim() || 'poe2';

    const payload = await this.poeAuth.fetchCharacter(characterName, realm);
    this.iconCatalog?.ingestCharacterPayload(payload);
    const status = await this.poeAuth.getStatus();
    const charObj = (payload.character && typeof payload.character === 'object'
      ? payload.character
      : payload) as Record<string, unknown>;
    const league = typeof charObj.league === 'string' ? charObj.league : undefined;
    const rawJson = JSON.stringify(payload);

    return this.withLock(async () => {
      let existing: StoredBuildRecord | null = null;
      if (options.existingBuildId) {
        existing = await this.storage.get(options.existingBuildId);
        if (!existing) {
          throw new HttpError(404, `Build "${options.existingBuildId}" not found`);
        }
      }

      const displayName = existing?.meta.name || characterName;
      const imported = await this.pobClient.importCharacterJson({
        json: rawJson,
        name: displayName,
      });

      const source = {
        type: 'poe_oauth' as const,
        ...(status.accountName ? { accountName: status.accountName } : {}),
        characterName,
        realm,
        ...(league ? { league } : {}),
        importedAt: new Date().toISOString(),
      };

      const saved = existing
        ? await this.storage.updateXml(existing.meta.id, imported.xml, {
            className: imported.state.className,
            ascendClassName: imported.state.ascendClassName,
            level: imported.state.level,
            source,
            statsPreview: buildStatsPreview(imported.state),
          })
        : await this.storage.create(
            {
              name: characterName,
              className: imported.state.className,
              ascendClassName: imported.state.ascendClassName,
              level: imported.state.level,
              source,
              statsPreview: buildStatsPreview(imported.state),
            },
            imported.xml,
          );

      this.activeBuildId = saved.meta.id;
      const detail = {
        meta: saved.meta,
        state: this.enrichState(imported.state),
        xml: saved.xml,
      };
      this.notifyChange(existing ? 'updated' : 'created', saved.meta.id);
      return detail;
    });
  }
}
