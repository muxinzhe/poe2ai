import type { GemInfo } from './types.js';
import { cleanGameText, localizedLines, localizedText } from './localization.js';

/** Skill details are Chinese-only. Do not append untranslated English paragraphs
 * to localized stats, or fabricate translations for missing dictionary entries. */
export function chineseGemText(text?: string): string {
  return cleanGameText(text || '').split('\n').filter(line => /[\u3400-\u9fff]/.test(line)).join('\n');
}

export function gemDetails(gem: GemInfo) {
  const sections = (gem.statSections?.length ? gem.statSections.map(section => ({
    label: chineseGemText(localizedText(section.label, section.labelCn)),
    lines: section.displayLines ?? localizedLines(section.lines, section.linesCn),
  })) : [{ label: '', lines: localizedLines(gem.statText || [], gem.statTextCn) }])
    .map(section => ({ ...section, lines: [...new Set(section.lines.map(chineseGemText).filter(Boolean))] }))
    .filter(section => section.lines.length > 0);
  return {
    sections,
    tags: [...new Set(localizedLines(gem.tags, gem.tagsCn).map(chineseGemText).filter(Boolean))],
    description: chineseGemText(localizedText(gem.description || '', gem.descriptionCn)),
  };
}
