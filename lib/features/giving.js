// Gifts of money, taken by Stripe.
//
//   STRIPE_SECRET_KEY                   turns this on
//   feature_settings, field `giving`    { on, currency, amounts, funds, name, address, line, timeZone }
//   givers                              hash, email -> their customer id at Stripe
//
// Nothing about a gift is kept here. Cards are typed on Stripe's own page, and
// what somebody has given is asked of Stripe each time, for that person alone.
// Nobody who runs the portal is shown who gave what: that is in Stripe, to those
// with an account there.
import { randomUUID } from 'node:crypto';
import { appBaseUrl, db, k } from '../portal';
import { settingsOf } from './settings';
import { cleanBlock, cleanLine } from './util';

const secret = () => (process.env.STRIPE_SECRET_KEY || '').trim();
export const givingReady = () => Boolean(secret());
const GIVERS = () => k('givers');

// Those counted without a smaller coin are sent to Stripe as they are.
export const CURRENCIES = ['usd', 'gbp', 'eur', 'cad', 'aud', 'nzd', 'sgd', 'hkd', 'cny', 'php', 'myr', 'mxn', 'brl', 'zar', 'chf', 'jpy', 'krw'];
const WHOLE = new Set(['jpy', 'krw']);
const unit = (currency) => (WHOLE.has(currency) ? 1 : 100);

const isZone = (zone) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return typeof zone === 'string' && zone.length > 0;
  } catch {
    return false;
  }
};

export function cleanGiving(input) {
  const list = (value) => (Array.isArray(value) ? value : []);
  return {
    on: input?.on === true,
    currency: CURRENCIES.includes(input?.currency) ? input.currency : 'usd',
    amounts: [...new Set(list(input?.amounts).map(Number))].filter((n) => Number.isInteger(n) && n > 0 && n <= 1e6).slice(0, 6),
    funds: [...new Set(list(input?.funds).map((f) => cleanLine(f, 60)))].filter(Boolean).slice(0, 12),
    name: cleanLine(input?.name, 120),
    address: cleanBlock(input?.address, 300),
    line: cleanBlock(input?.line, 500),
    timeZone: isZone(input?.timeZone) ? input.timeZone : 'UTC',
  };
}
export const givingSettings = async () => cleanGiving(await settingsOf('giving'));

// Stripe takes a form, with a[b][c] for what is inside something.
export function formOf(params, prefix = '', out = new URLSearchParams()) {
  for (const [name, value] of Object.entries(params)) {
    const field = prefix ? `${prefix}[${name}]` : name;
    if (value === undefined || value === null) continue;
    if (typeof value === 'object') formOf(value, field, out);
    else out.append(field, String(value));
  }
  return out;
}

class StripeError extends Error {}
async function stripe(path, params = {}, method = 'GET') {
  const form = formOf(params);
  const res = await fetch(`https://api.stripe.com/v1/${path}${method === 'GET' && form.size ? `?${form}` : ''}`, {
    method,
    headers: {
      authorization: `Bearer ${secret()}`,
      ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': randomUUID() } : {}),
    },
    body: method === 'POST' ? form.toString() : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data;
  const err = new StripeError(`Stripe answered ${res.status}: ${data?.error?.code || data?.error?.type || 'unknown'}`);
  // Written by Stripe for whoever is paying only when it is about the card or
  // the amount; anything else is about how this is set up.
  err.code = data?.error?.code || '';
  err.param = data?.error?.param || '';
  throw err;
}

const customerOf = async (email) => {
  const id = await db().hget(GIVERS(), email);
  return typeof id === 'string' && /^cus_\w+$/.test(id) ? id : null;
};
async function makeCustomer(email, name) {
  const { id } = await stripe('customers', { email, name }, 'POST');
  await db().hset(GIVERS(), { [email]: id });
  return id;
}

// -> { url } of Stripe's page, or { error }
export async function startGift({ email, name }, { amount, fund, monthly }, settings) {
  const cents = Math.round(Number(amount) * unit(settings.currency));
  if (!Number.isFinite(cents) || cents < 1 || cents > 1e6 * unit(settings.currency)) return { error: 'How much would you like to give?' };
  if (settings.funds.length && !settings.funds.includes(fund)) return { error: 'Choose what it is for' };
  const about = settings.funds.length ? fund : 'Gift';
  const session = (customer) =>
    stripe(
      'checkout/sessions',
      {
        mode: monthly ? 'subscription' : 'payment',
        customer,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: settings.currency,
              unit_amount: cents,
              product_data: { name: [settings.name, about].filter(Boolean).join(': ') },
              ...(monthly ? { recurring: { interval: 'month' } } : {}),
            },
          },
        ],
        ...(monthly
          ? { subscription_data: { description: about, metadata: { fund: about } } }
          : { submit_type: 'donate', payment_intent_data: { description: about, metadata: { fund: about } } }),
        success_url: `${appBaseUrl()}/giving?thanks=1`,
        cancel_url: `${appBaseUrl()}/giving`,
      },
      'POST'
    );
  try {
    try {
      return { url: (await session((await customerOf(email)) || (await makeCustomer(email, name)))).url };
    } catch (err) {
      // Deleted at Stripe, or from before the key was changed.
      if (err.code !== 'resource_missing' || err.param !== 'customer') throw err;
      return { url: (await session(await makeCustomer(email, name))).url };
    }
  } catch (err) {
    if (err.code === 'amount_too_small') return { error: 'That is less than Stripe can take. Choose a larger amount.' };
    if (err.code === 'amount_too_large') return { error: 'That is more than can be given at once here.' };
    throw err;
  }
}

// Stripe's own page for changing a card or stopping a monthly gift.
export async function manageUrl(email) {
  const customer = await customerOf(email);
  return customer ? (await stripe('billing_portal/sessions', { customer, return_url: `${appBaseUrl()}/giving` }, 'POST')).url : null;
}

const yearIn = (seconds, timeZone) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone }).format(seconds * 1000));
const dayIn = (seconds, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(seconds * 1000);

// One person's gifts in one year, oldest first, less anything given back:
// { gifts: [{ day, fund, amount, currency }], totals: [{ currency, amount }] }
// Amounts are in whole units, such as 12.5. By the organisation's own calendar:
// a gift at the end of December belongs to the year it was given in there.
export async function giftsIn(email, year, { timeZone }) {
  const customer = await customerOf(email);
  const gifts = [];
  const day = 24 * 3600;
  let after;
  for (let page = 0; customer && page < 20; page += 1) {
    const { data, has_more: more } = await stripe('charges', {
      customer,
      limit: 100,
      created: { gte: Date.UTC(year, 0, 1) / 1000 - day, lt: Date.UTC(year + 1, 0, 1) / 1000 + day },
      starting_after: after,
    });
    for (const charge of data) {
      const left = charge.amount - (charge.amount_refunded || 0);
      if (charge.status !== 'succeeded' || !charge.paid || left <= 0 || yearIn(charge.created, timeZone) !== year) continue;
      gifts.push({
        day: dayIn(charge.created, timeZone),
        // A monthly gift's charges do not carry what it is for.
        fund: cleanLine(charge.metadata?.fund, 60) || 'Monthly gift',
        amount: left / unit(charge.currency),
        currency: charge.currency,
      });
    }
    if (!more || !data.length) break;
    after = data[data.length - 1].id;
  }
  const totals = new Map();
  for (const g of gifts) totals.set(g.currency, (totals.get(g.currency) || 0) + Math.round(g.amount * unit(g.currency)));
  return { gifts: gifts.reverse(), totals: [...totals].map(([currency, sum]) => ({ currency, amount: sum / unit(currency) })) };
}

// [{ amount, currency, fund }] for the gifts still being made each month.
export async function monthlyGifts(email) {
  const customer = await customerOf(email);
  if (!customer) return [];
  const { data } = await stripe('subscriptions', { customer, limit: 20 });
  return data
    .filter((s) => ['active', 'past_due', 'trialing'].includes(s.status) && !s.cancel_at_period_end)
    .map((s) => {
      const price = s.items?.data?.[0]?.price;
      return { amount: (price?.unit_amount || 0) / unit(price?.currency), currency: price?.currency || '', fund: cleanLine(s.metadata?.fund, 60) };
    });
}
export const hasGiven = async (email) => Boolean(await customerOf(email));
// A monthly gift goes on until it is stopped at Stripe: Tools and the README say so.
export const forgetGiver = (email) => db().hdel(GIVERS(), email);
