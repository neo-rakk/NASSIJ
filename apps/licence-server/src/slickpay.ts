// Editor licence invoices only. The transport is pinned to the provider sandbox.
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

const base = 'https://devapi.slick-pay.com/api/v2/users/invoices';
const invoiceId = z.union([z.number().int().positive().max(Number.MAX_SAFE_INTEGER).transform(String),
  z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)]);
const dinars = z.union([z.number().int().nonnegative().max(99_999_999),
  z.string().regex(/^\d{1,8}(?:\.0{1,2})?$/).transform(Number)]);
const checkout = z.string().max(500).refine((value) => {
  try {
    const url = new URL(value);
    return ['https://devapi.slick-pay.com', 'https://dev.transfer.slick-pay.com'].includes(url.origin) &&
      !url.username && !url.password && !url.search && !url.hash &&
      /^\/api\/v2\/(?:users\/invoices\/)?satim\/payment\/[a-zA-Z0-9_-]+$/.test(url.pathname);
  } catch { return false; }
});

const setting = z.strictObject({
  bearer: z.string().regex(/^[^\s\p{Cc}]{1,256}$/u),
  account: z.uuid(),
  contact: z.uuid(),
});
type Settings = z.infer<typeof setting>;

export function slickPaySettings(env: NodeJS.ProcessEnv) {
  const bearer = env.LICENCE_SLICKPAY_SANDBOX_BEARER;
  const account = env.LICENCE_SLICKPAY_SANDBOX_ACCOUNT;
  const contact = env.LICENCE_SLICKPAY_SANDBOX_CONTACT;
  if (!bearer && !account && !contact) return undefined;
  const parsed = setting.safeParse({ bearer, account, contact });
  if (!parsed.success) throw new Error('SLICKPAY_SANDBOX_SETTINGS_INVALID');
  return parsed.data;
}

type Invoice = { id: string; url: string };
type PaymentReading = { state: 'pending' | 'review' } | {
  state: 'paid'; invoiceId: string; reference: string; amountDzd: number; account: string; currency: 'DZD';
};
export type SlickPay = {
  account: string;
  create(input: { orderId: string; amountDzd: number; label: string; returnUrl: string }): Promise<Invoice>;
  read(id: string): Promise<PaymentReading>;
};

const status = z.object({ success: z.literal(1), completed: z.union([z.literal(0), z.literal(1)]).optional(),
  data: z.object({ payment_status: z.enum(['paid', 'unpaid']).optional() }).passthrough().optional() });

// Public examples describe status but omit the financial fields. They cannot by themselves settle an order.
// Accept a paid response only when it carries explicit evidence for every match, including the amount paid.
const paymentEvidence = z.object({
  id: invoiceId, note: z.uuid(), account: z.uuid(), currency: z.literal('DZD'),
  amount: dinars, paid_amount: dinars,
});

export function slickPay(config: Settings, transport = fetch): SlickPay {
  async function request(method: 'GET' | 'POST', path: string, input?: object): Promise<unknown> {
    let response: Response;
    try {
      response = await transport(base + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(12_000),
        headers: { accept: 'application/json', authorization: 'Bearer ' + config.bearer,
          ...(input && { 'content-type': 'application/json' }) },
        body: input === undefined ? undefined : JSON.stringify(input),
      });
    } catch {
      throw new RequestError(503, 'SLICKPAY_UNAVAILABLE');
    }
    if ([401, 403, 422].includes(response.status)) throw new RequestError(503, 'SLICKPAY_REQUEST_REFUSED');
    if (!response.ok) throw new RequestError(503, 'SLICKPAY_UNAVAILABLE');
    return response.json().catch(() => { throw new RequestError(503, 'SLICKPAY_UNAVAILABLE'); });
  }
  return {
    account: config.account,
    async create({ orderId, amountDzd, label, returnUrl }) {
      const invoice = await request('POST', '', {
        amount: amountDzd, account: config.account, contact: config.contact, url: returnUrl, note: orderId,
        items: [{ name: label, price: amountDzd, quantity: 1 }],
      });
      const parsed = z.object({ success: z.literal(1), id: invoiceId, url: checkout }).safeParse(invoice);
      if (!parsed.success) throw new RequestError(503, 'SLICKPAY_UNAVAILABLE');
      return { id: parsed.data.id, url: parsed.data.url };
    },
    async read(id) {
      const read = status.safeParse(await request('GET', '/' + encodeURIComponent(id)));
      if (!read.success) return { state: 'review' };
      const { completed, data } = read.data;
      if (completed === 0 && data?.payment_status === 'paid' || completed === 1 && data?.payment_status === 'unpaid') {
        return { state: 'review' };
      }
      if (completed === 0 || data?.payment_status === 'unpaid') return { state: 'pending' };
      const evidence = paymentEvidence.safeParse(data);
      if (data?.payment_status !== 'paid' || !evidence.success || evidence.data.amount !== evidence.data.paid_amount) {
        return { state: 'review' };
      }
      const payment = evidence.data;
      return { state: 'paid', invoiceId: payment.id, reference: payment.note, amountDzd: payment.paid_amount,
        account: payment.account, currency: payment.currency };
    },
  };
}
