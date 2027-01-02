// The association's charter, expressed as a few checked values over one fixed stylesheet.
import { contrastWithWhite, corners, densities, fonts } from './content.ts';

const stacks: Record<typeof fonts[number], string> = {
  system: 'system-ui,sans-serif',
  serif: 'Georgia,"Times New Roman",serif',
  rounded: 'ui-rounded,"Trebuchet MS",system-ui,sans-serif',
};

export type Charter = { accent: string; secondary?: string; font: typeof fonts[number]; headingFont?: typeof fonts[number];
  corners?: typeof corners[number]; density?: typeof densities[number] };
const radius = { soft: '.8rem', square: '0', round: '1.6rem' };
const spacing = { normal: '2.75rem', compact: '1.5rem', airy: '4.25rem' };

const readable = (colour: string | undefined) => colour && /^#[\da-f]{6}$/i.test(colour) && contrastWithWhite(colour) >= 4.5
  ? colour : undefined;

export function themeCss(charter: Charter) {
  const accent = readable(charter.accent);
  const secondary = readable(charter.secondary);
  return `:root{${accent ? '--accent:' + accent + ';' : ''}font-family:${stacks[charter.font]};` +
    `${secondary ? '--site-second:' + secondary + ';' : ''}--site-heading:${stacks[charter.headingFont ?? charter.font]};` +
    `--site-radius:${radius[charter.corners ?? 'soft']};--site-space:${spacing[charter.density ?? 'normal']}}`;
}

export const siteCss = `
.site{background:var(--nj-bg);color:var(--nj-text)}.site h1,.site h2,.site h3{font-family:var(--site-heading,inherit);line-height:1.25;color:inherit}
:where(.site) nav{display:flex;gap:1rem}
.site main{max-width:none;margin:0;padding:0}.wrap{width:min(70rem,100% - 2rem);margin-inline:auto}
.skip{position:absolute;inset-inline-start:-200vw}.skip:focus{inset-inline-start:1rem;inset-block-start:1rem;background:#fff;padding:.5rem 1rem;z-index:2}
.masthead{background:#fff;border-block-end:1px solid var(--nj-line)}.masthead .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1.25rem;padding-block:.75rem}
.masthead .brand{margin-inline-end:auto;letter-spacing:0;font-size:1.1rem;color:var(--accent)}.logo{max-height:3.25rem;max-width:10rem;width:auto}
.languages{gap:.25rem}.languages a,.menu a{display:inline-block;padding:.45rem .65rem;border-radius:.4rem;text-decoration:none;color:var(--nj-text)}
.languages [aria-current]{background:#eef2ef;font-weight:700}
.menu{flex-basis:100%;flex-wrap:wrap;gap:.25rem;border-block-start:1px solid #eef2ef;padding-block-start:.5rem}
.menu a[aria-current]{box-shadow:inset 0 -3px var(--accent);font-weight:700}.menu a:hover{background:#eef2ef}
.cta,.menu a.cta{display:inline-block;padding:.65rem 1.15rem;border-radius:.45rem;background:var(--accent);color:#fff;font-weight:700;text-decoration:none}
.preview{margin:0;padding:.6rem 1rem;text-align:center;background:var(--nj-text);color:#fff}
.site .notice.wrap{margin-block:.75rem}
.hero{background:var(--accent);color:#fff;padding-block:clamp(2rem,6vw,4.5rem)}.hero .wrap{display:grid;gap:2rem;align-items:center}
.hero h1{font-size:clamp(2rem,6vw,3.25rem);margin:0 0 .75rem}.tagline{font-size:1.25rem;margin-block:0 1.25rem}
.hero .cta{background:#fff;color:var(--accent)}.hero :focus-visible{outline-color:#fff}
.hero img{width:100%;max-height:24rem;object-fit:cover;border-radius:var(--site-radius,.8rem)}
@media(min-width:48rem){.hero .wrap:has(img){grid-template-columns:1fr 1fr}}
.tpl-banner .hero .wrap{grid-template-columns:1fr;text-align:center}.tpl-banner .hero img{order:-1;max-height:28rem}
.body{padding-block:2.5rem}.block{margin-block-end:var(--site-space,2.75rem)}.block>h2{font-size:1.6rem;margin-block:0 1rem;padding-block-end:.4rem;border-block-end:3px solid var(--accent);display:inline-block}
@media(min-width:60rem){.tpl-columns .home-main{display:flex;flex-wrap:wrap;column-gap:2.5rem;align-items:flex-start;align-content:flex-start}.tpl-columns .home-main>.block{flex:1 1 22rem;min-width:0}.tpl-columns .home-main>.block-news{flex-basis:100%}
.home.has-side{display:grid;grid-template-columns:minmax(0,1fr) 19rem;gap:2.5rem;align-items:start}}
.side{min-width:0}.side .cards{grid-template-columns:1fr}.side .month{font-size:1rem;color:var(--nj-muted)}
.side .block{background:#fff;border:1px solid var(--nj-line);border-radius:var(--site-radius,.8rem);padding:1.15rem;border-block-start:4px solid var(--accent)}
.side .block>h2{border:0;font-size:1.25rem}.side .cards>li{box-shadow:none}
.masthead{position:sticky;inset-block-start:0;z-index:1;box-shadow:0 1px 8px rgb(32 49 47/8%)}
@media(max-width:48rem){.masthead{position:static}}
html[lang=ar] .site,.site:lang(ar){line-height:1.8}
.hero{background-image:linear-gradient(135deg,rgb(0 0 0/0),rgb(0 0 0/28%))}
.cards>li:focus-within,.cards>li:hover{border-color:var(--accent)}
.block img{max-width:100%;height:auto;border-radius:var(--site-radius,.8rem)}
.faq{border:1px solid var(--nj-line);border-radius:var(--site-radius,.8rem);background:#fff;padding:.9rem 1.15rem;margin-block-end:.6rem}.faq summary{font-weight:700;cursor:pointer}
.block-cta{background:#fff;border:2px solid var(--accent);border-radius:var(--site-radius,.8rem);padding:1.75rem;text-align:center}.block-cta>h2{border:0}
.cards.proof>li{border-block-start:4px solid var(--accent)}
.state{display:inline-block;border:1px solid currentColor;border-radius:1rem;padding:.1rem .7rem;font-weight:700;font-size:.9rem}
.state-cancelled{color:#8f1d1d}.state-postponed,.state-full{color:#7a4a00}.state-ended{color:var(--nj-muted)}
.event.featured{border-inline-start:4px solid var(--accent)}
.block.is-framed,.block.is-accent{background:#fff;border:1px solid var(--nj-line);border-radius:var(--site-radius,.8rem);padding:1.5rem}
.block.is-accent{border:2px solid var(--accent);border-block-start-width:6px}
.cta.ghost{background:#fff;color:var(--accent);border:2px solid currentColor}
.event form{margin:0}.favourite{min-height:2.75rem}
.gallery{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(11rem,1fr));gap:1rem}
.gallery figure{margin:0}.gallery img{width:100%;aspect-ratio:4/3;object-fit:cover}.gallery figcaption{font-size:.9rem;color:var(--nj-muted)}
.cards{display:grid;gap:1rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,17rem),1fr));padding:0;list-style:none;margin:0}
.cards>li{border:1px solid var(--nj-line);border-radius:var(--site-radius,.8rem);background:#fff;padding:1.15rem;box-shadow:0 1px 3px rgb(32 49 47/8%)}
.cards h2,.cards h3{margin-block:.25rem .5rem;font-size:1.15rem}.cards img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:.5rem;margin-block-end:.75rem}
.meta{font-size:.9rem;color:var(--nj-muted);margin-block:0 .4rem}.empty{color:var(--nj-muted)}
article{max-width:44rem;margin-inline:auto;background:#fff;border:1px solid var(--nj-line);border-radius:var(--site-radius,.8rem);padding:clamp(1.25rem,4vw,2.5rem)}article img{max-width:100%;height:auto;border-radius:.65rem}
.site footer{background:var(--site-second,var(--accent));color:#fff;padding-block:2rem}
.site footer .wrap{display:grid;gap:1.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))}
.site footer a{color:#fff}.site footer h2{font-size:1.05rem}.site footer ul{list-style:none;padding:0}.site footer :focus-visible{outline-color:#fff}
.block-contact ul{list-style:none;padding:0}
.site blockquote{margin-inline:0;padding-inline-start:1rem;border-inline-start:4px solid var(--accent);color:var(--nj-muted)}
.callout{padding:.1rem 1.15rem;border:2px solid var(--accent);border-radius:var(--site-radius,.8rem);background:#fff}
.columns{display:grid;gap:0 2rem;grid-template-columns:repeat(2,minmax(0,1fr))}@media(max-width:40rem){.columns{grid-template-columns:1fr}}
.actions{display:flex;flex-wrap:wrap;gap:.75rem}.site hr{border:0;border-block-start:1px solid var(--nj-line);margin-block:1.5rem}
`;
