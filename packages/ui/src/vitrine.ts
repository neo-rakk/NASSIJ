export const vitrine = `
html:has(body.nj-site){background:#fff}
.nj-site{
  --nj-green-900:#0c3d33;--nj-green-700:#087f60;--nj-text:#142320;--nj-muted:#4e615b;
  --nj-line:#e8ece9;--nj-gold:#cda354;--nj-surface:#fff;
  --nj-site-width:80rem;--nj-site-gutter:clamp(1.25rem,4vw,3.5rem);
  background:#fff;color:var(--nj-text)
}
.nj-site .nj-licence-bar{
  gap:clamp(.65rem,1.6vw,1.5rem);padding-block:.85rem;
  padding-inline:max(var(--nj-site-gutter),calc((100% - var(--nj-site-width))/2));
  background:#fff;border-block-end:1px solid var(--nj-line)
}
.nj-site .nj-licence-bar+.nj-weave{display:none}
.nj-site .nj-licence-bar>.nj-brand{margin-inline-end:auto}
.nj-site-language{
  display:inline-flex;align-items:center;min-height:2.75rem;padding-inline:.4rem;
  color:var(--nj-green-900);font-weight:600;text-decoration:none
}
.nj-site :is(.nj-site-menu a,.nj-site-language):hover{color:var(--nj-green-700);text-decoration:underline}
.nj-site-nav-cta{
  display:inline-flex;align-items:center;min-height:2.75rem;padding-inline:1rem;
  border-radius:2rem;background:#0c3d33;color:#fff;text-decoration:none;font-weight:600
}
.nj-site-nav-cta:hover{background:#087f60;color:#fff}
body.nj-site>main{
  width:min(100%,calc(var(--nj-site-width) + 2 * var(--nj-site-gutter)));
  max-width:none;padding:clamp(2.2rem,5.3vw,5rem) var(--nj-site-gutter) clamp(3rem,7vw,7rem)
}
.nj-site>main>h1{font-size:clamp(2.65rem,5vw,5rem);letter-spacing:-.045em;margin-block-end:2rem}
.nj-site .nj-site-hero{
  grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);
  gap:clamp(1.25rem,4vw,4rem);padding:0;border-radius:0;background:#fff;color:var(--nj-text)
}
.nj-hero-audience{
  display:flex;align-items:center;gap:.7rem;color:var(--nj-green-900);
  font-size:clamp(.85rem,1.15vw,1rem);font-weight:600;margin-block-end:1.35rem
}
.nj-hero-audience::before{content:"";width:1.55rem;height:2px;background:var(--nj-gold);flex:none}
.nj-site .nj-site-hero h1{
  max-width:none;margin-block-end:1.35rem;color:var(--nj-text);text-wrap:initial;
  font-size:clamp(2.65rem,5.3vw,5rem);line-height:1.01;letter-spacing:-.063em
}
.nj-site .nj-site-hero h1 span{display:block;color:var(--nj-green-700)}
.nj-site .nj-site-hero .nj-lead{
  max-width:34ch;color:var(--nj-muted);font-size:clamp(1.04rem,1.58vw,1.3rem);line-height:1.55
}
.nj-site .nj-site-hero .nj-actions{margin-block:1.65rem 1.25rem;gap:.65rem}
.nj-site .nj-btn{border-radius:2rem;min-height:2.9rem;padding-inline:1.22rem}
.nj-site .nj-site-hero .nj-btn:not(.is-secondary){
  color:#fff;background:var(--nj-green-700);border-color:var(--nj-green-700)
}
.nj-site .nj-site-hero .nj-btn:not(.is-secondary):hover{background:var(--nj-green-900);border-color:var(--nj-green-900)}
.nj-site .nj-btn.is-secondary{border-color:#819a90}
.nj-site .nj-btn.is-secondary:hover{background:#edf6f2;border-color:var(--nj-green-700)}
.nj-site .nj-site-hero :focus-visible{outline-color:var(--nj-focus)}
.nj-next{font-size:1.1em;color:var(--nj-green-700)}
[dir=rtl] .nj-next{transform:scaleX(-1)}
.nj-hero-trust{
  display:flex;align-items:center;gap:.45rem;margin:0;color:var(--nj-muted);font-size:.88rem
}
.nj-hero-trust .nj-icon{width:1rem;height:1rem;color:var(--nj-green-700)}
.nj-hero-product{
  min-width:0;border:1px solid var(--nj-line);border-radius:1.7rem;
  padding:clamp(.55rem,1.6vw,1.15rem);
  background:linear-gradient(135deg,#fff 55%,#fbf4e5);
  box-shadow:0 1rem 3.5rem -2rem #153c3280
}
.nj-product-frame{
  min-width:0;border:1px solid #d6e1dc;border-radius:1.1rem;background:#fff;
  box-shadow:0 .65rem 1.5rem rgb(12 61 51/10%)
}
.nj-product-title{
  display:flex;align-items:center;gap:.55rem;min-height:2.6rem;
  padding-inline:1rem;color:var(--nj-green-900);font-size:.83rem;font-weight:600
}
.nj-product-title .nj-icon{width:1rem;height:1rem;color:var(--nj-green-700)}
.nj-product-shot{margin:0;min-width:0}
.nj-product-shot img{display:block;width:100%;height:auto;border:1px solid var(--nj-line);border-radius:.8rem;background:#fff}
.nj-product-shot figcaption{margin-block-start:.5rem;color:var(--nj-muted);font-size:.82rem}
.nj-product-frame .nj-product-shot img{border-radius:0;border-inline:0}
.nj-product-frame figcaption{margin-block:.45rem 0;padding-inline:1rem}
.nj-product-links{
  position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));
  gap:.25rem;margin:.85rem .5rem .25rem;text-align:center
}
.nj-product-links::before{
  content:"";position:absolute;inset-inline:16% 16%;inset-block-start:0;height:1px;
  background:linear-gradient(90deg,#c9d9d1,var(--nj-gold),#c9d9d1)
}
.nj-product-links a{
  position:relative;display:flex;justify-content:center;align-items:center;gap:.4rem;
  min-height:2.75rem;padding:0 .1rem;border-radius:.6rem;
  font-size:clamp(.78rem,1.06vw,.96rem);font-weight:600;color:var(--nj-green-900);text-decoration:none
}
.nj-product-links a::before{
  content:"";position:absolute;inset-block-start:-.17rem;inset-inline-start:calc(50% - .2rem);
  width:.4rem;height:.4rem;border-radius:50%;background:var(--nj-gold)
}
.nj-product-links a:hover{color:var(--nj-green-700);background:#f2f8f5}
.nj-product-links .nj-icon{height:1.1rem;width:1.1rem;flex:none;color:var(--nj-green-700)}
.nj-site .nj-site-section{margin-block-start:clamp(4rem,8.3vw,8rem)}
.nj-site .nj-meeting{margin-block-start:clamp(3.4rem,5.6vw,6rem)}
.nj-site .nj-section-lead{
  display:flex;justify-content:space-between;align-items:end;gap:clamp(1rem,6vw,6rem);
  margin-block-end:clamp(1.6rem,3vw,2.6rem)
}
.nj-site .nj-section-lead p{flex:0 1 23rem;margin:0;color:var(--nj-muted);font-size:clamp(1rem,1.4vw,1.2rem)}
.nj-site :is(.nj-section-lead,.nj-editorial,.nj-site-download,.nj-site-faq,.nj-preinscription) h2{
  font-size:clamp(2.15rem,4.4vw,4.1rem);letter-spacing:-.05em;line-height:1.08;text-wrap:balance;margin-block:0
}
[dir=rtl] .nj-site :is(h1,h2){letter-spacing:normal;line-height:1.25}
[dir=rtl] .nj-site .nj-site-hero h1{font-size:clamp(2.45rem,4.75vw,4.5rem);line-height:1.18;letter-spacing:normal}
.nj-meeting,.nj-offers{border-block-start:1px solid var(--nj-line);padding-block-start:clamp(1.6rem,4vw,3.6rem)}
.nj-meeting-steps{margin:0;padding:0;border:0;box-shadow:none;background:#fff}
.nj-step-controls{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.45rem;
  border-block-end:1px solid var(--nj-line)
}
.nj-step-controls label{
  display:flex;align-items:center;justify-content:center;gap:.5rem;min-height:3.25rem;margin:0;
  padding:.35rem .3rem;cursor:pointer;color:var(--nj-muted);border-block-end:2px solid transparent
}
.nj-step-controls .nj-icon{color:var(--nj-green-700);flex:none;width:1.2rem;height:1.2rem}
.nj-step-controls label:hover,.nj-step-controls input:checked+label{color:var(--nj-green-900);background:#f5faf7}
.nj-step-controls input:checked+label{border-color:var(--nj-green-700)}
.nj-step-controls input:focus-visible+label{outline:3px solid var(--nj-focus);outline-offset:-4px}
.nj-step-panel{
  display:none;grid-template-columns:minmax(0,.65fr) minmax(0,1fr);align-items:center;gap:clamp(1rem,4vw,4rem);
  padding:clamp(1rem,4vw,3.5rem);border-radius:0 0 1.4rem 1.4rem;
  background:radial-gradient(ellipse at 70% 20%,#1b5143,#0c3d33 64%,#10332b)
}
.nj-step-panel h3{color:#fff}
.nj-site .nj-step-panel :is(p,figcaption){color:#dcebe3}
.nj-step-panel .nj-product-shot img{border-color:#cda354;box-shadow:0 1.1rem 2.4rem rgb(0 0 0/22%)}
.nj-meeting-steps:has(#step-agenda:checked) #assembly-agenda,
.nj-meeting-steps:has(#step-notice:checked) #assembly-notice,
.nj-meeting-steps:has(#step-quorum:checked) #assembly-quorum,
.nj-meeting-steps:has(#step-minutes:checked) #assembly-minutes{display:grid}
.nj-step-panel h3,.nj-role h3{
  margin-block:0 .65rem;font-size:clamp(1.55rem,3.15vw,2.7rem);
  line-height:1.16;text-wrap:balance
}
.nj-step-panel p,.nj-role p{color:var(--nj-muted);max-width:38ch;margin:0;font-size:clamp(1rem,1.4vw,1.14rem)}
.nj-editorial{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:clamp(1.3rem,6vw,6rem)}
.nj-editorial>img{display:block;width:100%;height:auto;aspect-ratio:5/4;object-fit:cover;border-radius:1.5rem}
.nj-editorial h2{margin-block-end:1.5rem!important}
.nj-role-list details,.nj-site-disclosures details{
  border:0;border-radius:0;border-block-start:1px solid var(--nj-line);
  margin:0;padding:0;background:#fff
}
.nj-role-list details:last-child,.nj-site-disclosures details:last-child{border-block-end:1px solid var(--nj-line)}
.nj-role-list summary,.nj-site-disclosures summary,.nj-compare summary{
  display:flex;align-items:center;justify-content:space-between;gap:1rem;padding-block:.8rem;
  min-height:3.2rem;list-style:none
}
.nj-role-list summary::-webkit-details-marker,.nj-site-disclosures summary::-webkit-details-marker,.nj-compare summary::-webkit-details-marker{display:none}
.nj-role-list summary::after,.nj-site-disclosures summary::after,.nj-compare summary::after{
  content:"";width:.55rem;height:.55rem;border:solid var(--nj-green-700);border-width:0 1.5px 1.5px 0;
  margin-inline-end:.35rem;transform:translateY(-.13rem) rotate(45deg)
}
details[open]>summary::after{transform:translateY(.13rem) rotate(225deg)}
.nj-site summary:hover{color:var(--nj-green-700)}
.nj-editorial details>a{display:inline-flex;align-items:center;min-height:2.75rem;font-weight:600;margin-block-end:.45rem}
.nj-use .nj-role-list summary{font-size:clamp(1.08rem,1.6vw,1.4rem)}
.nj-role{
  display:grid;grid-template-columns:minmax(0,.65fr) minmax(0,1fr);align-items:center;
  gap:clamp(1rem,5vw,5rem);padding:clamp(1rem,4vw,3rem);
  margin-block-end:.9rem;border:1px solid var(--nj-line);border-radius:1rem;background:#fff
}
.nj-site-pricing{gap:0;grid-template-columns:repeat(3,minmax(0,1fr));border-block:1px solid var(--nj-line)}
.nj-site-pricing .nj-site-card{border:0;border-radius:0;padding:clamp(1.15rem,3vw,2.6rem)}
.nj-site-pricing .nj-site-card+article{border-inline-start:1px solid var(--nj-line)}
.nj-site-pricing .nj-site-card h2,.nj-site-pricing .nj-site-card h3{font-size:1.2rem;letter-spacing:0}
.nj-site-pricing .nj-price{font-size:clamp(1.25rem,2.6vw,2.2rem);line-height:1.2;margin-block:.4rem .85rem}
.nj-site-pricing .nj-price span{display:block;margin-block-start:.35rem}
.nj-site-pricing .nj-site-card:nth-child(2){box-shadow:inset 0 2px var(--nj-gold)}
.nj-site-download{
  padding:clamp(1.5rem,4.7vw,4rem);background:#fff;border:1px solid var(--nj-line);border-radius:1.4rem
}
.nj-site-download h2{margin-block-end:.65rem!important}
.nj-site-faq{display:grid;grid-template-columns:minmax(0,.65fr) minmax(0,1fr);gap:clamp(1rem,5vw,5rem)}
.nj-preinscription{
  display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1fr);align-items:center;
  gap:clamp(1.4rem,5vw,5rem);padding:clamp(1.2rem,5vw,4.5rem);border-radius:1.5rem;
  color:#f7faf8;background:linear-gradient(135deg,#0c3d33,#112b25)
}
.nj-site .nj-preinscription h2{color:#fff;margin-block:0 1rem}
.nj-preinscription a{color:#f5d99c}
.nj-preinscription a:focus-visible{outline-color:#fff}
.nj-preinscription .panel{color:var(--nj-text);margin:0;border-radius:1rem;padding:clamp(.85rem,2.2vw,1.65rem)}
.nj-preinscription form{margin:0}
.nj-preinscription .check{align-items:flex-start;gap:.6rem;margin-block:1rem;line-height:1.5}
.nj-preinscription input[type=checkbox]{flex:none}
.nj-pre-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem 1rem}
.nj-pre-fields label{margin-block-end:.25rem}
.nj-demo-note{margin-block:1.25rem 0;color:var(--nj-muted);font-size:.9rem}
.nj-compare{padding-inline:1rem;border:1px solid var(--nj-line);border-radius:.8rem}
.nj-compare:has(input[name="differences"]:checked) tr[data-common]{display:none}
.nj-site-features article{
  display:grid;grid-template-columns:2rem minmax(0,.75fr) minmax(0,1fr);align-items:baseline;gap:1.3rem;
  padding-block:1.1rem;border-block-start:1px solid var(--nj-line);scroll-margin-block:1rem
}
.nj-site-features article:last-child{border-block-end:1px solid var(--nj-line)}
.nj-site-features :is(h2,p){margin:0}
.nj-line-icon{color:var(--nj-green-700)}
.nj-site-features article:target{border-block-start-color:var(--nj-green-700);background:#f7faf8}
.nj-site-guide{max-width:54rem;border-block-start:1px solid var(--nj-line)}
.nj-site-guide h2{font-size:clamp(1.35rem,2.7vw,2.1rem);margin-block-start:1.8rem}
.nj-site-guide li+li{margin-block-start:.5rem}
.nj-site-help{padding-block-start:1.35rem}
.nj-site .nj-licence-footer{padding-inline:max(var(--nj-site-gutter),calc((100% - var(--nj-site-width))/2))}
@media(min-width:55rem){
  .nj-site .nj-licence-bar>.nj-site-language{order:1}
  .nj-site .nj-licence-bar>.nj-site-nav-cta{order:2}
}
@media(max-width:54.99rem){
  .nj-site .nj-licence-bar{gap:.25rem .5rem}
  .nj-site .nj-licence-bar>.nj-site-menu{flex-basis:100%;justify-content:space-between;gap:0;margin-block-start:.2rem}
  .nj-site .nj-licence-bar>.nj-site-menu a{font-size:.87rem;padding-inline:.15rem}
  .nj-site .nj-site-hero{grid-template-columns:1fr;gap:1.5rem}
  .nj-site .nj-site-hero h1{max-width:17ch}
  .nj-site .nj-site-hero .nj-lead{max-width:44ch}
  .nj-site .nj-site-hero .nj-actions{margin-block:1.1rem .75rem}
}
@media(max-width:42rem){
  .nj-site .nj-licence-bar{padding-block:.5rem .15rem}
  .nj-site .nj-licence-bar .nj-logo{width:105px;height:35px}
  .nj-site .nj-licence-bar>.nj-site-menu a{font-size:.83rem}
  .nj-site .nj-site-language{font-size:.86rem}
  .nj-site .nj-site-hero h1{margin-block-end:.9rem}
  .nj-hero-audience{margin-block-end:.8rem}
  .nj-site :is(.nj-section-lead,.nj-role,.nj-step-panel,.nj-editorial,.nj-preinscription,.nj-site-faq){display:grid;grid-template-columns:minmax(0,1fr);gap:1.15rem}
  .nj-site .nj-step-panel{display:none}
  .nj-site .nj-section-lead p{font-size:1rem}
  .nj-step-controls label{flex-direction:column;gap:.3rem;font-size:.75rem;line-height:1.2;text-align:center}
  .nj-step-controls .nj-icon{width:1rem;height:1rem}
  .nj-editorial>img{aspect-ratio:3/2}
  .nj-site-pricing,.nj-pre-fields{grid-template-columns:minmax(0,1fr)}
  .nj-site-pricing .nj-site-card+article{border-inline-start:0;border-block-start:1px solid var(--nj-line)}
  .nj-pre-submit{width:100%}
  .nj-site-features article{grid-template-columns:1.4rem minmax(0,1fr);gap:.35rem .75rem}
  .nj-site-features article p{grid-column:2}
}
@media(max-width:24rem){
  .nj-site .nj-licence-bar{padding-inline:.85rem}
  .nj-site .nj-site-nav-cta{font-size:.86rem;padding-inline:.76rem}
  .nj-site .nj-site-hero .nj-btn{padding-inline:.83rem;font-size:.9rem}
  .nj-product-links .nj-icon{width:.9rem;height:.9rem}
}
@media(max-width:36rem){
  .nj-product-frame picture{display:block;overflow:hidden}
  .nj-product-frame picture img{margin-block-start:-25%}
  [dir=rtl] .nj-product-frame picture img{margin-block-start:-16%}
}
@media(prefers-reduced-motion:no-preference){
  .nj-site :is(.nj-btn,.nj-site-nav-cta,summary,.nj-product-links a,.nj-step-controls label){
    transition:background-color .18s,color .18s,border-color .18s
  }
  .nj-step-panel,.nj-role-list details[open]>.nj-role{animation:nj-section-in .22s ease-out}
  @keyframes nj-section-in{from{transform:translateY(.25rem)}to{transform:none}}
}
`;
