import { Router, RequestHandler } from 'express';
import crypto from 'crypto';
import { env } from '../config';
import { Settings, Txn, User } from '../models';
import { auth, Fail } from '../http';
export const plans = async (): Promise<any[]> => JSON.parse((await Settings.findOne({ key: 'main' }))?.plans || '[]');
const paystack = async (path: string, body?: object): Promise<any> => {
  if (!env.paystack) throw new Fail(503, 'Payments are not configured');
  const r = await fetch('https://api.paystack.co' + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${env.paystack}`, 'Content-Type': 'application/json' } });
  const d: any = await r.json(); if (!r.ok || !d.status) throw new Fail(502, 'Paystack request failed'); return d.data;
};
async function settle(reference: string) {
  const t = await Txn.findOne({ reference }); if (!t) throw new Fail(404, 'Payment not found');
  if (t.status === 'success') return;
  const d = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (d.status !== 'success' || d.amount !== t.amount * 100 || d.currency !== 'NGN') throw new Fail(402, 'Payment is not confirmed');
  // Only the request that flips the status grants credits.
  if (await Txn.findOneAndUpdate({ reference, status: 'pending' }, { status: 'success' })) await User.updateOne({ _id: t.owner }, { $inc: { credits: t.credits } });
}
export const webhook: RequestHandler = async (req, res) => {
  const sig = crypto.createHmac('sha512', env.paystack ?? '').update(req.body).digest('hex');
  if (!env.paystack || sig !== req.headers['x-paystack-signature']) throw new Fail(401, 'Bad signature');
  const e = JSON.parse(req.body.toString()); if (e.event === 'charge.success') await settle(e.data.reference);
  res.sendStatus(200);
};
const r = Router();
r.get('/plans', async (_req, res) => res.json({ plans: await plans() }));
r.post('/checkout', auth, async (req: any, res) => {
  const p = (await plans()).find(x => x.id === req.body.planId); if (!p) throw new Fail(404, 'Plan not found');
  const reference = `um_${crypto.randomUUID()}`;
  await Txn.create({ owner: req.user.id, reference, amount: p.price, credits: p.credits, plan: p.name });
  const d = await paystack('/transaction/initialize', { email: req.user.email, amount: p.price * 100, reference, callback_url: `${env.origins[0]}/subscription` });
  res.json({ authorizationUrl: d.authorization_url });
});
r.get('/verify', auth, async (req: any, res) => { const reference = String(req.query.reference); if (!(await Txn.exists({ reference, owner: req.user.id }))) throw new Fail(404, 'Payment not found'); await settle(reference); res.json({ message: 'Payment confirmed' }); });
r.get('/history', auth, async (req: any, res) => res.json({ items: (await Txn.find({ owner: req.user.id }).sort('-createdAt')).map(t => ({ plan: t.plan, amount: t.amount, status: t.status })) }));
export default r;
