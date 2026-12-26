import fs from 'node:fs';
import path from 'node:path';
import type { BuildState, GemCatalogEntry, ItemInfo, SupportGemOption } from '../../../shared/types.js';
import { atomicWriteFile } from './storage.js';

interface NdjsonItemEntry {
  name?: string;
  refName?: string;
  namespace?: string;
  icon?: string;
}

interface StoredIconOverrides {
  gems: Record<string, string>;
  items: Record<string, string>;
}

function isValidIconUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url) && !url.includes('%NOT_FOUND%');
}

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export class IconCatalogService {
  private readonly ndjsonPath: string;
  private readonly overridesPath: string;
  private loaded = false;

  private readonly gemIcons = new Map<string, string>();
  private readonly uniqueIcons = new Map<string, string>();
  private readonly baseIcons = new Map<string, string>();
  private readonly dynamicGems = new Map<string, string>();
  private readonly dynamicItems = new Map<string, string>();
  private saveQueue: Promise<void> = Promise.resolve();

  constructor(options: { ndjsonPath: string; dataDir: string }) {
    this.ndjsonPath = path.resolve(options.ndjsonPath);
    this.overridesPath = path.join(path.resolve(options.dataDir), 'poe-icons.json');
  }

  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    // 1. Load static Exiled-Exchange-2 items.ndjson (official web.poecdn.com URLs)
    if (fs.existsSync(this.ndjsonPath)) {
      try {
        const raw = fs.readFileSync(this.ndjsonPath, 'utf8');
        for (const line of raw.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let entry: NdjsonItemEntry;
          try {
            entry = JSON.parse(trimmed) as NdjsonItemEntry;
          } catch {
            continue;
          }
          if (!isValidIconUrl(entry.icon)) continue;
          const names = [entry.name, entry.refName].filter(
            (n): n is string => typeof n === 'string' && n.trim().length > 0,
          );
          if (names.length === 0) continue;

          const ns = (entry.namespace || '').toUpperCase();
          for (const rawName of names) {
            const key = normalizeKey(rawName);
            if (ns === 'GEM') {
              if (!this.gemIcons.has(key)) {
                this.gemIcons.set(key, entry.icon);
              }
              const strippedRoman = key.replace(/\s+(i|ii|iii|iv|v)$/i, '');
              if (strippedRoman !== key && !this.gemIcons.has(strippedRoman)) {
                this.gemIcons.set(strippedRoman, entry.icon);
              }
            } else if (ns === 'UNIQUE') {
              if (!this.uniqueIcons.has(key)) {
                this.uniqueIcons.set(key, entry.icon);
              }
            } else {
              if (!this.baseIcons.has(key)) {
                this.baseIcons.set(key, entry.icon);
              }
            }
          }
        }
      } catch {
        // Ignore unreadable ndjson gracefully
      }
    }

    // 2. Load dynamic icons captured from PoE OAuth character imports
    if (fs.existsSync(this.overridesPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.overridesPath, 'utf8')) as Partial<StoredIconOverrides>;
        if (parsed.gems && typeof parsed.gems === 'object') {
          for (const [k, v] of Object.entries(parsed.gems)) {
            if (isValidIconUrl(v)) this.dynamicGems.set(k, v);
          }
        }
        if (parsed.items && typeof parsed.items === 'object') {
          for (const [k, v] of Object.entries(parsed.items)) {
            if (isValidIconUrl(v)) this.dynamicItems.set(k, v);
          }
        }
      } catch {
        // Ignore corrupt overrides file
      }
    }
  }

  private persistOverrides(): void {
    const payload: StoredIconOverrides = {
      gems: Object.fromEntries(this.dynamicGems.entries()),
      items: Object.fromEntries(this.dynamicItems.entries()),
    };
    const json = JSON.stringify(payload, null, 2) + '\n';
    this.saveQueue = this.saveQueue.then(
      () => atomicWriteFile(this.overridesPath, json).catch(() => undefined),
      () => atomicWriteFile(this.overridesPath, json).catch(() => undefined),
    );
  }

  /**
   * Captures official GGG web.poecdn.com icon URLs from a PoE OAuth character payload.
   */
  ingestCharacterPayload(payload: Record<string, unknown>): void {
    this.ensureLoaded();
    const charObj = (
      payload.character && typeof payload.character === 'object' ? payload.character : payload
    ) as Record<string, unknown>;

    let changed = false;

    const recordItem = (obj: unknown): void => {
      if (!obj || typeof obj !== 'object') return;
      const rec = obj as Record<string, unknown>;
      if (isValidIconUrl(rec.icon)) {
        const names = [rec.name, rec.baseType, rec.typeLine].filter(
          (v): v is string => typeof v === 'string' && v.trim().length > 0,
        );
        for (const n of names) {
          const key = normalizeKey(n);
          if (this.dynamicItems.get(key) !== rec.icon) {
            this.dynamicItems.set(key, rec.icon);
            changed = true;
          }
        }
      }
      if (Array.isArray(rec.socketedItems)) {
        for (const sub of rec.socketedItems) {
          recordGemOrItem(sub);
        }
      }
    };

    const recordGemOrItem = (obj: unknown): void => {
      if (!obj || typeof obj !== 'object') return;
      const rec = obj as Record<string, unknown>;
      if (isValidIconUrl(rec.icon)) {
        const names = [rec.baseType, rec.typeLine, rec.name].filter(
          (v): v is string => typeof v === 'string' && v.trim().length > 0,
        );
        const isGem = Boolean(rec.support) || rec.frameType === 4 || rec.gem === true;
        for (const n of names) {
          const key = normalizeKey(n);
          const target = isGem ? this.dynamicGems : this.dynamicItems;
          if (target.get(key) !== rec.icon) {
            target.set(key, rec.icon);
            changed = true;
          }
        }
      }
      if (Array.isArray(rec.socketedItems)) {
        for (const sub of rec.socketedItems) {
          recordGemOrItem(sub);
        }
      }
    };

    if (Array.isArray(charObj.equipment)) {
      for (const item of charObj.equipment) recordItem(item);
    }
    if (Array.isArray(charObj.jewels)) {
      for (const item of charObj.jewels) recordItem(item);
    }
    if (Array.isArray(charObj.skills)) {
      for (const skill of charObj.skills) recordGemOrItem(skill);
    }

    if (changed) {
      this.persistOverrides();
    }
  }

  getGemIcon(name: string): string | undefined {
    this.ensureLoaded();
    const key = normalizeKey(name);
    if (!key) return undefined;

    const candidates = [
      key,
      key.replace(/\s+support$/i, ''),
      key.replace(/\s+(i|ii|iii|iv|v)$/i, ''),
      key.replace(/\s+support$/i, '').replace(/\s+(i|ii|iii|iv|v)$/i, ''),
    ];

    for (const c of candidates) {
      const hit = this.dynamicGems.get(c) ?? this.gemIcons.get(c);
      if (hit) return hit;
    }
    return undefined;
  }

  getItemIcon(item: Pick<ItemInfo, 'name' | 'baseName' | 'rarity'>): string | undefined {
    this.ensureLoaded();
    const nameKey = item.name ? normalizeKey(item.name) : '';
    const baseKey = item.baseName ? normalizeKey(item.baseName) : '';
    const namePrefix = nameKey.includes(',') ? normalizeKey(nameKey.split(',')[0]) : nameKey;

    if (item.rarity === 'UNIQUE' || item.rarity === 'RELIC') {
      const uniq =
        this.dynamicItems.get(namePrefix) ??
        this.uniqueIcons.get(namePrefix) ??
        this.dynamicItems.get(nameKey) ??
        this.uniqueIcons.get(nameKey);
      if (uniq) return uniq;
    }

    if (baseKey) {
      const base = this.dynamicItems.get(baseKey) ?? this.baseIcons.get(baseKey);
      if (base) return base;
    }

    if (namePrefix) {
      return (
        this.dynamicItems.get(namePrefix) ??
        this.baseIcons.get(namePrefix) ??
        this.uniqueIcons.get(namePrefix)
      );
    }

    return undefined;
  }

  enrichItem(item: ItemInfo): ItemInfo {
    this.ensureLoaded();
    if (item.iconUrl) return item;
    const iconUrl = this.getItemIcon(item);
    return iconUrl ? { ...item, iconUrl } : item;
  }

  enrichBuildState(state: BuildState): BuildState {
    this.ensureLoaded();
    const skillGroups = state.skillGroups.map((group) => ({
      ...group,
      gems: group.gems.map((gem) => {
        if (gem.iconUrl) return gem;
        const iconUrl = this.getGemIcon(gem.name);
        return iconUrl ? { ...gem, iconUrl } : gem;
      }),
    }));

    const equippedItems: Record<string, ItemInfo> = {};
    for (const [slot, item] of Object.entries(state.equippedItems)) {
      if (item.iconUrl) {
        equippedItems[slot] = item;
      } else {
        const iconUrl = this.getItemIcon(item);
        equippedItems[slot] = iconUrl ? { ...item, iconUrl } : item;
      }
    }

    const itemPool = state.itemPool.map((item) => {
      if (item.iconUrl) return item;
      const iconUrl = this.getItemIcon(item);
      return iconUrl ? { ...item, iconUrl } : item;
    });

    return {
      ...state,
      skillGroups,
      equippedItems,
      itemPool,
    };
  }

  enrichGemCatalog(entries: GemCatalogEntry[]): GemCatalogEntry[] {
    this.ensureLoaded();
    return entries;
  }

  enrichSupportOptions(options: SupportGemOption[]): SupportGemOption[] {
    this.ensureLoaded();
    return options.map((opt) => {
      if (opt.iconUrl) return opt;
      const iconUrl = this.getGemIcon(opt.name) ?? (opt.gemFamily ? this.getGemIcon(opt.gemFamily) : undefined);
      return iconUrl ? { ...opt, iconUrl } : opt;
    });
  }
}
