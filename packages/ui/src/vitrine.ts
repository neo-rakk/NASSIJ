export const vitrine = `
.nj-site{background:#f6f3ea;--nj-site-cream:#f6f3ea}
.nj-site .nj-licence-bar{background:#fbfaf5}
.nj-site .nj-licence-bar+.nj-weave{height:3px;opacity:.7}
.nj-site-nav-cta{display:inline-flex;align-items:center;min-height:2.75rem;background:#073633;color:#fff;
border-radius:.3rem;padding-inline:.9rem;text-decoration:none;font-weight:600}
.nj-site-nav-cta:hover{background:#134c46;color:#fff}
.nj-site>main:has(.nj-site-hero){max-width:90rem;padding-block-start:1.4rem}
.nj-site .nj-site-hero{position:relative;isolation:isolate;background:#073633;border-radius:.65rem;
padding:clamp(1.25rem,4.3vw,4.2rem);gap:clamp(1.25rem,3vw,3.5rem);align-items:center}
.nj-site .nj-site-hero::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;
background:repeating-linear-gradient(135deg,transparent 0 15px,#d3bc7d 15px 16px,transparent 16px 29px);
opacity:.17;mask-image:linear-gradient(90deg,transparent 45%,#000)}
[dir=rtl] .nj-site .nj-site-hero::before{mask-image:linear-gradient(270deg,transparent 45%,#000)}
.nj-site .nj-site-hero h1{font-size:clamp(2rem,3.3vw,3.45rem);margin-block-end:1.3rem;letter-spacing:-.035em;max-width:none;text-wrap:balance}
.nj-site .nj-site-hero h1 span{display:block;margin-block-start:.35em;color:#f6d99f}
[dir=rtl] .nj-site .nj-site-hero h1{letter-spacing:normal}
.nj-site .nj-site-hero .nj-lead{font-size:clamp(1.05rem,1.5vw,1.23rem)}
.nj-site .nj-site-hero .nj-btn.is-secondary{background:transparent;color:#fff;border-color:#a2b9af}
.nj-site .nj-site-hero .nj-btn.is-secondary:hover{background:#174f46}
.nj-product-shot{margin:0;min-width:0}
.nj-product-shot img{display:block;width:100%;height:auto;border:1px solid #abbdb0;border-radius:.65rem;
box-shadow:0 .9rem 1.8rem rgb(7 54 51/14%);background:#eef2ed}
.nj-product-shot figcaption{margin-block-start:.65rem;font-size:.85rem;color:#4f615d}
.nj-site-hero .nj-product-shot figcaption{color:#d0e2da}
.nj-site .nj-site-section{margin-block-start:clamp(3.4rem,8vw,8.2rem)}
.nj-editorial{display:grid;align-items:center;gap:clamp(1.2rem,5vw,5rem)}
.nj-editorial>img{width:100%;height:auto;max-height:34rem;object-fit:cover;border-radius:.5rem}
.nj-editorial h2,.nj-role h3{font-size:clamp(1.55rem,2.8vw,2.7rem);margin-block:0 .9rem;text-wrap:balance}
.nj-role-list details{margin:0;border-block-start:1px solid #b8c3b8}
.nj-role-list details:last-child{border-block-end:1px solid #b8c3b8}
.nj-role-list summary,.nj-compare summary{padding-block:.9rem;min-height:2.75rem}
.nj-editorial details{padding-block-end:.15rem}
.nj-editorial details>a{display:inline-flex;align-items:center;min-height:2.75rem}
.nj-use{background:#e7eee4;padding:clamp(1.25rem,4vw,4rem);border-radius:.5rem}
.nj-role{display:grid;align-items:center;gap:1.3rem;padding-block:.4rem 1.5rem}
.nj-role h3{font-size:clamp(1.35rem,2.6vw,2.3rem)}
.nj-offers{border-block-start:2px solid #bc965e;padding-block-start:1.25rem}
.nj-offers>p{font-size:1.19rem;max-width:45rem}
.nj-offers .nj-site-pricing{gap:0;border:1px solid #c5cbbe;border-radius:.55rem;background:#fffdfa}
.nj-offers .nj-site-pricing article{border:0;background:transparent}
.nj-offers .nj-site-pricing article+article{border-block-start:1px solid #c5cbbe;border-radius:0}
.nj-preinscription{background:#073633;color:#f5faf6;border-radius:.55rem;display:grid;align-items:start;
gap:clamp(1rem,4vw,4rem);padding:clamp(1.2rem,4vw,4rem)}
.nj-preinscription h2{font-size:clamp(1.65rem,3vw,2.8rem);color:#fff;margin-block:0 1rem}
.nj-preinscription a{color:#f3d598}
.nj-preinscription a:focus-visible{outline-color:#fff}
.nj-preinscription .panel{color:var(--nj-text);margin:0;padding:clamp(.85rem,2vw,1.4rem)}
.nj-preinscription form{margin:0}
.nj-preinscription .check{align-items:flex-start;gap:.6rem;margin-block:.7rem;line-height:1.5}
.nj-preinscription input[type=checkbox]{flex:none}
.nj-pre-fields{display:grid;gap:.65rem 1rem}
.nj-pre-fields label{margin-block-end:.25rem}
.nj-demo-note{margin-block:1.5rem 0;color:var(--nj-muted);font-size:.9rem}
.nj-compare{padding-inline:.85rem;border:1px solid #c5cbbe;border-radius:.5rem}
.nj-compare:has(input[name="differences"]:checked) tr[data-common]{display:none}
@media(min-width:42rem){
.nj-pre-fields{grid-template-columns:repeat(2,minmax(0,1fr))}
.nj-offers .nj-site-pricing{grid-template-columns:repeat(3,minmax(0,1fr))}
.nj-offers .nj-site-pricing article+article{border-block-start:0;border-inline-start:1px solid #c5cbbe}
}
@media(min-width:52rem){
.nj-editorial{grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr)}
.nj-role{grid-template-columns:minmax(0,.42fr) minmax(0,.58fr)}
.nj-preinscription{grid-template-columns:minmax(0,.4fr) minmax(0,.6fr)}
}
@media(min-width:55rem){.nj-site .nj-site-hero{grid-template-columns:minmax(0,.43fr) minmax(0,.57fr)}}
@media(min-width:55rem){
.nj-licence-bar.has-preinscription>.nj-brand{margin-inline-end:auto}
.nj-licence-bar.has-preinscription>.nj-site-nav-cta{order:2}}
@media(max-width:54.99rem){
.nj-licence-bar.has-preinscription>.nj-site-menu{flex-basis:100%;justify-content:space-between;gap:0}
.nj-licence-bar.has-preinscription>.nj-site-menu a{font-size:.88rem;padding-inline:.32rem}
.nj-site-nav-cta{padding-inline:.65rem}}
@media(max-width:42rem){
.nj-site .nj-site-hero .nj-actions{gap:.6rem}
.nj-pre-submit{width:100%}
}
@media(prefers-reduced-motion:no-preference){
.nj-site :is(.nj-btn,summary,.nj-site-menu a){transition:background-color .18s,color .18s,border-color .18s}
.nj-role-list details[open]>.nj-role{animation:nj-section-in .24s ease-out}
@keyframes nj-section-in{from{transform:translateY(.35rem)}to{transform:none}}
@supports(animation-timeline:view()){
.nj-editorial>img,.nj-use>.nj-role-list{animation:nj-section-in linear both;animation-timeline:view();animation-range:entry 5% entry 85%}
}}
`;
