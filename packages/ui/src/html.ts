export type Language = 'fr' | 'ar';
export type Text = readonly [string, string];
export const t = (lang: Language, text: Text) => text[lang === 'fr' ? 0 : 1];

export function esc(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
