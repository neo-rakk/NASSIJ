// The one stylesheet of NASSIJ. Every address in it is relative to the sheet, so it serves under any sub-folder.
const tokens = `
:root{
--nj-green-900:#073633;--nj-green-700:#134c46;--nj-green-100:#dcebe6;--nj-gold:#cc9848;--nj-gold-100:#f8eeda;
--nj-bg:#f7f8f5;--nj-surface:#fff;--nj-text:#20312f;--nj-muted:#4f615d;--nj-line:#dbe0da;--nj-field:#71857f;
--nj-ok:#1d6b45;--nj-ok-bg:#e3f2e8;--nj-warn:#6f4b00;--nj-warn-bg:#fdf0cf;--nj-danger:#8f2323;--nj-danger-bg:#fdeaea;
--nj-focus:#1d5fba;--nj-radius:.6rem;--nj-shadow:0 1px 2px rgb(7 54 51/8%);
--nj-space-1:.25rem;--nj-space-2:.5rem;--nj-space-3:.75rem;--nj-space-4:1rem;--nj-space-5:1.5rem;--nj-space-6:2.25rem;
--accent:var(--nj-green-700)}`;

const fonts = (path: string) => [['', 400, 'Regular'], ['', 600, 'SemiBold']].map(([, weight, name]) => `
@font-face{font-family:"Nassij Sans";font-weight:${weight};font-display:swap;src:url("${path}IBMPlexSans-${name}.woff2") format("woff2")}
@font-face{font-family:"Nassij Sans";font-weight:${weight};font-display:swap;src:url("${path}IBMPlexSansArabic-${name}.woff2") format("woff2");
unicode-range:U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF}`).join('');

const base = `
*{box-sizing:border-box}[hidden]{display:none!important}
html{font:100%/1.55 "Nassij Sans",system-ui,"Segoe UI",Tahoma,sans-serif;color:var(--nj-text);background:var(--nj-bg);
-webkit-text-size-adjust:100%}
html[lang=ar]{line-height:1.75}
body{margin:0}
a{color:var(--nj-green-700);text-underline-offset:.22em}a:hover{color:var(--nj-green-900)}
h1,h2,h3{line-height:1.25;font-weight:600;color:var(--nj-green-900);text-wrap:balance}
h1{font-size:clamp(1.5rem,3.2vw,2rem);margin:0 0 var(--nj-space-5)}h2{font-size:1.15rem;margin:var(--nj-space-5) 0 var(--nj-space-3)}
h3{font-size:1rem}
p,ul,ol{margin-block:0 var(--nj-space-3)}li{overflow-wrap:anywhere}bdi{unicode-bidi:isolate}
code,.digest{display:block;overflow-wrap:anywhere}
:focus-visible{outline:3px solid var(--nj-focus);outline-offset:2px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.trap{position:absolute;inset-inline-start:-200vw}
.nj-skip{position:absolute;inset-inline-start:var(--nj-space-3);top:-4rem;background:var(--nj-surface);padding:var(--nj-space-2) var(--nj-space-4);z-index:20}
.nj-skip:focus{top:var(--nj-space-3)}`;

const controls = `
form{margin-block-start:var(--nj-space-4)}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:var(--nj-space-4)}
label:not(.check),.field{display:grid;gap:var(--nj-space-1);font-weight:600;font-size:.95rem;margin-block-end:var(--nj-space-3);min-width:0}
.field label{margin:0}
input,select,textarea,button{font:inherit}
input:not([type=checkbox],[type=radio]),select,textarea{width:100%;max-width:100%;border:1px solid var(--nj-field);border-radius:.4rem;
padding:.5rem .65rem;color:inherit;background:var(--nj-surface);min-height:2.75rem;font-weight:400}
textarea{min-height:6rem;resize:vertical}
input[type=checkbox],input[type=radio]{width:1.15rem;height:1.15rem;accent-color:var(--nj-green-700)}
input[type=color]{max-width:5rem;padding:.2rem}
.check{display:flex;gap:var(--nj-space-2);align-items:center;min-height:2.75rem}
fieldset,.panel{border:1px solid var(--nj-line);border-radius:var(--nj-radius);background:var(--nj-surface);box-shadow:var(--nj-shadow);
margin:0 0 var(--nj-space-4);padding:var(--nj-space-5);min-width:0}
legend{font-weight:600;color:var(--nj-green-900);padding-inline:var(--nj-space-2)}
.panel>h2:first-child,.panel>h3:first-child{margin-block-start:0}
button,.nj-btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--nj-space-2);min-height:2.75rem;padding:.5rem 1.1rem;
border:1px solid var(--nj-green-900);border-radius:.45rem;background:var(--nj-green-700);color:#fff;font-weight:600;cursor:pointer;
text-decoration:none}
button:hover,.nj-btn:hover{background:var(--nj-green-900);color:#fff}
button:disabled{opacity:.55;cursor:default}
.nj-btn.is-secondary{background:var(--nj-surface);color:var(--nj-green-900);border-color:var(--nj-field)}
.nj-btn.is-secondary:hover{background:var(--nj-green-100)}
.nj-btn.is-danger{background:var(--nj-danger);border-color:var(--nj-danger)}
summary{cursor:pointer;font-weight:600;padding-block:var(--nj-space-2);color:var(--nj-green-900)}
details:not(.nj-menu){margin-block-end:var(--nj-space-3)}
.wizard-nav{display:flex;gap:var(--nj-space-3);margin-block:var(--nj-space-4)}
.wizard-nav button:first-child{background:var(--nj-surface);color:var(--nj-green-900)}`;

const components = `
.scroll{overflow-x:auto;margin-block-end:var(--nj-space-4);background:var(--nj-surface);border:1px solid var(--nj-line);border-radius:var(--nj-radius)}
table{border-collapse:collapse;width:100%;background:var(--nj-surface);font-variant-numeric:tabular-nums}
caption{font-weight:600;text-align:start;padding:var(--nj-space-3) var(--nj-space-4);color:var(--nj-green-900)}
th,td{border-block-start:1px solid var(--nj-line);padding:var(--nj-space-2) var(--nj-space-4);text-align:start;vertical-align:top}
thead th{background:var(--nj-bg);font-size:.875rem;color:var(--nj-muted)}
.notice,.error,.success{padding:var(--nj-space-3) var(--nj-space-4);border-inline-start:4px solid;border-radius:.3rem;margin-block-end:var(--nj-space-4)}
.notice{background:var(--nj-warn-bg);color:var(--nj-warn)}.error{background:var(--nj-danger-bg);color:var(--nj-danger)}
.success{background:var(--nj-ok-bg);color:var(--nj-ok)}
.nj-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:var(--nj-space-4);align-items:start}
.nj-card{background:var(--nj-surface);border:1px solid var(--nj-line);border-radius:var(--nj-radius);box-shadow:var(--nj-shadow);
padding:var(--nj-space-5);min-width:0}
.nj-card>h2{margin-block-start:0;font-size:1.05rem}
.nj-card>ul,.nj-card>ol{list-style:none;padding:0;margin:0}
.nj-card li{padding-block:var(--nj-space-2);border-block-start:1px solid var(--nj-line)}
.nj-part{margin-block-end:var(--nj-space-4);scroll-margin-block-start:var(--nj-space-4)}
.nj-part .panel,.nj-part fieldset{box-shadow:none;background:var(--nj-bg)}
.nj-card-foot{margin-block-start:var(--nj-space-3);color:var(--nj-muted)}.nj-card-foot p:last-child{margin:0}
.nj-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr));gap:var(--nj-space-3);list-style:none;
padding:0;margin-block-end:var(--nj-space-5)}
.nj-stat{background:var(--nj-surface);border:1px solid var(--nj-line);border-radius:var(--nj-radius);border-block-start:3px solid var(--nj-green-700)}
.nj-stat.is-warn{border-block-start-color:var(--nj-gold)}.nj-stat.is-danger{border-block-start-color:var(--nj-danger)}
.nj-stat>a,.nj-stat:not(:has(a)){display:block;padding:var(--nj-space-3) var(--nj-space-4);text-decoration:none;color:inherit}
.nj-stat strong{display:block;font-size:1.75rem;line-height:1.2;color:var(--nj-green-900);font-variant-numeric:tabular-nums}
.nj-stat span{font-size:.9rem;color:var(--nj-muted)}
.nj-badge{display:inline-block;padding:0 .55rem;border-radius:99rem;font-size:.8rem;font-weight:600;background:var(--nj-green-100);color:var(--nj-green-900)}
.nj-badge.is-ok{background:var(--nj-ok-bg);color:var(--nj-ok)}.nj-badge.is-warn{background:var(--nj-warn-bg);color:var(--nj-warn)}
.nj-badge.is-danger{background:var(--nj-danger-bg);color:var(--nj-danger)}
.nj-empty{color:var(--nj-muted);padding-block:var(--nj-space-2)}
.nj-steps{display:flex;flex-wrap:wrap;gap:var(--nj-space-2);list-style:none;padding:0;counter-reset:step}
.nj-steps li{counter-increment:step;display:flex;align-items:center;gap:var(--nj-space-2);color:var(--nj-muted);margin-inline-end:var(--nj-space-3)}
.nj-steps li::before{content:counter(step);display:grid;place-items:center;width:1.75rem;height:1.75rem;border-radius:50%;
border:1px solid var(--nj-field);background:var(--nj-surface);font-size:.85rem}
.nj-steps li.is-done::before{background:var(--nj-green-100);border-color:var(--nj-green-700)}
.nj-steps li[aria-current=step]{color:var(--nj-green-900);font-weight:600}
.nj-steps li[aria-current=step]::before{background:var(--nj-green-900);border-color:var(--nj-green-900);color:#fff}
.nj-toolbar{display:flex;flex-wrap:wrap;align-items:end;gap:var(--nj-space-3)}.nj-toolbar label{margin:0}
.nj-pagination{display:flex;gap:var(--nj-space-3);margin-block:var(--nj-space-4)}
.nj-chips{display:flex;flex-wrap:wrap;gap:var(--nj-space-2);list-style:none;padding:0}
.nj-chips a{display:inline-flex;align-items:center;min-height:2.75rem;padding-inline:var(--nj-space-4);border:1px solid var(--nj-line);
border-radius:99rem;background:var(--nj-surface);text-decoration:none;font-weight:600}
.nj-dialog{border:1px solid var(--nj-line);border-radius:var(--nj-radius);padding:var(--nj-space-5);max-width:min(30rem,92vw);color:inherit}
.nj-dialog::backdrop{background:rgb(7 54 51/45%)}
.nj-dialog div{display:flex;gap:var(--nj-space-3);flex-wrap:wrap}
[aria-busy=true]::after{content:"";display:inline-block;width:1rem;height:1rem;margin-inline-start:var(--nj-space-2);border-radius:50%;
border:2px solid currentColor;border-inline-end-color:transparent;animation:nj-spin .8s linear infinite}
@keyframes nj-spin{to{rotate:360deg}}
@media (prefers-reduced-motion:reduce){*,::before,::after{animation-duration:0s!important;transition-duration:0s!important}}`;

// The application frame: deep-green side column, gold thread on the current entry, woven band under the name.
const shell = `
.nj-brand{display:inline-flex;align-items:center;gap:var(--nj-space-2);font-weight:600;font-size:1.3rem;letter-spacing:.06em;
color:var(--nj-green-900);text-decoration:none}
html[lang=ar] .nj-brand{letter-spacing:0;font-size:1.5rem}
.nj-brand img{height:2.5rem;width:auto;max-width:100%}.nj-brand .nj-emblem{display:none}
.nj-weave{flex:none;height:.5rem;background:repeating-linear-gradient(90deg,var(--nj-gold) 0 .5rem,transparent .5rem 1rem) top/100% 50% no-repeat,
repeating-linear-gradient(90deg,transparent 0 .5rem,var(--nj-gold) .5rem 1rem) bottom/100% 50% no-repeat}
.nj-frame{display:flex;min-height:100vh;align-items:stretch}
.nj-side{display:flex;flex-direction:column;gap:var(--nj-space-3);background:var(--nj-green-900);color:#e8f0ed;padding:var(--nj-space-4) 0;
border:0;margin:0;overflow-y:auto}
/* The official logo keeps its colours: on the deep green column it sits on a white plate. */
.nj-side .nj-brand{color:#fff;margin-inline:var(--nj-space-3);padding:var(--nj-space-2) var(--nj-space-3)}
.nj-side .nj-brand:has(img){background:#fff;border-radius:.5rem;justify-content:center}
.nj-side:not(:popover-open){display:none}
.nj-side:popover-open{inset-block:0;inset-inline:0 auto;width:min(19rem,85vw);height:100%;box-shadow:0 0 2rem rgb(0 0 0/35%)}
.nj-side::backdrop{background:rgb(7 54 51/45%)}
.nj-side .nj-group{margin:0}
.nj-side .nj-group p{margin:var(--nj-space-3) 0 var(--nj-space-1);padding-inline:var(--nj-space-4);font-size:.8rem;color:#a9c3bc}
.nj-side ul{list-style:none;margin:0;padding:0}
.nj-side a:not(.nj-brand){display:flex;align-items:center;gap:var(--nj-space-3);min-height:2.75rem;padding-inline:var(--nj-space-4);
color:#e8f0ed;text-decoration:none;border-inline-start:3px solid transparent}
.nj-side a:not(.nj-brand):hover{background:var(--nj-green-700)}
.nj-side a[aria-current=page]{background:var(--nj-green-700);border-inline-start-color:var(--nj-gold);color:#fff;font-weight:600}
.nj-side :focus-visible{outline-color:var(--nj-gold);outline-offset:-3px}
.nj-icon{width:1.25rem;height:1.25rem;flex:none}
.nj-body{flex:1;display:flex;flex-direction:column;min-width:0}
.nj-top{display:flex;align-items:center;gap:var(--nj-space-3);flex-wrap:wrap;background:var(--nj-surface);border-block-end:1px solid var(--nj-line);
padding:var(--nj-space-2) var(--nj-space-4);min-height:3.75rem}
.nj-org{font-weight:600;margin-inline-end:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.nj-icon-button{display:inline-flex;align-items:center;justify-content:center;gap:var(--nj-space-1);min-width:2.75rem;min-height:2.75rem;
padding:0 var(--nj-space-2);background:transparent;border:1px solid transparent;color:var(--nj-green-900);border-radius:.45rem;text-decoration:none}
.nj-icon-button:hover,button.nj-icon-button:hover{background:var(--nj-green-100);color:var(--nj-green-900)}
.nj-collapse{display:none}
.nj-lang{display:flex;gap:var(--nj-space-1);margin:0}
.nj-lang a{display:inline-flex;align-items:center;min-height:2.75rem;padding-inline:var(--nj-space-2);text-decoration:none}
.nj-lang a[aria-current=true]{font-weight:600;border-block-end:2px solid var(--nj-gold);color:var(--nj-green-900)}
.nj-menu{position:relative}
.nj-menu summary{list-style:none;display:flex;align-items:center;gap:var(--nj-space-2);min-height:2.75rem;padding-inline:var(--nj-space-2)}
.nj-menu summary::-webkit-details-marker{display:none}
.nj-menu>div{position:absolute;inset-inline-end:0;z-index:10;background:var(--nj-surface);border:1px solid var(--nj-line);
border-radius:var(--nj-radius);box-shadow:0 .5rem 1.5rem rgb(7 54 51/18%);padding:var(--nj-space-3);min-width:14rem}
.nj-menu>div a{display:block;padding-block:var(--nj-space-2)}.nj-menu form{margin:var(--nj-space-2) 0 0}.nj-menu button{width:100%}
.nj-user-name{display:none}
.nj-crumbs{font-size:.875rem;color:var(--nj-muted);margin-block-end:var(--nj-space-2)}
main{width:100%;max-width:76rem;margin-inline:auto;padding:var(--nj-space-5) var(--nj-space-4) 4rem;min-width:0}
@media (min-width:56rem){
.nj-side:not(:popover-open),.nj-side:popover-open{display:flex;position:sticky;inset:0 auto auto;width:16rem;height:100vh;flex:none;box-shadow:none}
.nj-menu-button,.nj-close{display:none}.nj-collapse{display:inline-flex}
.nj-frame{background:linear-gradient(to right,var(--nj-green-900) 16rem,transparent 16rem)}
[dir=rtl] .nj-frame{background:linear-gradient(to left,var(--nj-green-900) 16rem,transparent 16rem)}
[data-collapsed] .nj-frame{background-size:4.25rem 100%;background-repeat:no-repeat}
[dir=rtl][data-collapsed] .nj-frame{background-position:right}
.nj-side>*{flex:none}
.nj-user-name{display:inline}
main{padding-inline:var(--nj-space-6)}
[data-collapsed] .nj-side:not(:popover-open){width:4.25rem}
[data-collapsed] .nj-side .nj-label,[data-collapsed] .nj-side .nj-group p,[data-collapsed] .nj-side .nj-brand span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
[data-collapsed] .nj-side .nj-brand{justify-content:center;margin-inline:var(--nj-space-2);padding:var(--nj-space-1);min-height:2.25rem}
[data-collapsed] .nj-side .nj-brand:has(.nj-emblem) .nj-logo{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
[data-collapsed] .nj-side .nj-brand .nj-emblem{display:block;height:2.25rem}
[data-collapsed] .nj-side a:not(.nj-brand){justify-content:center;padding:0}
}
.nj-close{align-self:flex-end;margin-inline-end:var(--nj-space-2);color:#fff}
.nj-side .nj-close:hover{background:var(--nj-green-700);color:#fff}
/* Without a session: one column under the product name. */
.bar{display:flex;justify-content:space-between;align-items:center;gap:var(--nj-space-4);flex-wrap:wrap;
padding:var(--nj-space-3) max(4vw,1rem);background:var(--nj-surface);border-block-end:1px solid var(--nj-line)}
.bar nav{display:flex;gap:var(--nj-space-3)}
.brand{display:inline-flex;align-items:center;gap:var(--nj-space-2);font-weight:600;text-decoration:none;color:var(--nj-green-900)}
body.nj-plain>main{max-width:46rem}
@media print{.nj-side,.nj-top,button{display:none!important}}`;

// Public presentation pages and record sheets.
const site = `
.nj-grid{margin-block-end:var(--nj-space-4)}
body.nj-site>main{max-width:81rem;padding-block-start:clamp(1.25rem,4vw,3.5rem)}
.bar .nj-site-menu{flex-wrap:wrap;align-items:center}
.nj-site-menu a{display:inline-flex;align-items:center;min-height:2.75rem;text-decoration:none}
.nj-site-menu a[aria-current=page]{font-weight:600;border-block-end:2px solid var(--nj-gold)}
.nj-licence-bar{padding-inline:max(1rem,calc((100% - 76.5rem) / 2))}
.nj-licence-bar .nj-site-menu a{padding-inline:.65rem}
.nj-licence-bar .nj-site-menu a[data-account]{font-weight:600}
.nj-licence-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;
padding:1.4rem max(1rem,calc((100% - 76.5rem) / 2));border-block-start:1px solid var(--nj-line);background:var(--nj-surface)}
.nj-licence-footer nav{display:flex;flex-wrap:wrap;gap:0 1.25rem}
.nj-licence-footer nav a{display:inline-flex;align-items:center;min-height:2.75rem}
.nj-site>main>h1,.nj-licence h1{font-size:clamp(1.85rem,4vw,3rem)}
.nj-site-hero{display:grid;align-items:center;gap:clamp(1.5rem,4vw,4.5rem);border-radius:1.5rem;
padding:clamp(1.2rem,4vw,4.25rem);background:linear-gradient(135deg,#073633,#134c46);color:#f5faf7}
.nj-site-hero h1{font-size:clamp(2rem,4.4vw,4.4rem);line-height:1.07;color:#fff;text-wrap:initial;max-width:17ch}
[dir=rtl] .nj-site-hero h1{line-height:1.36;max-width:19ch}
.nj-site-hero .nj-lead{color:#e1eee8;max-width:34rem;margin-block-end:0}
.nj-site-hero .nj-actions{margin-block-end:0}
.nj-site-hero .nj-btn:not(.is-secondary){background:#f3d598;border-color:#f3d598;color:var(--nj-green-900)}
.nj-site-hero .nj-btn:not(.is-secondary):hover{background:#fff0cf}
.nj-site-hero :focus-visible{outline-color:#fff}
.nj-site-preview{margin:0;padding:clamp(.8rem,2.45vw,2.3rem);border:1px solid #88a69b;border-radius:1.1rem;
background:repeating-linear-gradient(135deg,#1c5750 0 1px,#164d46 1px 12px)}
.nj-site-preview figcaption{margin-block-end:1rem;color:#fff;font-weight:600}
.nj-site-preview ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;list-style:none;padding:0;margin:0}
.nj-site-preview a{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:.7rem;
min-height:5.25rem;height:100%;padding:clamp(.65rem,1.4vw,1.2rem);background:#fafbf7;color:var(--nj-green-900);
border-radius:.6rem;font-weight:600;text-decoration:none}
.nj-site-preview a:hover{background:#f8eeda}
.nj-site-preview .nj-icon{color:var(--nj-green-700);width:1.5rem;height:1.5rem}
.nj-site-section{margin-block-start:clamp(2.5rem,6vw,5.5rem);scroll-margin-block:1rem}
.nj-site-section>h2,.nj-site-download h2{font-size:clamp(1.5rem,3vw,2.5rem);margin-block:0 1.1rem;text-wrap:wrap}
.nj-site-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:1rem}
.nj-site-card{background:var(--nj-surface);border:1px solid var(--nj-line);border-radius:1rem;
padding:clamp(1rem,2.4vw,1.8rem);min-width:0;scroll-margin-block:1rem}
.nj-site-card:target{outline:2px solid var(--nj-green-700);outline-offset:2px}
.nj-site-card h2,.nj-site-card h3{font-size:1.2rem;margin-block:.8rem .55rem;text-wrap:wrap}
.nj-site-card p:last-child{margin-block-end:0}
.nj-site-icon{display:inline-grid;place-items:center;width:2.65rem;aspect-ratio:1;border-radius:.6rem;
background:var(--nj-green-100);color:var(--nj-green-900)}
.nj-site-audiences .nj-site-card{background:#eff5f0}
.nj-site-pricing .nj-site-card{display:flex;flex-direction:column;border-block-start:3px solid var(--nj-gold)}
.nj-site-pricing :is(h2,h3){margin-block-start:0}
.nj-site-pricing .nj-btn{align-self:flex-start;margin-block-start:auto}
.nj-site-offer-status{color:var(--nj-muted);font-weight:600;margin-block-start:auto}
.nj-site-download{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:1rem;
padding:clamp(1.15rem,3vw,2.5rem);background:#eaf2ec;border-radius:1rem}
.nj-site-download p,.nj-site-download .nj-actions{margin:0}
.nj-site-disclosures{max-width:54rem}
.nj-site-disclosures details{border:1px solid var(--nj-line);border-radius:.7rem;background:var(--nj-surface);padding-inline:1rem}
.nj-site-disclosures summary{min-height:2.75rem;padding-block:.7rem}
.nj-site-disclosures ol{padding-inline-start:1.35rem}
.nj-licence .nj-top{border-block-end:2px solid var(--nj-gold)}
.nj-licence .panel,.nj-licence .nj-card{border-radius:.85rem}
@media(min-width:55rem){.nj-site-hero{grid-template-columns:1.1fr minmax(0,.9fr)}}
@media(min-width:65rem){.nj-site-features{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:42rem){.nj-licence-bar{gap:.35rem}
.nj-licence-bar .nj-site-menu{column-gap:.2rem}
.nj-licence-bar .nj-site-menu a{padding-inline:.45rem}
.nj-site-preview a{overflow-wrap:anywhere}
.nj-licence .nj-top{display:grid;grid-template-columns:auto minmax(0,1fr) auto;
grid-template-areas:"toggle organisation account" ". language ." ;gap:0 .55rem}
.nj-licence .nj-menu-button{grid-area:toggle}
.nj-licence .nj-org{grid-area:organisation;margin:0}
.nj-licence .nj-top .nj-menu{grid-area:account;justify-self:end}
.nj-licence .nj-lang{grid-area:language}}
@media(min-width:22rem) and (max-width:42rem){
.nj-licence .nj-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
.nj-licence .nj-stat{overflow-wrap:anywhere}}
.nj-lead{font-size:1.2rem;max-width:42rem;color:var(--nj-muted)}
.nj-actions{display:flex;flex-wrap:wrap;gap:var(--nj-space-3);margin-block:var(--nj-space-5) var(--nj-space-6)}
.nj-price{font-size:1.75rem;font-weight:600;color:var(--nj-green-900);margin:0 0 var(--nj-space-2)}
.nj-price span{font-size:.9rem;font-weight:400;color:var(--nj-muted)}
.nj-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:var(--nj-space-1) var(--nj-space-4)}
.nj-facts dt{color:var(--nj-muted)}.nj-facts dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.nj-card{overflow-wrap:anywhere}
.nj-checks{list-style:none;padding:0}.nj-checks li{display:flex;gap:var(--nj-space-3);align-items:baseline;padding-block:var(--nj-space-2);border-block-start:1px solid var(--nj-line)}
.nj-checks .nj-badge{flex:none}
.nj-setup dd{margin-block-end:var(--nj-space-2)}
@media (max-width:40rem){.nj-setup .nj-steps{gap:var(--nj-space-1)}.nj-setup .nj-steps li:not([aria-current=step]){font-size:0;margin:0}}
output{display:block;font-family:monospace;font-size:1.1rem;padding:var(--nj-space-3);background:var(--nj-green-100);direction:ltr;overflow-wrap:anywhere;margin-block-end:var(--nj-space-4)}`;

export const stylesheet = (fontPath = 'ui/fonts/') => fonts(fontPath) + tokens + base + controls + components + shell + site;
