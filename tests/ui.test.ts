// The shared interface layer: escaping, the menu built from rights, the frame, and addresses usable in a sub-folder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { page } from '../apps/nassij/src/view.ts';
import { publicPage } from '../apps/licence-server/src/layout.ts';
import { navigationFor } from '../apps/nassij/src/shell/navigation.ts';
import type { Rights } from '../apps/nassij/src/shell/navigation.ts';
import { badge, card, pagination, sections, stats, steps, table, toolbar } from '../packages/ui/src/kit.ts';
import { frame, htmlDocument } from '../packages/ui/src/shell.ts';
import { stylesheet } from '../packages/ui/src/styles.ts';

const rights = (values: Partial<Rights> = {}): Rights =>
  ({ technical: false, broad: new Set(), any: new Set(), coach: false, club: false, settings: false, ...values });
const addresses = (values: Partial<Rights>) =>
  navigationFor(rights(values)).flatMap((group) => group.items.map((item) => item.href));
const held = (...permissions: string[]) => ({ broad: new Set(permissions), any: new Set(permissions) });

test('menu : un membre sans mandat ne voit que son espace', () => {
  assert.deepEqual(addresses({}), ['/dashboard', '/notifications', '/identity', '/identity/privacy', '/family', '/activities/mine', '/finance/mine', '/cards']);
});

test('menu : les fonctions cumulées s’additionnent sans doublon', () => {
  const menu = addresses({ ...held('finance.record', 'activities.manage', 'governance.read'), club: true, coach: true });
  for (const address of ['/finance', '/activities', '/activities/offers', '/activities/grades', '/governance']) {
    assert.ok(menu.includes(address), address);
  }
  assert.equal(new Set(menu).size, menu.length);
  assert.ok(!menu.includes('/activities/applications'));
  assert.ok(!menu.includes('/communication'));
});

test('menu : grades réservés aux clubs, mandat d’un seul organe limité à la gouvernance', () => {
  assert.ok(!addresses(held('activities.manage')).includes('/activities/grades'));
  const organ = addresses({ any: new Set(['meeting.record', 'finance.read']) });
  assert.ok(organ.includes('/governance'));
  assert.ok(!organ.includes('/finance'));
  assert.deepEqual(addresses({ technical: true }), ['/edition', '/private', '/private/audit']);
  assert.ok(addresses(held('governance.manage')).includes('/edition'));
  assert.ok(!addresses(held('family.manage', 'activities.manage')).includes('/edition'));
});

test('gabarit : rubrique active, valeurs échappées et préfixe de sous-répertoire', () => {
  const html = frame('ar', {
    base: '/nassij', home: '/dashboard', organisation: '<Club>', user: 'A & B', unread: 3, notifications: '/notifications',
    logout: '/logout', navigation: navigationFor(rights(held('activities.manage'))),
  }, '/activities/groups/1', '<p>contenu</p>');
  assert.match(html, /href="\/nassij\/activities\?lang=ar"[^>]*aria-current="page"/);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1);
  assert.match(html, /&lt;Club&gt;/);
  assert.match(html, /A &amp; B/);
  assert.doesNotMatch(html, /(href|action)="\/(?!nassij)/);
  const document = htmlDocument('ar', { title: 'T', body: html, base: '/nassij' });
  assert.match(document, /<html lang="ar" dir="rtl">/);
  assert.match(document, /href="\/nassij\/ui\/ui\.css\?v=[0-9a-f]{12}"/);
  // The official logo of the language, and the emblem for the collapsed column.
  assert.match(html, /src="\/nassij\/ui\/brand\/logo-ar\.webp" alt="نسيج"/);
  assert.match(html, /class="nj-emblem" src="\/nassij\/ui\/brand\/emblem\.png" alt=""/);
  assert.match(document, /rel="apple-touch-icon" href="\/nassij\/ui\/brand\/icon-touch\.png"/);
  // The sheet only points beside itself.
  assert.doesNotMatch(stylesheet('fonts/'), /url\("?(\/|https?:)/);
});

test('composants : texte échappé et navigation de liste', () => {
  assert.match(card('<x>', 'corps'), /<h2>&lt;x&gt;<\/h2>corps/);
  assert.match(stats([{ label: '"', value: '<', tone: 'warn' }]), /is-warn.*&lt;.*&quot;/);
  assert.equal(badge('<', 'ok'), '<span class="nj-badge is-ok">&lt;</span>');
  assert.match(table('Titre', ['<a>'], [['<b>gras</b>']]), /&lt;a&gt;.*<td><b>gras<\/b>/);
  assert.match(steps('fr', ['Un', 'Deux'], 1), /is-done">Un<\/li><li aria-current="step">Deux/);
  assert.match(toolbar('/liste', '', 'Chercher'), /method="get" action="\/liste"/);
  assert.equal(pagination('fr', 1, false, String), '');
  assert.match(pagination('fr', 2, true, (page) => '?page=' + page), /href="\?page=1">Précédent.*href="\?page=3">Suivant/s);
});

test('écran long : une carte par titre de premier niveau, un titre dans une alerte reste en place', () => {
  const alert = '<div class="notice"><h2>Alerte</h2><p>x<br></p></div>';
  const html = sections('fr', alert + '<h2>Un</h2><input value="a>b"><h2>Deux</h2><p>y</p><h2>Trois</h2>');
  assert.ok(html.startsWith(alert + '<nav'));
  assert.equal(html.match(/<section /g)?.length, 3);
  assert.ok(html.includes('<a href="#part-2">Deux</a>'));
  assert.equal(sections('fr', '<p>sans titre</p>'), '<p>sans titre</p>');
});


test('ED-006 : repères clavier et langue des gabarits publics FR/AR', () => {
  for (const lang of ['fr', 'ar'] as const) {
    const title: [string, string] = ['Connexion', 'تسجيل الدخول'];
    const nassij = page(lang, title, '<p>Message</p>', false, '/login');
    const licence = publicPage(lang, '/', title, '<p>Message</p>');
    for (const html of [nassij, licence]) {
      assert.match(html, new RegExp('<html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '">'));
      assert.equal(html.match(/<h1>/g)?.length, 1);
      assert.match(html, /<a class="nj-skip" href="#main">/);
      assert.match(html, /<main id="main" tabindex="-1">/);
      assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    }
    assert.match(nassij, new RegExp('lang="' + lang + '" aria-current="true"'));
    const unsafe = page(lang, ['<img src=x onerror=alert(1)>', '<img src=x onerror=alert(1)>'], '', false);
    assert.doesNotMatch(unsafe, /<img src=x onerror/);
    assert.match(unsafe, /<h1>&lt;img/);
    assert.match(table('Titre', ['Colonne'], [['Valeur']]), /<caption>Titre<\/caption>.*<th scope="col">Colonne<\/th>/s);
  }
});
