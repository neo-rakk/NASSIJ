// Customers, offers, orders and titles. Prices and durations are decided here, never by a browser.
import { createHash, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { editionServes } from '../../../packages/contracts/src/editions.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { checkPassword, hashPassword } from '../../../packages/shared/src/password.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { openSealedBytes, sealBytes } from '../../../packages/shared/src/sealed.ts';
import { checkSecondFactor } from './account.ts';
import { attempting, confirming } from './attempts.ts';
import { notify } from './mail.ts';
import { assertHolderEdition, assertNotBlocked, identityKey, lockFreeDecisions, renewalIdentityReasons, reviewReasons } from './standing.ts';
import type { Source } from './attempts.ts';
import { acquire, grantOffered, marketedVersion } from './versions.ts';
import type { SlickPay } from './slickpay.ts';

// D-OFFRE-004. The perpetual offer is not on sale until its legal duration is qualified.
export const catalogue = {
  version: 1,
  offers: {
    essentiel: { edition: 'essentiel', term: 'annual', priceDzd: 0, onSale: true },
    'pro-annual': { edition: 'pro', term: 'annual', priceDzd: 35_000, onSale: true },
    'pro-perpetual': { edition: 'pro', term: 'perpetual', priceDzd: 250_000, onSale: false },
  },
} as const;
const year = 365 * 86_400_000;
const renewalWindow = 60 * 86_400_000;

export const digest = (value: string) => createHash('sha256').update(value).digest();
const secretToken = () => randomBytes(32).toString('base64url');

export async function record(db: PoolConnection, subject: string, action: string, actor: string, detail?: object) {
  await db.execute('INSERT INTO commerce_event (subject_id,action,actor,detail) VALUES (?,?,?,?)',
    [subject, action, actor, detail ? JSON.stringify(detail) : null]);
}

// What the organisation says of its registration or receipt. Forms send an empty field as ''.
const given = <T extends z.ZodType>(schema: T) => z.preprocess((value) => value === '' ? undefined : value, schema.optional());
const validOfficialName = z.string().trim().min(2).max(200).refine((value) => !/[\p{Cc}]/u.test(value));
const officialName = given(validOfficialName);
const officialNames = { officialNameFr: officialName, officialNameAr: officialName };
const declaration = {
  registrationNumber: given(z.string().trim().max(60)),
  registrationAuthority: given(z.string().trim().max(160)),
  registrationScope: given(z.enum(['commune', 'wilaya', 'inter-wilayas', 'national'])),
  registrationWilaya: given(z.coerce.number().int().min(1).max(99)),
};
type Declaration = z.infer<z.ZodObject<typeof declaration>>;

// Recorded only when whole, and never replaced afterwards.
const complete = (data: Declaration) => Boolean(identityKey(data.registrationNumber) && data.registrationAuthority &&
  data.registrationScope && data.registrationWilaya);
const declare = (db: PoolConnection, customer: string, data: Declaration) => db.execute(
  `UPDATE customer SET registration_number=?,registration_authority=?,registration_scope=?,registration_wilaya=?,
   registration_reviewed_at=NULL,registration_revision=registration_revision+1
   WHERE id=?`, [data.registrationNumber!, data.registrationAuthority!, data.registrationScope!, data.registrationWilaya!, customer]);

type Names = z.infer<z.ZodObject<typeof officialNames>>;
async function completeNames(db: PoolConnection, customer: string, { officialNameFr, officialNameAr }: Names) {
  if (!officialNameFr && !officialNameAr) return;
  await db.execute(`UPDATE customer SET
    registration_reviewed_at=NULL,registration_revision=registration_revision+1,
    official_name_fr=COALESCE(official_name_fr,?),official_name_ar=COALESCE(official_name_ar,?)
    WHERE id=? AND ((official_name_fr IS NULL AND ? IS NOT NULL) OR (official_name_ar IS NULL AND ? IS NOT NULL))`,
    [officialNameFr ?? null, officialNameAr ?? null, customer, officialNameFr ?? null, officialNameAr ?? null]);
}

export async function correctOfficialNames(pool: Pool, customer: string, operator: string, body: unknown) {
  const replacement = z.union([validOfficialName, z.literal('')]);
  const parsed = z.object({ officialNameFr: replacement, officialNameAr: replacement,
    registrationRevision: z.string().regex(/^\d+$/).transform(Number),
    reason: z.string().trim().min(10).max(300) }).safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const { officialNameFr, officialNameAr, registrationRevision, reason } = parsed.data;
  await transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const [previous] = await db.execute<(RowDataPacket & { official_name_fr: string | null; official_name_ar: string | null })[]>(
      'SELECT official_name_fr,official_name_ar FROM customer WHERE id=? AND registration_revision=? FOR UPDATE',
      [customer, registrationRevision]);
    const holder = previous[0];
    if (!holder) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const fr = officialNameFr || null;
    const ar = officialNameAr || null;
    if (fr === holder.official_name_fr && ar === holder.official_name_ar) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute(`UPDATE customer SET official_name_fr=?,official_name_ar=?,registration_reviewed_at=NULL,
      registration_revision=registration_revision+1 WHERE id=?`, [fr, ar, customer]);
    await record(db, customer, 'customer.official-names-corrected', operator,
      { previous: { fr: holder.official_name_fr, ar: holder.official_name_ar }, current: { fr, ar }, reason });
  });
}

const registration = z.strictObject({
  organisationName: z.string().trim().min(2).max(200),
  ...officialNames,
  nature: z.enum(['association', 'csa-unisport', 'csa-omnisports']),
  email: z.email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(15).max(128),
  ...declaration,
});

export async function registerCustomer(pool: Pool, body: unknown) {
  const parsed = registration.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const data = parsed.data;
  const id = randomUUID();
  const hash = await hashPassword(data.password);
  await transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      `INSERT IGNORE INTO customer (id,organisation_name,official_name_fr,official_name_ar,nature,email,password_hash)
       VALUES (?,?,?,?,?,?,?)`,
      [id, data.organisationName, data.officialNameFr ?? null, data.officialNameAr ?? null, data.nature, data.email, hash]);
    if (!result.affectedRows) throw new RequestError(409, 'CUSTOMER_EXISTS');
    if (complete(data)) await declare(db, id, data);
    await record(db, id, 'customer.registered', id);
  });
  return { id };
}

const credentials = z.strictObject({ email: z.email().max(254), password: z.string().min(1).max(128),
  code: z.string().max(40).optional() });

export async function loginCustomer(pool: Pool, body: unknown, from: Source, factorKey?: Buffer) {
  const parsed = credentials.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  return attempting(pool, 'customer', parsed.data.email, from, async () => {
    const [rows] = await pool.execute<(RowDataPacket & { id: string; password_hash: string; protected: number })[]>(
      'SELECT id,password_hash,factor IS NOT NULL AS protected FROM customer WHERE email=?', [parsed.data.email.toLowerCase()]);
    if (!await checkPassword(parsed.data.password, rows[0]?.password_hash)) throw new RequestError(401, 'LOGIN_DENIED');
    if (rows[0]!.protected) {
      // Without the key that reads it, a protected account stays closed.
      if (!factorKey) throw new RequestError(503, 'SECOND_FACTOR_UNAVAILABLE');
      const code = parsed.data.code?.replace(/\s/g, '').toLowerCase();
      if (!code) throw new RequestError(401, 'SECOND_FACTOR_REQUIRED');
      await checkSecondFactor(pool, factorKey, rows[0]!.id, code);
    }
    const token = secretToken();
    await pool.execute('INSERT INTO customer_session VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)',
      [digest(token), rows[0]!.id]);
    return { token };
  });
}

export async function requireCustomer(pool: Pool, authorization: string | undefined) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
  const [rows] = token ? await pool.execute<(RowDataPacket & { customer_id: string })[]>(
    'SELECT customer_id FROM customer_session WHERE token_digest=? AND expires_at>UTC_TIMESTAMP(3)', [digest(token)]) : [[]];
  if (!rows[0]) throw new RequestError(401, 'LOGIN_DENIED');
  return rows[0].customer_id;
}

export async function confirmPassword(pool: Pool, customer: string, password: string) {
  const [rows] = await pool.execute<(RowDataPacket & { password_hash: string })[]>(
    'SELECT password_hash FROM customer WHERE id=?', [customer]);
  await confirming(pool, 'customer', customer, () => checkPassword(password, rows[0]?.password_hash));
}

export async function endSession(pool: Pool, token: string | undefined) {
  if (token) await pool.execute('DELETE FROM customer_session WHERE token_digest=?', [digest(token)]);
}

export async function customerAccount(pool: Pool, customer: string) {
  const [rows] = await pool.execute<(RowDataPacket & { organisationName: string; nature: Nature; email: string; declared: number;
    hasNameFr: number; hasNameAr: number })[]>(
    `SELECT organisation_name AS organisationName,nature,email,registration_wilaya IS NOT NULL AS declared,
      official_name_fr IS NOT NULL AS hasNameFr,official_name_ar IS NOT NULL AS hasNameAr
     FROM customer WHERE id=?`, [customer]);
  return rows[0]!;
}

type Order = RowDataPacket & { id: string; customer_id: string; offer: keyof typeof catalogue.offers; state: string; renews_title_id?: string | null };

// Delivers the title of a settled order, exactly once.
async function fulfil(db: PoolConnection, order: Pick<Order, 'id' | 'customer_id' | 'offer'>, actor: string) {
  const offer = catalogue.offers[order.offer];
  const id = randomUUID();
  const version = await marketedVersion(db);
  await db.execute(
    `INSERT INTO title (id,customer_id,order_id,edition,term,software_version,valid_until) VALUES (?,?,?,?,?,?,?)`,
    [id, order.customer_id, order.id, offer.edition, offer.term, version,
      offer.term === 'annual' ? new Date(Date.now() + year) : null]);
  await acquire(db, { id, version, edition: offer.edition });
  await db.execute("UPDATE purchase_order SET state='fulfilled',fulfilled_at=UTC_TIMESTAMP(3) WHERE id=?", [order.id]);
  await record(db, id, 'title.issued', actor, { order: order.id, offer: order.offer });
  await notify(db, order.customer_id, 'title-issued');
  return id;
}

const ordering = z.strictObject({ offer: z.enum(['essentiel', 'pro-annual', 'pro-perpetual']),
  acceptedTerms: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/), ...declaration, ...officialNames });
export type Sale = { termsVersion: string; offerUnqualified: boolean };

export async function orderOffer(pool: Pool, customer: string, body: unknown, sale: Sale) {
  const parsed = ordering.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const { offer: code, acceptedTerms } = parsed.data;
  const offer = catalogue.offers[code];
  if (acceptedTerms !== sale.termsVersion) throw new RequestError(409, 'TERMS_NOT_ACCEPTED');
  if (!offer.onSale && !sale.offerUnqualified) throw new RequestError(409, 'OFFER_NOT_AVAILABLE');
  return transaction(pool, async (db) => {
    // Taken first: the checks of two free requests never overlap.
    if (offer.priceDzd === 0) await lockFreeDecisions(db);
    const [owners] = await db.execute<(RowDataPacket & { nature: Nature; registration_wilaya: number | null })[]>(
      'SELECT nature,registration_wilaya FROM customer WHERE id=? FOR UPDATE', [customer]);
    if (!editionServes(offer.edition, owners[0]!.nature)) throw new RequestError(409, 'OFFER_NOT_ELIGIBLE');
    let reasons: string[] = [];
    if (offer.priceDzd === 0) {
      if (!owners[0]!.registration_wilaya) {
        if (!complete(parsed.data)) throw new RequestError(422, 'REGISTRATION_REQUIRED');
        await declare(db, customer, parsed.data);
      }
      await assertHolderEdition(db, customer, offer.edition);
      await completeNames(db, customer, parsed.data);
      // Asking again returns the title already held: free issue is idempotent.
      const [held] = await db.execute<(RowDataPacket & { id: string })[]>(
        `SELECT id FROM title WHERE customer_id=? AND edition='essentiel' AND revoked_at IS NULL AND suspended_at IS NULL
         AND valid_until>UTC_TIMESTAMP(3) LIMIT 1`, [customer]);
      if (held[0]) return { titleId: held[0].id, state: 'fulfilled' as const };
      const [examined] = await db.execute<Order[]>(
        "SELECT id FROM purchase_order WHERE customer_id=? AND state='pending-review' LIMIT 1", [customer]);
      if (examined[0]) return { orderId: examined[0].id, state: 'pending-review' as const };
      reasons = await reviewReasons(db, customer);
    } else {
      const [waiting] = await db.execute<Order[]>(
        "SELECT id FROM purchase_order WHERE customer_id=? AND offer=? AND state='pending-payment' AND renews_title_id IS NULL LIMIT 1", [customer, code]);
      if (waiting[0]) return { orderId: waiting[0].id, state: 'pending-payment' as const };
    }
    const id = randomUUID();
    await db.execute(
      `INSERT INTO purchase_order (id,customer_id,offer,catalogue_version,price_dzd,terms_version,state,review_reasons)
       VALUES (?,?,?,?,?,?,?,?)`, [id, customer, code, catalogue.version, offer.priceDzd, acceptedTerms,
      reasons.length ? 'pending-review' : 'pending-payment', reasons.join(',') || null]);
    await record(db, id, 'order.created', customer, { offer: code, priceDzd: offer.priceDzd });
    if (reasons.length) {
      await record(db, id, 'order.review-requested', customer, { reasons });
      await notify(db, customer, 'review-requested');
      return { orderId: id, state: 'pending-review' as const };
    }
    if (offer.priceDzd > 0) return { orderId: id, state: 'pending-payment' as const };
    return { titleId: await fulfil(db, { id, customer_id: customer, offer: code }, customer), state: 'fulfilled' as const };
  });
}

async function assertNoOnlineInvoice(db: PoolConnection, orderId: string) {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT order_id FROM slickpay_invoice WHERE order_id=?', [orderId]);
  if (rows.length) throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
}

// Manual reconciliation uses its own proof and cannot settle an order reserved by the online channel.
export async function confirmPayment(pool: Pool, input: { orderId: string; reference: string; operator: string }) {
  return transaction(pool, async (db) => {
    const [rows] = await db.execute<Order[]>(
      'SELECT id,customer_id,offer,state,renews_title_id FROM purchase_order WHERE id=? FOR UPDATE', [input.orderId]);
    const order = rows[0];
    if (!order) throw new RequestError(404, 'NOT_FOUND');
    if (order.state !== 'pending-payment') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await assertNoOnlineInvoice(db, order.id);
    const [used] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM purchase_order WHERE payment_method='manual' AND payment_reference=?", [input.reference]);
    if (used.length) throw new RequestError(409, 'PAYMENT_ALREADY_USED');
    await db.execute("UPDATE purchase_order SET payment_method='manual',payment_reference=?,confirmed_by=? WHERE id=?",
      [input.reference, input.operator, order.id]);
    await record(db, order.id, 'order.payment-confirmed', input.operator, { reference: input.reference });
    return { titleId: order.renews_title_id
      ? await extend(db, order, input.operator) : await fulfil(db, order, input.operator) };
  });
}

export async function issueManualTitle(pool: Pool, input: { orderId: string; operator: string; reason: string }) {
  const reason = z.string().trim().min(10).max(300).safeParse(input.reason);
  if (!reason.success) throw new RequestError(422, 'INVALID_REQUEST');
  return transaction(pool, async (db) => {
    const [rows] = await db.execute<(Order & { manual_issue_reason: string | null })[]>(
      'SELECT id,customer_id,offer,state,renews_title_id,manual_issue_reason FROM purchase_order WHERE id=? FOR UPDATE',
      [input.orderId]);
    const order = rows[0];
    if (!order) throw new RequestError(404, 'NOT_FOUND');
    if (order.manual_issue_reason && order.state === 'fulfilled') {
      const [titles] = await db.execute<(RowDataPacket & { id: string })[]>('SELECT id FROM title WHERE order_id=?', [order.id]);
      return { titleId: titles[0]!.id };
    }
    if (order.state !== 'pending-payment' || order.renews_title_id || catalogue.offers[order.offer].edition !== 'pro') {
      throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    }
    await assertNoOnlineInvoice(db, order.id);
    await db.execute('UPDATE purchase_order SET manual_issue_reason=? WHERE id=?', [reason.data, order.id]);
    await record(db, order.id, 'order.manual-issue', input.operator, { reason: reason.data });
    return { titleId: await fulfil(db, order, input.operator) };
  });
}

type InvoiceOrder = Order & { price_dzd: number; payment_method: string | null };
type InvoiceRow = RowDataPacket & {
  invoice_id: string | null; checkout_url: string | null; merchant_account: string;
  state: 'creating' | 'ready' | 'review' | 'confirmed'; stale_creation: number;
};
type InvoiceAccess = { orderId: string; customer: string } | { orderId: string; operator: string; foundInvoice?: string };
const orderFields = 'id,customer_id,offer,state,renews_title_id,price_dzd,payment_method';

async function invoiceOrder(db: Pool | PoolConnection, action: InvoiceAccess, lock = false) {
  const [orders] = await db.execute<InvoiceOrder[]>(
    'SELECT ' + orderFields + ' FROM purchase_order WHERE id=?' + (lock ? ' FOR UPDATE' : ''), [action.orderId]);
  const order = orders[0];
  if (!order || 'customer' in action && action.customer !== order.customer_id) throw new RequestError(404, 'NOT_FOUND');
  return order;
}

async function invoiceFor(db: Pool | PoolConnection, orderId: string) {
  const [rows] = await db.execute<InvoiceRow[]>(
    `SELECT invoice_id,checkout_url,merchant_account,state,created_at<UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE AS stale_creation
     FROM slickpay_invoice WHERE order_id=?`, [orderId]);
  return rows[0];
}

export async function startSlickPay(pool: Pool, provider: SlickPay, input: { orderId: string; customer: string; returnUrl: string }) {
  const started = await transaction(pool, async (db) => {
    const order = await invoiceOrder(db, input, true);
    if (order.state !== 'pending-payment' || order.payment_method || order.price_dzd <= 0 ||
      catalogue.offers[order.offer].edition !== 'pro') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const invoice = await invoiceFor(db, order.id);
    if (invoice) {
      if (invoice.merchant_account === provider.account && invoice.state === 'ready' && invoice.checkout_url) {
        return { url: invoice.checkout_url };
      }
      throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
    }
    await db.execute('INSERT INTO slickpay_invoice (order_id,merchant_account) VALUES (?,?)', [order.id, provider.account]);
    await record(db, order.id, 'order.slickpay-requested', input.customer);
    return { order };
  });
  if ('url' in started && started.url) return started.url;
  const order = started.order!;
  try {
    const invoice = await provider.create({ orderId: order.id, amountDzd: order.price_dzd,
      label: order.offer === 'pro-annual' ? 'NASSIJ Pro annuel' : 'NASSIJ Pro achat définitif', returnUrl: input.returnUrl });
    await pool.execute("UPDATE slickpay_invoice SET invoice_id=?,checkout_url=?,state='ready' WHERE order_id=? AND state='creating'",
      [invoice.id, invoice.url, order.id]);
    return invoice.url;
  } catch (error) {
    if (error instanceof RequestError && error.code === 'SLICKPAY_REQUEST_REFUSED') {
      // A definitive refusal creates no invoice. An uncertain response must never cause a second POST.
      await pool.execute("DELETE FROM slickpay_invoice WHERE order_id=? AND state='creating'", [order.id]);
      throw error;
    }
    await pool.execute("UPDATE slickpay_invoice SET state='review' WHERE order_id=? AND state='creating'", [order.id]);
    throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
  }
}

async function flagInvoice(db: PoolConnection, orderId: string, actor: string, state: InvoiceRow['state'], reason: string) {
  if (state !== 'review') {
    await db.execute("UPDATE slickpay_invoice SET state='review' WHERE order_id=?", [orderId]);
    await record(db, orderId, 'order.slickpay-review', actor, { reason });
  }
  return 'review' as const;
}

export async function reconcileSlickPay(pool: Pool, provider: SlickPay, action: InvoiceAccess) {
  const order = await invoiceOrder(pool, action);
  const invoice = await invoiceFor(pool, order.id);
  if (!invoice || invoice.merchant_account !== provider.account) {
    throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
  }
  if (invoice.state === 'confirmed') return 'confirmed' as const;
  const candidate = 'operator' in action && (invoice.state === 'review' || invoice.stale_creation)
    ? z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/).safeParse(action.foundInvoice).data : undefined;
  const invoiceId = invoice.invoice_id ?? candidate;
  if (!invoiceId) throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
  const payment = await provider.read(invoiceId);
  const actor = 'customer' in action ? action.customer : action.operator;
  return transaction(pool, async (db) => {
    const current = await invoiceOrder(db, action, true);
    const bound = await invoiceFor(db, current.id);
    if (!bound) throw new RequestError(409, 'SLICKPAY_RECONCILIATION_REQUIRED');
    if (bound.state === 'confirmed') return 'confirmed' as const;
    if (payment.state === 'pending') return 'pending' as const;
    if (payment.state !== 'paid' || current.state !== 'pending-payment' || current.payment_method ||
      payment.invoiceId !== (bound.invoice_id ?? candidate) || payment.reference !== current.id || payment.account !== bound.merchant_account ||
      payment.currency !== 'DZD' || payment.amountDzd !== current.price_dzd) {
      return flagInvoice(db, current.id, actor, bound.state, 'payment-evidence');
    }
    if (current.renews_title_id) {
      try {
        await ownTitle(db, current.customer_id, current.renews_title_id);
      } catch (error) {
        if (error instanceof RequestError && ['TITLE_SUSPENDED', 'TITLE_REVOKED'].includes(error.code)) {
          return flagInvoice(db, current.id, actor, bound.state, error.code);
        }
        throw error;
      }
    }
    await db.execute("UPDATE purchase_order SET payment_method='slickpay',payment_reference=?,confirmed_by=? WHERE id=?",
      [payment.invoiceId, 'slickpay:sandbox', current.id]);
    await db.execute("UPDATE slickpay_invoice SET state='confirmed',invoice_id=? WHERE order_id=?", [payment.invoiceId, current.id]);
    await record(db, current.id, 'order.slickpay-confirmed', actor,
      { invoiceId: payment.invoiceId, amountDzd: payment.amountDzd, currency: payment.currency });
    if (current.renews_title_id) await extend(db, current, 'slickpay:sandbox');
    else await fulfil(db, current, 'slickpay:sandbox');
    return 'confirmed' as const;
  });
}

// The publisher examined the documents of a held request and decides, with its motive (D-113, D-115).
type ReviewDecision = { orderId: string; operator: string; reason: string; registrationRevision?: number };
function review(approve: boolean) {
  return (pool: Pool, input: ReviewDecision) => transaction(pool, async (db) => {
    if (approve) await lockFreeDecisions(db);
    const [rows] = await db.execute<(Order & { registration_revision: number })[]>(
      `SELECT o.id,o.customer_id,o.offer,o.state,o.renews_title_id,c.registration_revision
       FROM purchase_order o JOIN customer c ON c.id=o.customer_id WHERE o.id=? FOR UPDATE`, [input.orderId]);
    const order = rows[0];
    if (!order) throw new RequestError(404, 'NOT_FOUND');
    if (order.state !== 'pending-review') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (input.registrationRevision !== undefined && input.registrationRevision !== order.registration_revision) {
      throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    }
    if (approve) await assertHolderEdition(db, order.customer_id, catalogue.offers[order.offer].edition);
    await record(db, order.id, approve ? 'order.review-approved' : 'order.review-refused', input.operator,
      { reason: input.reason });
    if (approve) {
      await db.execute('UPDATE customer SET registration_reviewed_at=UTC_TIMESTAMP(3) WHERE id=?', [order.customer_id]);
      return { titleId: order.renews_title_id ? await extend(db, order, input.operator) : await fulfil(db, order, input.operator) };
    }
    await db.execute("UPDATE purchase_order SET state='cancelled' WHERE id=?", [order.id]);
    await notify(db, order.customer_id, 'review-refused');
    return { titleId: '' };
  });
}

export const approveReview = review(true);
export const refuseReview = review(false);

type Title = RowDataPacket & {
  id: string; edition: 'essentiel' | 'pro'; term: 'annual' | 'perpetual'; valid_until: string | null;
  revoked_at: string | null; suspended_at: string | null; issued_at: string;
  key_digest: Buffer | null; key_sealed: Buffer | null;
};

async function ownTitle(db: PoolConnection, customer: string, id: string) {
  const [rows] = await db.execute<Title[]>(
    `SELECT id,edition,term,valid_until,revoked_at,suspended_at,issued_at,key_digest,key_sealed FROM title
     WHERE id=? AND customer_id=? FOR UPDATE`, [id, customer]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  assertStanding(rows[0]);
  return rows[0];
}

function assertStanding(title: { revoked_at: string | null; suspended_at: string | null }) {
  if (title.revoked_at) throw new RequestError(409, 'TITLE_REVOKED');
  if (title.suspended_at) throw new RequestError(409, 'TITLE_SUSPENDED');
}

const endOf = (title: Title) => new Date(title.valid_until!.replace(' ', 'T') + 'Z').getTime();

// One more year after the current end, or from today when it has passed.
async function prolong(db: PoolConnection, title: Title, actor: string, detail: object) {
  const next = new Date(Math.max(endOf(title), Date.now()) + year);
  await db.execute('UPDATE title SET valid_until=? WHERE id=?', [next, title.id]);
  await grantOffered(db, title.id);
  await record(db, title.id, 'title.renewed', actor, detail);
  return next;
}

async function extend(db: PoolConnection, order: Order, actor: string) {
  const title = await ownTitle(db, order.customer_id, order.renews_title_id!);
  if (title.edition === 'essentiel') await assertNotBlocked(db, order.customer_id, title.issued_at);
  await db.execute("UPDATE purchase_order SET state='fulfilled',fulfilled_at=UTC_TIMESTAMP(3) WHERE id=?", [order.id]);
  await prolong(db, title, actor, { order: order.id });
  await notify(db, order.customer_id, 'title-issued');
  return title.id;
}

type KeyRequest = { customer: string; replace?: boolean } | { operator: string };

// The digest authenticates activation. A separate, title-bound ciphertext permits recovery after step-up.
export async function issueKey(pool: Pool, titleId: string, who: KeyRequest, publisherKey?: Buffer) {
  if (!publisherKey) throw new RequestError(503, 'LICENCE_KEY_UNAVAILABLE');
  const storageKey = Buffer.from(hkdfSync('sha256', publisherKey, '', 'nassij:licence-key-storage:v1', 32));
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    let customer: string;
    if ('customer' in who) {
      customer = who.customer;
    } else {
      const [owners] = await db.execute<(RowDataPacket & { customer_id: string })[]>(
        'SELECT customer_id FROM title WHERE id=?', [titleId]);
      if (!owners[0]) throw new RequestError(404, 'NOT_FOUND');
      customer = owners[0].customer_id;
    }
    const title = await ownTitle(db, customer, titleId);
    await assertHolderEdition(db, customer, title.edition);
    const actor = 'customer' in who ? who.customer : who.operator;
    const context = Buffer.from('nassij:licence-key:v1:' + title.id + ':' + customer);
    const replace = 'customer' in who && who.replace;
    if (title.key_digest && !replace) {
      if (!title.key_sealed) throw new RequestError(409, 'LICENCE_KEY_REPLACEMENT_REQUIRED');
      let licenceKey: string;
      try {
        licenceKey = openSealedBytes(title.key_sealed, storageKey, context).toString('utf8');
      } catch {
        throw new RequestError(409, 'LICENCE_KEY_REPLACEMENT_REQUIRED');
      }
      if (!digest(licenceKey).equals(title.key_digest)) throw new RequestError(409, 'LICENCE_KEY_REPLACEMENT_REQUIRED');
      await record(db, title.id, 'title.key-recovered', actor);
      return { licenceKey };
    }
    const licenceKey = secretToken();
    await db.execute('UPDATE title SET key_digest=?,key_sealed=? WHERE id=?',
      [digest(licenceKey), sealBytes(Buffer.from(licenceKey), storageKey, context), titleId]);
    await record(db, titleId, title.key_digest ? 'title.key-replaced' : 'title.key-issued', actor);
    return { licenceKey };
  });
}

// An annual title renews near its end or after it, once the terms in force are accepted again. Essentiel renews free
// of charge; Pro waits for the publisher to reconcile the payment.
export async function renewTitle(pool: Pool, customer: string, titleId: string, body: unknown, sale: Sale) {
  const parsed = z.strictObject({ acceptedTerms: z.string(), ...declaration, ...officialNames }).safeParse(body);
  if (!parsed.success || parsed.data.acceptedTerms !== sale.termsVersion) throw new RequestError(409, 'TERMS_NOT_ACCEPTED');
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const title = await ownTitle(db, customer, titleId);
    if (title.term !== 'annual') {
      throw new RequestError(409, 'OFFER_NOT_ELIGIBLE');
    }
    await assertHolderEdition(db, customer, title.edition);
    if (endOf(title) - Date.now() > renewalWindow) throw new RequestError(409, 'RENEWAL_TOO_EARLY');
    if (title.edition === 'essentiel') {
      await assertNotBlocked(db, customer, title.issued_at);
      const [holders] = await db.execute<(RowDataPacket & { declared: number })[]>(
        'SELECT registration_wilaya IS NOT NULL AS declared FROM customer WHERE id=? FOR UPDATE', [customer]);
      if (!holders[0]!.declared && complete(parsed.data)) {
        await declare(db, customer, parsed.data);
        await assertHolderEdition(db, customer, title.edition);
      }
      await completeNames(db, customer, parsed.data);
      const [pending] = await db.execute<Order[]>(
        "SELECT id FROM purchase_order WHERE renews_title_id=? AND state='pending-review' LIMIT 1", [titleId]);
      if (pending[0]) return { orderId: pending[0].id, state: 'pending-review' as const };
      const reasons = await renewalIdentityReasons(db, customer);
      if (reasons.length) {
        const id = randomUUID();
        await db.execute(`INSERT INTO purchase_order
          (id,customer_id,offer,catalogue_version,price_dzd,terms_version,state,review_reasons,renews_title_id)
          VALUES (?,?,'essentiel',?,0,?,'pending-review',?,?)`,
        [id, customer, catalogue.version, parsed.data.acceptedTerms, reasons.join(','), titleId]);
        await record(db, id, 'order.created', customer, { offer: 'essentiel', priceDzd: 0, renews: titleId });
        await record(db, id, 'order.review-requested', customer, { reasons });
        await notify(db, customer, 'review-requested');
        return { orderId: id, state: 'pending-review' as const };
      }
      const next = await prolong(db, title, customer, { terms: parsed.data.acceptedTerms });
      return { validUntil: next.toISOString() };
    }
    const [waiting] = await db.execute<Order[]>(
      "SELECT id FROM purchase_order WHERE renews_title_id=? AND state='pending-payment' LIMIT 1", [titleId]);
    if (waiting[0]) return { orderId: waiting[0].id, state: 'pending-payment' as const };
    const id = randomUUID();
    const price = catalogue.offers['pro-annual'].priceDzd;
    await db.execute(
      `INSERT INTO purchase_order (id,customer_id,offer,catalogue_version,price_dzd,terms_version,state,renews_title_id)
       VALUES (?,?,'pro-annual',?,?,?,'pending-payment',?)`,
      [id, customer, catalogue.version, price, parsed.data.acceptedTerms, titleId]);
    await record(db, id, 'order.created', customer, { offer: 'pro-annual', priceDzd: price, renews: titleId });
    return { orderId: id, state: 'pending-payment' as const };
  });
}

export async function customerHistory(pool: Pool, customer: string) {
  const [orders] = await pool.execute<RowDataPacket[]>(
    'SELECT id,offer,price_dzd,state,created_at,fulfilled_at FROM purchase_order WHERE customer_id=? ORDER BY created_at', [customer]);
  const [titles] = await pool.execute<RowDataPacket[]>(
    `SELECT t.id,t.edition,t.term,t.software_version,t.valid_until,t.revoked_at,t.suspended_at,t.key_digest IS NOT NULL AS has_key,
       t.key_sealed IS NOT NULL AS recoverable_key,a.id AS activation_id,a.domain,
       a.installation_id,a.state AS activation_state,a.lease_until,a.released_at,a.release_confirmed_at FROM title t
     LEFT JOIN activation a ON a.title_id=t.id AND a.state<>'pending' WHERE t.customer_id=? ORDER BY t.issued_at,a.activated_at`,
    [customer]);
  return { orders, titles };
}

export async function customerOrder(pool: Pool, customer: string, id: string) {
  const [orders] = await pool.execute<RowDataPacket[]>(
    `SELECT o.id,o.offer,o.price_dzd,o.state,o.created_at,o.fulfilled_at,manual_issue_reason IS NOT NULL AS manual_issue,
       i.state AS slickpay_state,i.invoice_id IS NOT NULL AS slickpay_identified,i.checkout_url,
       FIND_IN_SET('csa-name-v1',COALESCE(review_reasons,''))>0 AS eligibility_review,
       FIND_IN_SET('identity-incomplete',COALESCE(review_reasons,''))>0 AS identity_incomplete
     FROM purchase_order o LEFT JOIN slickpay_invoice i ON i.order_id=o.id WHERE o.customer_id=? AND o.id=?`, [customer, id]);
  if (!orders[0]) throw new RequestError(404, 'NOT_FOUND');
  return orders[0];
}
