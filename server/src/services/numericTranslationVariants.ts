import { cleanGameText, translationKey } from '../../../shared/localization.js';

const NUMBERS = /[+-]?\d+(?:\.\d+)?/g;
const shape = (text: string) => translationKey(text).replace(NUMBERS, '#');
const values = (text: string) => [...text.matchAll(NUMBERS)].map(match => match[0]);
const sign = (value: string) => /^[+-]/.test(value) ? value[0] : '';

export interface InferredNumericTranslation {
  source: string;
  target: string;
  examples: Array<[string, string]>;
}

/** A concrete stat is NOT automatically a template. Infer only from two or more
 * distinct examples with the same text, exactly one varying source number, and
 * a unique, value-preserving correspondence in the translated examples.
 * Fixed numbers stay fixed. Correlated multi-argument/converted values are rejected.
 */
export function inferNumericTranslations(rows: Array<[string, string]>): InferredNumericTranslation[] {
  const groups = new Map<string, Array<[string, string]>>();
  for (const [en, zh] of rows) {
    if (/[{}]/.test(en + zh)) continue;
    const source = cleanGameText(en);
    const target = cleanGameText(zh);
    if (!values(source).length || !values(target).length) continue;
    const key = shape(source);
    const group = groups.get(key) ?? [];
    group.push([source, target]);
    groups.set(key, group);
  }
  const result: InferredNumericTranslation[] = [];
  for (const group of groups.values()) {
    if (new Set(group.map(([source]) => translationKey(source))).size < 2) continue;
    if (new Set(group.map(([, target]) => shape(target))).size !== 1) continue;
    const sourceValues = group.map(([source]) => values(source));
    const targetValues = group.map(([, target]) => values(target));
    const varying = sourceValues[0].map((_, index) => index)
      .filter(index => new Set(sourceValues.map(row => Number(row[index]))).size > 1);
    if (varying.length !== 1) continue;
    const variable = varying[0];
    if (new Set(sourceValues.map(row => sign(row[variable]))).size !== 1) continue;
    const targetSlots = targetValues[0].map((_, index) => index)
      .filter(index => new Set(targetValues.map(row => Number(row[index]))).size > 1);
    if (!targetSlots.length) continue;
    if (targetSlots.some(index =>
      new Set(targetValues.map(row => sign(row[index]))).size !== 1 ||
      targetValues.some((row, i) => Number(row[index]) !== Number(sourceValues[i][variable])))) continue;
    let position = 0;
    const source = group[0][0].replace(NUMBERS, value =>
      position++ === variable ? `${sign(value)}{0}` : value);
    position = 0;
    const target = group[0][1].replace(NUMBERS, value =>
      targetSlots.includes(position++) ? `${sign(value)}{0}` : value);
    result.push({ source, target, examples: group });
  }
  return result;
}
