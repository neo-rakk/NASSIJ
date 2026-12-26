import type { publisherOverview } from './operator.ts';
import { area, button, day, esc, field, offers, page, price, send, t } from './portal-view.ts';
import type { supportThreads } from './support.ts';
import type { Language, Notice } from './web.ts';

type Text = readonly [string, string];

export function editorLogin(lang: Language, notice: Notice) {
  return page(lang, '/editeur/connexion', ['Espace éditeur', 'فضاء الناشر'], send(lang, '/editeur/connexion',
    field(lang, 'email', ['Courriel', 'البريد الإلكتروني'], 'name="email" type="email" autocomplete="username"') +
    field(lang, 'password', ['Mot de passe', 'كلمة المرور'], 'name="password" type="password" autocomplete="current-password"') +
    field(lang, 'code', ['Code à six chiffres', 'الرمز من ستة أرقام'],
      'name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"') +
    button(lang, ['Se connecter', 'دخول'])), notice.erreur === 'LOGIN_DENIED' ? { erreur: 'OPERATOR_DENIED' } : notice);
}

const owner = (row: Record<string, unknown>) =>
  `<p><bdi>${esc(row.organisation_name)}</bdi> · <bdi>${esc(row.email)}</bdi></p>`;

// One act: its fields, then the password again.
const sensitive = (lang: Language, action: string, key: string, fields: string, password: Text, label: Text) =>
  send(lang, action, fields + field(lang, 'password-' + key, password,
    'name="password" type="password" autocomplete="current-password"') + button(lang, label));
const motive = (lang: Language, key: string, label: Text, name = 'reason', minimum = 3) =>
  field(lang, key, label, `name="${name}" minlength="${minimum}" maxlength="300"`);
const fold = (lang: Language, summary: Text, content: string) => `<details><summary>${t(lang, summary)}</summary>${content}</details>`;

type Overview = Awaited<ReturnType<typeof publisherOverview>>;

function orderCard(lang: Language, order: Overview['orders'][number]) {
  const id = esc(order.id);
  return `<article><h3>${t(lang, offers[order.offer as keyof typeof offers])} · ${price(lang, Number(order.price_dzd))}</h3>` +
    owner(order) + `<p>${day(order.created_at)}</p>` + sensitive(lang, `/editeur/commandes/${id}/paiement`, id,
    field(lang, 'reference-' + id, ['Référence du paiement reçu', 'مرجع الدفع المستلم'], 'name="reference" minlength="3" maxlength="120"'),
    ['Votre mot de passe', 'كلمة مروركم'], ['Confirmer le paiement', 'تأكيد الدفع']) + '</article>';
}

function titleCard(lang: Language, title: Overview['titles'][number]) {
  const id = esc(title.id);
  const state = title.revoked_at ? ['Licence révoquée', 'رخصة ملغاة'] as const
    : ['Licence ' + String(title.edition) + ' ' + String(title.term), 'رخصة ' + String(title.edition)] as const;
  const installation = title.domain ? `<p><bdi>${esc(title.domain)}</bdi> · <bdi>${esc(title.activation_state)}</bdi> · ` +
    `${t(lang, ['bail jusqu’au', 'العقد إلى'])} ${day(title.lease_until)}</p>` : '';
  if (title.revoked_at) return `<article><h3>${t(lang, state)}</h3>${owner(title)}</article>`;
  const release = title.activation_state === 'active' ? fold(lang, ['Libérer', 'تحرير'],
    sensitive(lang, `/editeur/titres/${id}/liberation`, 'r-' + id, motive(lang, 'release-' + id, ['Motif de la libération', 'سبب التحرير']),
      ['Votre mot de passe pour libérer', 'كلمة المرور للتحرير'], ['Libérer le domaine', 'تحرير النطاق'])) : '';
  const forced = title.domain && !title.release_confirmed_at ? fold(lang, ['Libération exceptionnelle', 'تحرير استثنائي'],
    `<p>${t(lang, ['Seulement si l’ancienne installation ne peut plus répondre. Elle n’arrête pas une copie restée hors ligne.',
      'فقط إذا تعذر على التثبيت القديم الرد. لا يوقف ذلك نسخة غير متصلة.'])}</p>` +
    sensitive(lang, `/editeur/titres/${id}/liberation-forcee`, 'f-' + id,
      motive(lang, 'force-' + id, ['Motif (10 caractères au moins)', 'السبب (10 أحرف على الأقل)'], 'reason', 10) +
      motive(lang, 'evidence-' + id, ['Preuve détenue', 'الإثبات المتوفر'], 'evidence'),
      ['Votre mot de passe pour forcer', 'كلمة المرور للتحرير الاستثنائي'], ['Forcer la libération', 'فرض التحرير'])) : '';
  const revoke = fold(lang, ['Révoquer', 'إلغاء'], sensitive(lang, `/editeur/titres/${id}/revocation`, 'v-' + id,
    motive(lang, 'revoke-' + id, ['Motif de la révocation', 'سبب الإلغاء']),
    ['Votre mot de passe pour révoquer', 'كلمة المرور للإلغاء'], ['Révoquer la licence', 'إلغاء الرخصة']));
  return `<article><h3>${t(lang, state)}</h3>${owner(title)}${installation}${release}${forced}${revoke}</article>`;
}

function threadCard(lang: Language, thread: Awaited<ReturnType<typeof supportThreads>>[number]) {
  const id = esc(thread.id);
  return `<article><h3><bdi>${esc(thread.subject)}</bdi></h3>` + thread.messages.map((line) =>
    `<p>${day(line.created_at)} · <bdi>${esc(line.author)}</bdi> : <bdi>${esc(line.body)}</bdi></p>`).join('') +
    send(lang, '/editeur/assistance/' + id, area(lang, 'answer-' + thread.id, ['Réponse', 'الرد']) +
      button(lang, ['Répondre', 'رد'])) +
    send(lang, `/editeur/assistance/${id}/cloture`, button(lang, ['Clore la demande', 'إغلاق الطلب'])) + '</article>';
}

const withdrawalFields = (lang: Language, id: string) =>
  `<label><input type="checkbox" name="security" value="yes"> ${t(lang, ['Retrait de sécurité', 'سحب لأسباب أمنية'])}</label>` +
  `<label for="replaced-${esc(id)}">${t(lang, ['Version de remplacement (facultatif)', 'الإصدار البديل (اختياري)'])}</label>` +
  `<input id="replaced-${esc(id)}" name="replacedBy" maxlength="40" dir="ltr">`;

export function editorHome(lang: Language, overview: Overview, threads: Awaited<ReturnType<typeof supportThreads>>,
  notice: Notice) {
  const list = (heading: Text, cards: string[]) => `<h2>${t(lang, heading)}</h2>` +
    (cards.join('') || `<p>${t(lang, ['Rien à traiter.', 'لا شيء للمعالجة.'])}</p>`);
  const distributions = overview.distributions.map((item) => `<article><h3><bdi>${esc(item.version)}</bdi></h3>` +
    `<p>SHA-256 : <bdi>${esc(item.sha256)}</bdi></p>` + fold(lang, ['Retirer', 'سحب'],
    sensitive(lang, `/editeur/distributions/${esc(item.id)}/retrait`, 'd-' + String(item.id),
      motive(lang, 'withdraw-' + String(item.id), ['Motif du retrait', 'سبب السحب']) + withdrawalFields(lang, String(item.id)),
      ['Votre mot de passe pour retirer', 'كلمة المرور للسحب'], ['Retirer le paquet', 'سحب الحزمة'])) + '</article>');
  return page(lang, '/editeur', ['Espace éditeur', 'فضاء الناشر'],
    send(lang, '/editeur/deconnexion', button(lang, ['Se déconnecter', 'تسجيل الخروج'])) +
    list(['Commandes à rapprocher', 'طلبات في انتظار المطابقة'], overview.orders.map((order) => orderCard(lang, order))) +
    list(['Assistance', 'المساعدة'], threads.map((thread) => threadCard(lang, thread))) +
    list(['Licences', 'الرخص'], overview.titles.map((title) => titleCard(lang, title))) +
    list(['Paquets publiés', 'الحزم المنشورة'], distributions), notice);
}
