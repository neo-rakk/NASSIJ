import type { FastifyInstance } from 'fastify';
import { registerUiAssets } from '../../../packages/ui/src/assets.ts';
import { publicPage } from './layout.ts';
import { documentationPage, featuresPage, helpPage, home, pricingPage } from './site-view.ts';
import { web } from './web.ts';

export type PublicSite = { portal: boolean; preinscription: boolean };

export function registerPublicSite(app: FastifyInstance, site: PublicSite) {
  const { language, html } = web({}, '', '');
  registerUiAssets(app);
  app.get('/', async (request, reply) => {
    const state = (request.query as { preinscription?: unknown }).preinscription;
    return html(reply, home(language(request), site, state));
  });
  for (const [path, view] of [['/fonctionnalites', featuresPage], ['/tarifs', pricingPage],
    ['/documentation', documentationPage], ['/aide', helpPage]] as const) {
    app.get(path, async (request, reply) => html(reply, view(language(request), site)));
  }
  if (!site.portal) {
    for (const path of ['/connexion', '/inscription', '/compte/telechargements', '/editeur/connexion']) {
      app.get(path, async (request, reply) => html(reply, publicPage(language(request), path,
        ['Espace réservé', 'فضاء مخصص'], language(request) === 'ar'
          ? '<p>ستتاح حسابات الزبائن والناشر عند افتتاح الخدمة.</p>'
          : '<p>Les comptes client et éditeur seront accessibles à l’ouverture du service.</p>', { site })));
    }
  }
}
