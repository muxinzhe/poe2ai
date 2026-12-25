import { cleanGameText, translationKey } from '../../../shared/localization.js';

const TOKENS = /([+-]?)\{(\d+)\}|[+-]?\d+(?:\.\d+)?/g;
const NUMBER = '[+-]?\\d+(?:\\.\\d+)?';
const UNSIGNED = '\\d+(?:\\.\\d+)?';
const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const skeleton = (text: string) => text.replace(TOKENS, '#');
// CSV variants with game links often differ only in CJK/number spacing.
export const translationOutputKey = (text: string) => text.replace(/(?<=[\u3400-\u9fff\d%}])\s+|\s+(?=[\u3400-\u9fff\d%{])/g, '');
const outputKey = translationOutputKey;

type NamedCandidate = {
  parts: string[];
  indices: number[];
  target: string;
  specificity: number;
};

type Candidate = {
  pattern: RegExp;
  indices: number[];
  target: string;
  specificity: number;
};

/** Indexed full-string matching. Literal numbers and repeated arguments are constraints,
 * not interchangeable values. Ambiguous best matches fall back to the source text. */
export class TranslationIndex {
  private exact = new Map<string, { priority: number; values: Set<string> }>();
  private templates = new Map<string, Candidate[]>();
  private cache = new Map<string, string | undefined>();
  private named = new Map<string, NamedCandidate[]>();
  readonly rejected: Array<{ source: string; reason: string }> = [];

  add(source: string, target: string): void {
    const key = translationKey(source);
    const zh = cleanGameText(target);
    if (!key || !zh) return;
    // Prefer the plain-text dictionary entry over a normalized game-link alias.
    // Both are retained, but alias wording must not mask an original exact entry.
    const priority = /\[[^\]\n]+\]/.test(source) ? -0.1 : 0;
    // Reject an unambiguous direction reversal rather than display a known-wrong
    // effect. This is a narrow validation check, not a semantic translation engine.
    const directions: Array<[RegExp, RegExp, RegExp, RegExp]> = [
      [/\bincreased\b/, /\breduced\b/, /增加|提高|提升/, /減少|降低/],
      [/\bmore\b/, /\bless\b/, /更多/, /更少/],
    ];
    if (directions.some(([up, down, zhUp, zhDown]) =>
      (up.test(key) && !down.test(key) && zhDown.test(zh) && !zhUp.test(zh)) ||
      (down.test(key) && !up.test(key) && zhUp.test(zh) && !zhDown.test(zh)))) {
      this.rejected.push({ source, reason: 'effect-direction-conflict' });
      return;
    }
    const sourceIndices = new Set([...key.matchAll(/\{(\d+)\}/g)].map(m => m[1]));
    const targetIndices = [...zh.matchAll(/\{(\d+)\}/g)].map(m => m[1]);
    if (targetIndices.some(index => !sourceIndices.has(index))) {
      this.rejected.push({ source, reason: 'target-placeholder-not-in-source' });
      return;
    }
    // Adjacent numeric arguments have no unambiguous boundary (often these
    // are GUI string/sign arguments, not numeric stat templates).
    if (/\}\{|\}\d|\d\{/.test(key)) {
      this.rejected.push({ source, reason: 'ambiguous-numeric-boundary' });
      return;
    }
    // Unsupported formatting must not leak unresolved placeholders into the UI.
    if (/[{}]/.test(key.replace(/\{\d+\}/g, '')) || /[{}]/.test(zh.replace(/\{\d+\}/g, ''))) {
      this.rejected.push({ source, reason: 'unsupported-placeholder-format' });
      return;
    }
    this.cache.clear();
    if (!sourceIndices.size) {
      const existing = this.exact.get(key);
      if (existing && existing.priority > priority) return;
      const values = existing?.priority === priority ? existing.values : new Set<string>();
      if (![...values].some(value => outputKey(value) === outputKey(zh))) values.add(zh);
      this.exact.set(key, { priority, values });
      return;
    }
    let pattern = '^';
    let pos = 0;
    let specificity = priority;
    const indices: number[] = [];
    for (const match of key.matchAll(TOKENS)) {
      pattern += escapeRegex(key.slice(pos, match.index));
      if (match[2] !== undefined) {
        const sign = match[1];
        pattern += sign === '+' ? `\\+?(${UNSIGNED})` : sign === '-' ? `-(${UNSIGNED})` : `(${NUMBER})`;
        indices.push(Number(match[2]));
        if (sign) specificity++;
      } else {
        pattern += escapeRegex(match[0]);
        specificity += 2;
      }
      pos = match.index! + match[0].length;
    }
    pattern += escapeRegex(key.slice(pos)) + '$';
    const bucketKey = skeleton(key);
    const bucket = this.templates.get(bucketKey) ?? [];
    if (!bucket.some(c => c.pattern.source === pattern && c.target === zh && c.specificity === specificity)) {
      bucket.push({ pattern: new RegExp(pattern), indices, target: zh, specificity });
      bucket.sort((a, b) => b.specificity - a.specificity);
      this.templates.set(bucketKey, bucket);
      const parts = key.split(/\{\d+\}/g);
      const anchor = parts.join(' ').match(/[a-z]+/g)?.sort((a, b) => b.length - a.length)[0];
      if (anchor) {
        const namedBucket = this.named.get(anchor) ?? [];
        namedBucket.push({ parts, indices, target: zh, specificity });
        this.named.set(anchor, namedBucket);
      }
    }
  }

  /** Resolve string arguments only when they are complete, known dictionary terms.
   * Literal boundaries drive parsing; no unrestricted wildcard regex or word replacement. */
  translateWithTerms(source: string, resolveTerm: (term: string) => string | undefined): string | undefined {
    const key = translationKey(source);
    const candidates = new Set<NamedCandidate>();
    for (const word of new Set(key.match(/[a-z]+/g) ?? [])) {
      for (const entry of this.named.get(word) ?? []) candidates.add(entry);
    }
    const results = new Map<string, string>();
    let best = -Infinity;
    for (const entry of [...candidates].sort((a, b) => b.specificity - a.specificity)) {
      if (entry.specificity < best) break;
      if (!key.startsWith(entry.parts[0])) continue;
      const args = new Map<number, { source: string; translated: string }>();
      // Every step consumes a literal boundary or the remainder of the string.
      const visit = (index: number, start: number, hasTerm: boolean): void => {
        if (index === entry.indices.length) {
          if (start !== key.length || !hasTerm) return;
          const translated = entry.target.replace(/([+-]?)\{(\d+)\}/g, (_, sign: string, id: string) => {
            const value = args.get(Number(id))!.translated;
            if (!sign) return value;
            if (sign === '+') return /^[+-]/.test(value) ? value : '+' + value;
            return value.startsWith('-') ? value.slice(1) : '-' + value.replace(/^\+/, '');
          });
          if (!results.has(outputKey(translated))) results.set(outputKey(translated), translated);
          best = entry.specificity;
          return;
        }
        const next = entry.parts[index + 1];
        const id = entry.indices[index];
        let end = next ? key.indexOf(next, start + 1) : key.length;
        while (end >= 0 && end <= key.length) {
          const value = key.slice(start, end);
          const numeric = /^[+-]?\d+(?:\.\d+)?$/.test(value);
          const translated = numeric ? value : resolveTerm(value);
          const existing = args.get(id);
          if (translated && (!existing || existing.source === value)) {
            args.set(id, { source: value, translated });
            visit(index + 1, end + next.length, hasTerm || !numeric);
            if (existing) args.set(id, existing); else args.delete(id);
          }
          if (!next) break;
          end = key.indexOf(next, end + 1);
        }
      };
      visit(0, entry.parts[0].length, false);
    }
    return results.size === 1 ? [...results.values()][0] : undefined;
  }

  translate(source: string): string | undefined {
    const key = translationKey(source);
    if (this.cache.has(key)) return this.cache.get(key);
    const result = this.match(key);
    // Bound memory when users inspect many different numeric rolls.
    if (this.cache.size >= 20000) this.cache.clear();
    this.cache.set(key, result);
    return result;
  }

  private match(key: string): string | undefined {
    const exact = this.exact.get(key);
    if (exact) return exact.values.size === 1 ? [...exact.values][0] : undefined;
    const results = new Map<string, string>();
    let best = -Infinity;
    for (const entry of this.templates.get(skeleton(key)) ?? []) {
      if (best > entry.specificity) break;
      const match = entry.pattern.exec(key);
      if (!match) continue;
      const args = new Map<number, string>();
      let valid = true;
      entry.indices.forEach((index, i) => {
        const value = match[i + 1];
        if (args.has(index) && Number(args.get(index)) !== Number(value)) valid = false;
        args.set(index, value);
      });
      if (!valid) continue;
      const translated = entry.target.replace(/([+-]?)\{(\d+)\}/g, (_, sign: string, index: string) => {
        const value = args.get(Number(index))!;
        if (!sign) return value;
        if (sign === '+') return value.startsWith('-') || value.startsWith('+') ? value : '+' + value;
        return value.startsWith('-') ? value.slice(1) : '-' + value.replace(/^\+/, '');
      });
      if (!results.has(outputKey(translated))) results.set(outputKey(translated), translated);
      best = entry.specificity;
    }
    return results.size === 1 ? [...results.values()][0] : undefined;
  }

  get diagnostics() {
    return {
      exactKeys: this.exact.size,
      templateKeys: this.templates.size,
      conflictingExactKeys: [...this.exact].filter(([, entry]) => entry.values.size > 1).map(([key]) => key),
      rejected: this.rejected,
    };
  }
}
