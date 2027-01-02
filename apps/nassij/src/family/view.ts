import { esc, field, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { button, dateLine, hidden } from '../identity/view.ts';
import { dinars } from '../finance/money.ts';
import { local } from '../activities/view.ts';
import { badge, card, emptyState } from '../../../../packages/ui/src/kit.ts';
import type { Tone } from '../../../../packages/ui/src/kit.ts';
import type { PublicOffer } from '../activities/queries.ts';
import type { familySpace } from './queries.ts';

type Space = Awaited<ReturnType<typeof familySpace>>;
type Member = Space['people'][number];
const states: Record<string, Text> = {
  submitted: ['Déposé', 'مودع'], 'needs-info': ['Complément demandé', 'مطلوب استكمال'],
  waitlisted: ['Liste d’attente', 'قائمة الانتظار'], accepted: ['Accepté, en attente de confirmation', 'مقبول في انتظار التأكيد'],
  confirmed: ['Confirmé', 'مؤكد'], rejected: ['Refusé', 'مرفوض'], withdrawn: ['Retiré', 'مسحوب'],
};
const list = (items: string[]) => items.length ? '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>' : '';
const state = (lang: Language, value: string) => states[value] ? t(lang, states[value]!) : esc(value);
const tones: Record<string, Tone> = { 'needs-info': 'warn', rejected: 'danger', confirmed: 'ok', accepted: 'ok' };
const stateBadge = (lang: Language, value: string) => badge(t(lang, states[value] ?? [value, value]), tones[value] ?? 'neutral');
const day = (value: string) => dateLine(value.slice(0, 10));

// Reminders are read from the records each time the page is opened: nothing is stored or sent.
function pending(lang: Language, data: Space) {
  const items: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  for (const person of data.people) {
    for (const file of person.files) {
      if (file.state === 'needs-info' && person.represent) {
        items.push(esc(person.name) + ' · ' + esc(t(lang, [file.offer.fr, file.offer.ar])) + ' · ' + state(lang, file.state));
      }
    }
    if (!person.self && person.majorityOn && person.majorityOn <= soon) {
      items.push(esc(person.name) + ' · ' + t(lang, ['Majorité le ', 'بلوغ سن الرشد في ']) + day(person.majorityOn) +
        t(lang, [' : la représentation prendra fin, un compte personnel peut être demandé à la structure.',
          ' : ينتهي التمثيل ويمكن طلب حساب شخصي من الهيكل.']));
    }
  }
  for (const account of data.accounts) {
    const overdue = account.debts.filter((debt) => late(debt, today));
    if (overdue.length) items.push(esc(account.name) + ' · ' + t(lang, ['Échéances dépassées : ', 'مستحقات متأخرة : ']) + overdue.length);
  }
  if (data.familyComplements) {
    items.push(`<a href="/identity?lang=${lang}">${t(lang, ['Une demande de rattachement attend un complément',
      'طلب تغيير الأسرة ينتظر استكمالاً'])}</a>`);
  }
  return card(t(lang, ['À suivre', 'للمتابعة']),
    list(items) || emptyState(t(lang, ['Rien à faire pour le moment.', 'لا يوجد ما يتطلب المتابعة حالياً.'])));
}

function fileBlock(lang: Language, person: Member, file: Member['files'][number]) {
  const title = esc(t(lang, [file.offer.fr, file.offer.ar]));
  const history = list(file.events.map((event) => day(event.at) + ' · ' + state(lang, event.state) +
    (event.message ? ' · ' + esc(event.message) : '')));
  const provided = file.documents.filter((piece) => file.pieces.includes(piece.code))
    .map((piece) => esc(t(lang, [piece.fr, piece.ar])));
  const send = (kind: string, content: string, label: Text) =>
    `<form method="post" enctype="multipart/form-data" action="/family/files?lang=${lang}">
     ${hidden('applicationId', file.id)}${hidden('action', kind)}${content}${button(lang, label)}</form>`;
  const reply = file.state === 'needs-info' ? send('reply',
    `<label>${t(lang, ['Votre réponse', 'ردكم'])}<textarea name="message" rows="4" maxlength="1000"
     id="reply-${file.id}"></textarea></label>` +
    file.documents.map((piece) => `<label>${esc(t(lang, [piece.fr, piece.ar]))}<input type="file" name="doc_${esc(piece.code)}"
     accept="application/pdf,image/png,image/jpeg"></label>`).join(''), ['Envoyer le complément', 'إرسال الاستكمال']) : '';
  const withdraw = ['submitted', 'needs-info', 'waitlisted', 'accepted'].includes(file.state)
    ? send('withdraw', '', ['Retirer ce dossier', 'سحب هذا الملف']) : '';
  return `<section class="panel"><h3>${title}</h3><p>${stateBadge(lang, file.state)}</p>${history}` +
    (provided.length ? '<p>' + t(lang, ['Pièces fournies : ', 'الوثائق المقدمة : ']) + provided.join('، ') + '</p>' : '') +
    (person.represent ? reply + withdraw : '') + '</section>';
}

const late = (debt: Record<string, unknown>, today: string) => String(debt.due_on).slice(0, 10) < today &&
  Number(debt.paid) + Number(debt.pending) < Number(debt.due);
const rightsOf = (lang: Language, person: Member) => person.self ? t(lang, ['Mon dossier', 'ملفي']) : person.represent
  ? t(lang, ['Représentation', 'تمثيل']) : t(lang, ['Consultation', 'اطلاع']);
const activeMembership = (person: Member) => person.memberships.some((item) => !item.ended_at);
const sheet = (lang: Language, id: string) => `/family/member/${esc(id)}?lang=${lang}`;

// One card per person: what needs attention, and the way to the full sheet.
function summary(lang: Language, data: Space, person: Member) {
  const today = new Date().toISOString().slice(0, 10);
  const next = data.activities.find((item) => item.id === person.id)?.sessions.find((item) => !item.cancelled_at);
  const waiting = person.represent ? person.files.filter((file) => file.state === 'needs-info').length : 0;
  const overdue = data.accounts.find((item) => item.id === person.id)?.debts.filter((debt) => late(debt, today)).length ?? 0;
  const flags = [
    activeMembership(person) ? badge(t(lang, ['Adhésion en cours', 'العضوية سارية']), 'ok')
      : badge(t(lang, ['Pas d’adhésion en cours', 'لا توجد عضوية سارية'])),
    waiting ? badge(t(lang, ['Compléments demandés : ', 'استكمالات مطلوبة : ']) + waiting, 'warn') : '',
    overdue ? badge(t(lang, ['Échéances dépassées : ', 'مستحقات متأخرة : ']) + overdue, 'danger') : '',
  ].filter(Boolean).join(' ');
  return `<section class="nj-card"><h2><a href="${sheet(lang, person.id)}"><bdi>${esc(person.name)}</bdi></a></h2>
<p>${rightsOf(lang, person)}${person.family ? ' · ' + t(lang, ['Famille ', 'أسرة ']) + esc(person.family) : ''}</p><p>${flags}</p>` +
    (next ? `<p class="nj-card-foot">${t(lang, ['Prochaine séance : ', 'الحصة القادمة : '])}${local(next.starts_at)}</p>` : '') +
    '</section>';
}

function calendar(lang: Language, sessions: Record<string, unknown>[]) {
  return list(sessions.map((item) => local(item.starts_at) + ' · <bdi>' + esc(String(item.label)) + '</bdi> · <bdi>' +
    esc(String(item.place ?? '')) + '</bdi>' + (item.cancelled_at ? ' · ' + t(lang, ['Annulée', 'ملغاة']) : '')));
}

function memberBlock(lang: Language, data: Space, person: Member) {
  const activity = data.activities.find((item) => item.id === person.id);
  const account = data.accounts.find((item) => item.id === person.id);
  const memberships = list(person.memberships.map((item) => day(item.effective_from) +
    (item.ended_at ? ' – ' + day(item.ended_at) : ' – ' + t(lang, ['en cours', 'سارية']))));
  const groups = list((activity?.groups ?? []).map((group) => esc(`${group.section} · ${group.label} · ${group.season}`)));
  const grades = list((activity?.grades ?? []).map((grade) => esc(`${grade.discipline} · ${grade.grade}`) + ' · ' +
    day(String(grade.awarded_on))));
  const attendance = activity?.recorded
    ? `<p>${t(lang, ['Présences : ', 'الحضور : '])}${activity.present}/${activity.recorded}</p>` : '';
  const sessions = calendar(lang, activity?.sessions ?? []);
  const money = list((account?.debts ?? []).map((debt) => esc(String(debt.label)) + ' · <bdi dir="ltr">' + dinars(Number(debt.due)) + '</bdi>' +
    ' · ' + t(lang, ['réglé ', 'مسدد ']) + '<bdi dir="ltr">' + dinars(Number(debt.paid)) + '</bdi> · ' + t(lang, ['échéance ', 'الأجل ']) +
    day(String(debt.due_on)) + (Number(debt.pending)
      ? ' · ' + t(lang, ['en cours de contrôle ', 'قيد المراقبة ']) + '<bdi dir="ltr">' + dinars(Number(debt.pending)) + '</bdi>' : '')));
  const receipts = list((account?.receipts ?? []).map((receipt) =>
    `<a href="/finance/receipt/${esc(String(receipt.id))}?lang=${lang}">${t(lang, ['Reçu du ', 'وصل بتاريخ '])}${day(String(receipt.received_on))}` +
    `<span class="sr-only"> · ${esc(person.name)}</span></a>` +
    (receipt.state === 'reversed' ? ' · ' + t(lang, ['Contrepassé', 'ملغى بقيد عكسي']) : '')));
  const part = (title: Text, content: string) => content ? card(t(lang, title), content) : '';
  const parts =
    part(['Adhésions', 'العضويات'], memberships) +
    part(['Dossiers', 'الملفات'], person.files.map((file) => fileBlock(lang, person, file)).join('')) +
    part(['Calendrier', 'الرزنامة'], sessions) +
    part(['Parcours', 'المسار'], groups + grades + attendance) +
    part(['Paiements et reçus', 'المدفوعات والوصولات'], money + receipts);
  return `<p>${rightsOf(lang, person)}` + (person.family ? ' · ' + t(lang, ['Famille ', 'أسرة ']) + esc(person.family) : '') + '</p>' +
    (parts ? '<div class="nj-grid">' + parts + '</div>'
      : emptyState(t(lang, ['Aucun élément pour ce membre pour le moment.', 'لا توجد عناصر لهذا الفرد حالياً.'])));
}

export function memberPage(lang: Language, recette: boolean, data: Space, person: Member, error?: string) {
  // The name stays out of the page title, which the shared layout writes into both <title> and the heading.
  return page(lang, ['Fiche d’un membre', 'بطاقة فرد'], notice(lang, error) +
    `<p><a href="/family?lang=${lang}">${t(lang, ['Retour à l’espace famille', 'العودة إلى فضاء الأسرة'])}</a></p>` +
    `<h2><bdi>${esc(person.name)}</bdi></h2>` +
    (person.represent || person.self ? `<p><a href="/cards/member/${esc(person.id)}?lang=${lang}">${t(lang,
      ['Carte et photographie','البطاقة والصورة'])}</a></p>` : '') + memberBlock(lang, data, person), recette, '/family/member/' + esc(person.id));
}

export function familyPage(lang: Language, recette: boolean, data: Space, offers: PublicOffer[], error?: string) {
  // Someone only paid for appears through their accounts, and nothing else.
  const paying = data.accounts.filter((account) => !data.people.some((person) => person.id === account.id));
  const open = list(offers.map((offer) =>
    `<a href="/family/register/${offer.id}?lang=${lang}">${esc(lang === 'ar' ? offer.title_ar : offer.title_fr)}</a>`));
  return page(lang, ['Espace famille', 'فضاء الأسرة'], notice(lang, error) +
    '<p>' + t(lang, ['Suivez ici les dossiers, inscriptions et paiements de votre famille.',
      'تابعوا هنا ملفات أسرتكم وتسجيلاتها وتسديداتها.']) + '</p>' +
    '<div class="nj-grid">' + pending(lang, data) + '</div>' +
    '<div class="nj-grid">' + data.people.map((person) => summary(lang, data, person)).join('') + '</div>' +
    paying.map((account) => `<section class="panel"><h2>${esc(account.name)}</h2><p>${t(lang, ['Paiement pour cette personne',
      'الدفع عن هذا الشخص'])}</p><p><a href="/finance/mine?lang=${lang}">${t(lang, ['Créances et reçus', 'الديون والوصولات'])}</a></p></section>`)
      .join('') +
    '<h2>' + t(lang, ['Inscrire un membre', 'تسجيل فرد']) + '</h2>' +
    (open || '<p>' + t(lang, ['Aucune inscription n’est ouverte pour le moment. Les campagnes apparaissent ici dès leur ouverture.',
      'لا توجد تسجيلات مفتوحة حالياً. تظهر الحملات هنا فور فتحها.']) + '</p>') +
    '<h2>' + t(lang, ['Autres démarches', 'إجراءات أخرى']) + '</h2><ul>' +
    ([['/identity', ['Mon dossier et changement de famille', 'ملفي وتغيير الأسرة'],
      ['Vos informations, et la demande pour rejoindre ou quitter une famille.', 'معلوماتكم وطلب الانضمام إلى أسرة أو مغادرتها.']],
    ['/identity/identifiers', ['Numéro d’identification national', 'رقم التعريف الوطني'],
      ['Le renseigner et voir à quoi il sert.', 'إدخاله والاطلاع على الغرض منه.']],
    ['/activities/claims', ['Rattacher un dossier d’activité (Pro)', 'ربط ملف نشاط (المحترف)'],
      ['Relier à votre famille un dossier déposé sans compte.', 'ربط ملف أودع بدون حساب بأسرتكم.']]] as [string, Text, Text][])
      .map(([path, label, about]) => `<li><a href="${path}?lang=${lang}">${t(lang, label)}</a><br>${t(lang, about)}</li>`).join('') +
    '</ul>', recette, '/family');
}

export function registerPage(lang: Language, recette: boolean, offer: PublicOffer,
  persons: { id: string; name: string }[], error?: string) {
  const route = '/family/register/' + offer.id;
  const options = persons.map((person) => `<option value="${esc(person.id)}">${esc(person.name)}</option>`).join('');
  const extra = offer.fields.map((item) => field(lang, 'field_' + esc(item.code), [esc(item.fr), esc(item.ar)],
    `${item.type === 'text' ? 'maxlength="500"' : 'type="' + item.type + '"'}${item.required ? ' required' : ''}`)).join('');
  const documents = offer.documents.map((item) => `<label>${esc(t(lang, [item.fr, item.ar]))} (PDF, PNG, JPEG · 2 ${t(lang,
    ['Mo', 'ميغابايت'])})<input type="file" name="doc_${esc(item.code)}" accept="application/pdf,image/png,image/jpeg"${
    item.required ? ' required' : ''}></label>`).join('');
  return page(lang, [esc(offer.title_fr), esc(offer.title_ar)], notice(lang, error) +
    `<form class="panel" method="post" enctype="multipart/form-data" action="${route}?lang=${lang}">
    <div class="field"><label for="personId">${t(lang, ['Personne inscrite', 'الشخص المسجل'])}</label>
    <select id="personId" name="personId">${options}</select></div>
    ${field(lang, 'birthDate', ['Date de naissance, si la structure ne l’a pas encore',
      'تاريخ الميلاد إن لم يكن مسجلاً لدى الهيكل'], 'type="date"')}
    ${field(lang, 'representativeRelation', ['Personne mineure : votre lien avec elle', 'القاصر: صلتكم به'], 'maxlength="60"')}
    ${offer.audience_kind === 'invited' ? field(lang, 'invitation', ['Code d’invitation', 'رمز الدعوة'],
      'required maxlength="80" autocomplete="off" dir="ltr"') : ''}
    ${extra}${offer.documents.length ? '<p>' + t(lang, ['Les pièces ci-dessous sont demandées pour étudier le dossier. Seules les personnes chargées de son examen peuvent les lire.',
      'الوثائق أدناه مطلوبة لدراسة الملف. لا يطلع عليها إلا المكلفون بفحصه.']) + '</p>' : ''}${documents}
    <p><label class="check"><input type="checkbox" name="consent" value="yes" required>
    ${t(lang, ['Je certifie l’exactitude des informations et j’accepte leur traitement pour examiner ce dossier.',
      'أشهد بصحة المعلومات وأوافق على معالجتها لدراسة هذا الملف.'])}</label></p>
    ${button(lang, ['Déposer le dossier', 'إيداع الملف'])}</form>
    <p><a href="/family?lang=${lang}">${t(lang, ['Retour à l’espace famille', 'العودة إلى فضاء الأسرة'])}</a></p>`,
  recette, route);
}
