import { cleanGameText, translationKey } from '../../../shared/localization.js';
import { translationOutputKey } from './translationIndex.js';

type Argument = { id: number; token: string };
function parseTemplate(text: string): { key: string; args: Argument[] } | undefined {
  const args: Argument[] = [];
  let invalid = false;
  const normalized = cleanGameText(text).replace(/([+-]?)\{([^{}]*)\}/g, (token, prefix: string, inner: string) => {
    // Exactly the formats supported by the pinned PoB StatDescriber. Do not
    // silently implement a different formatter for unsupported game syntax.
    const match = /^(\d?)(?::(\+?)d)?$/.exec(inner);
    if (!match) { invalid = true; return token; }
    const id = Number(match[1] || 0);
    args.push({ id, token });
    return prefix === '-' ? '-\u0001' : '\u0001';
  }).replace(/\+\u0001/g, '\u0001');
  if (invalid || /[{}]/.test(normalized)) return undefined;
  return { key: translationKey(normalized.replace(/%%/g, '%')), args };
}

type Candidate = {
  source: string;
  target: string;
  parsed: NonNullable<ReturnType<typeof parseTemplate>>;
  priority: number;
  origin: string;
};
export interface TemplateBinding {
  text: string;
  source: string;
  origin: string;
}

/** Offline, symbolic template binding. No sample-number substitution and no
 * matching of an already rendered character stat. Literal numbers stay literal. */
export class DescriptorTemplateIndex {
  private candidates = new Map<string, Candidate[]>();

  add(source: string, target: string, origin: string, priority = 0): void {
    const parsed = parseTemplate(source);
    const out = parseTemplate(target);
    if (!parsed || !out) return;
    const sourceIds = new Set(parsed.args.map(arg => arg.id));
    if (out.args.some(arg => !sourceIds.has(arg.id))) return;
    // Losing a value in the translation is unsafe even if the prose matches.
    if ([...sourceIds].some(id => !out.args.some(arg => arg.id === id))) return;
    const bucket = this.candidates.get(parsed.key) ?? [];
    bucket.push({ source, target: cleanGameText(target), parsed,
      priority: priority - (/\[[^\]\n]+\]/.test(source) ? 0.1 : 0), origin });
    this.candidates.set(parsed.key, bucket);
  }

  bind(template: string, options: { formattedArguments?: boolean } = {}): TemplateBinding | undefined {
    const query = parseTemplate(template);
    if (!query) return undefined;
    const outputs = new Map<string, TemplateBinding>();
    let best = -Infinity;
    for (const candidate of this.candidates.get(query.key) ?? []) {
      if (candidate.priority < best || candidate.parsed.args.length !== query.args.length) continue;
      const mapping = new Map<number, Argument>();
      let valid = true;
      candidate.parsed.args.forEach((arg, position) => {
        const actual = query.args[position];
        const previous = mapping.get(arg.id);
        if (previous && (previous.id !== actual.id || previous.token !== actual.token)) valid = false;
        mapping.set(arg.id, actual);
      });
      if (!valid) continue;
      const text = candidate.target.replace(/([+-]?)\{([^{}]*)\}/g, (_, prefix: string, inner: string) => {
        const id = Number(/^(\d*)/.exec(inner)?.[1] || 0);
        const arg = mapping.get(id)!;
        const requestedSign = prefix || /:([+-])d/.exec(inner)?.[1];
        // Preserve the original formatter exactly. Introducing a signed format
        // can change PoB's decimal-range precision; never synthesize one here.
        // Item arguments already contain the original formatter's sign. A
        // redundant dictionary '+' is consumed, not applied as new formatting.
        if (requestedSign && !(options.formattedArguments && requestedSign === '+')
          && !arg.token.startsWith(requestedSign) && !arg.token.includes(`:${requestedSign}`)) valid = false;
        return arg.token;
      });
      if (!valid) continue;
      if (candidate.priority > best) outputs.clear();
      best = candidate.priority;
      const key = translationOutputKey(text);
      if (!outputs.has(key)) outputs.set(key, { text, source: candidate.source, origin: candidate.origin });
    }
    return outputs.size === 1 ? [...outputs.values()][0] : undefined;
  }
}
