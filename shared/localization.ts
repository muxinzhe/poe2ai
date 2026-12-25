/** One display policy for names, descriptions, lists and copied text. */
export function localizedText(original: string, translated?: string | null): string {
  return translated?.trim() ? translated : original;
}

export function localizedLines(original: string[], translated?: string[] | null): string[] {
  return original.map((line, index) => localizedText(line, translated?.[index]));
}

/** Remove presentation markup, never letters/digits from the actual content. */
export function cleanGameText(text: string): string {
  return text
    .replace(/\^x[0-9a-f]{6}|\^[0-9]/gi, '')
    .replace(/\[([^\[\]\n|]+)\|([^\[\]\n]+)\]/g, '$2')
    .replace(/\[([a-z][a-z0-9_ ]*)\]/gi, '$1')
    .replace(/\r\n?/g, '\n')
    .replace(/\\n/g, '\n')
    .trim();
}

/** Conservative matching: no word substitution, stemming, or fuzzy matching. */
export function translationKey(text: string): string {
  return cleanGameText(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2212/g, '-')
    .replace(/\s+%/g, '%')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
