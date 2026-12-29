// Render existing NASSIJ views with fictional, role-specific fixtures to make public product illustrations.
// Node.js 22/24: node --experimental-strip-types scripts/capture-vitrine.mjs
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { dashboardPage } from '../apps/nassij/src/dashboard/view.ts';
import { familyPage } from '../apps/nassij/src/family/view.ts';
import { navigationFor } from '../apps/nassij/src/shell/navigation.ts';
import { registerUiAssets } from '../packages/ui/src/assets.ts';
import { frame, htmlDocument } from '../packages/ui/src/shell.ts';
import { createHttpApp } from '../packages/shared/src/runtime.ts';

const shared = { today: '2026-12-29', registry: {}, detail: {}, governance: { rows: [], total: 0 } };
const people = (lang) => lang === 'fr' ? 'Les Ateliers du Jardin' : 'ورشات الحديقة';
const session = (label, starts_at, place) => ({ group_id: 'atelier', label, starts_at, place });
const data = {
  secretariat: (lang) => ({
    ...shared, people: true, detail: { members: true },
    governance: { total: 2, rows: [
      { kind: 'minutes', state: 'action', subject: lang === 'fr' ? 'Réunion du bureau' : 'اجتماع المكتب',
        href: '/governance/agenda', detail: null, day: '2026-12-29' },
      { kind: 'office-ending', state: 'soon', subject: lang === 'fr' ? 'Mandat de secrétaire' : 'عهدة الأمين العام',
        href: '/governance/agenda', detail: null, day: '2027-01-17' },
    ] },
    registry: { members: { active: 84, joined: 12, ended: 5 } },
    applications: { states: [{ state: 'submitted', total: 7 }, { state: 'needs-info', total: 3 }] },
  }),
  tresorerie: () => ({
    ...shared, finance: true, detail: { books: true }, books: {
      cash: 18200000, exercise: { revenue: 31400000, expense: 13200000 },
      toApprove: { count: 2 }, toPay: { count: 1 }, toReconcile: { count: 3 }, funds: [],
      receivables: { paid: 13100000, due: 18350000, outstanding: 5250000, overdue: 1750000 },
    },
  }),
  encadrement: (lang) => ({
    ...shared, activities: true, activity: {
      upcoming: { total: 2, rows: [
        session(lang === 'fr' ? 'Atelier du mercredi' : 'ورشة الأربعاء', '2026-12-30 15:00:00', lang === 'fr' ? 'Salle commune' : 'القاعة المشتركة'),
        session(lang === 'fr' ? 'Groupe du samedi' : 'فوج السبت', '2027-01-02 09:00:00', lang === 'fr' ? 'Cour du jardin' : 'ساحة الحديقة'),
      ] },
      unrecorded: { total: 1, rows: [
        session(lang === 'fr' ? 'Atelier du lundi' : 'ورشة الإثنين', '2026-12-28 15:00:00', lang === 'fr' ? 'Salle commune' : 'القاعة المشتركة'),
      ] },
    },
  }),
};
const rights = {
  secretariat: ['governance.read', 'membership.manage', 'registration.decide'],
  tresorerie: ['finance.read', 'finance.record'],
  encadrement: ['activities.read'],
  famille: [],
};
const names = {
  secretariat: ['Secrétariat', 'الأمانة'], tresorerie: ['Trésorerie', 'الخزينة'],
  encadrement: ['Encadrement', 'التأطير'], famille: ['Parent', 'ولي'],
};
const family = (lang) => familyPage(lang, false, {
  accounts: [], people: [], activities: [], familyComplements: true,
}, [{ id: 'atelier', title_fr: 'Inscription à l’atelier de janvier', title_ar: 'التسجيل في ورشة يناير' }]);

const app = await createHttpApp();
registerUiAssets(app);
app.get('/:role/:lang', async (request, reply) => {
  const { role, lang } = request.params;
  assert.ok(Object.hasOwn(rights, role) && ['fr', 'ar'].includes(lang));
  const html = role === 'famille' ? family(lang) : dashboardPage(lang, false, data[role](lang));
  const main = html.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1];
  assert.ok(main);
  const permissions = new Set(rights[role]);
  const route = role === 'famille' ? '/family' : '/dashboard';
  const nav = navigationFor({ technical: false, broad: permissions, any: permissions, coach: role === 'encadrement',
    club: false, settings: false });
  return reply.type('text/html').send(htmlDocument(lang, { title: 'NASSIJ', body: frame(lang, {
    home: '/dashboard', organisation: people(lang), user: names[role][lang === 'fr' ? 0 : 1], logout: '/logout', navigation: nav,
  }, route, main) }));
});

const origin = await app.listen({ host: '127.0.0.1', port: 0 });
const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [suffix, viewport] of [['', { width: 1088, height: 600 }], ['-mobile', { width: 420, height: 370 }]]) {
    await page.setViewportSize(viewport);
    for (const role of Object.keys(rights)) {
      for (const lang of ['fr', 'ar']) {
        const response = await page.goto(origin + '/' + role + '/' + lang);
        assert.equal(response?.status(), 200);
        await page.evaluate(() => document.fonts.ready);
        const screenshot = await page.screenshot();
        const path = fileURLToPath(new URL(`../packages/ui/assets/brand/vitrine-${role}-${lang}${suffix}.webp`, import.meta.url));
        await sharp(screenshot).webp({ quality: 85 }).toFile(path);
      }
    }
  }
} finally {
  await browser.close();
  await app.close();
}
