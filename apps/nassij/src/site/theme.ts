// The association's charter, expressed as a few checked values over one fixed stylesheet.
import { contrastWithWhite, fonts } from './content.ts';
import type { Site } from './queries.ts';

const stacks: Record<typeof fonts[number], string> = {
  system: 'system-ui,sans-serif',
  serif: 'Georgia,"Times New Roman",serif',
  rounded: 'ui-rounded,"Trebuchet MS",system-ui,sans-serif',
};

export function themeCss(site: Site) {
  const accent = /^#[\da-f]{6}$/i.test(site.accent) && contrastWithWhite(site.accent) >= 4.5 ? '--accent:' + site.accent + ';' : '';
  return `:root{${accent}font-family:${stacks[site.settings.font]}}`;
}

export const siteCss = `
.site .bar nav{flex-wrap:wrap}.logo{max-height:3rem;max-width:12rem;width:auto}
.hero{border-inline-start:.4rem solid var(--accent);padding-inline-start:1rem;margin-block-end:2rem}
.hero img,article img,.card img{max-width:100%;height:auto;border-radius:.65rem}
.tagline{font-size:1.25rem}.cards{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));padding:0;list-style:none}
.cards>li{border:1px solid #a8b7b2;border-radius:.65rem;background:#fff;padding:1rem}.cards h3{margin-block-start:0}
.cta{display:inline-block;padding:.6rem 1rem;border-radius:.4rem;background:var(--accent);color:#fff;font-weight:700;text-decoration:none}
footer{border-block-start:3px solid var(--accent);background:#fff;padding:1.5rem max(5vw,1rem)}footer ul{display:flex;flex-wrap:wrap;gap:1rem;list-style:none;padding:0}
`;
