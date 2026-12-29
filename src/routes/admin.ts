import { Router } from 'express';
import { User, Material, Song, Quiz, Txn, Settings } from '../models';
import { auth, admin, Fail } from '../http';
import { plans } from './billing';
const r = Router(); r.use(auth, admin);
const rows = async (M: any, fields: string, filter = {}) => (await M.find(filter).sort('-createdAt').limit(200).select(fields).lean()).map(({ _id, ...d }: any) => d);
const revenue = async () => (await Txn.aggregate([{ $match: { status: 'success' } }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0]?.t ?? 0;
r.get('/settings', async (_req, res) => res.json({ settings: { plans: JSON.stringify(await plans()) } }));
r.patch('/settings', async (req, res) => {
  let p: any; try { p = JSON.parse(req.body.plans); } catch { throw new Fail(400, 'Plans must be valid JSON'); }
  if (!Array.isArray(p) || !p.every(x => x.id && x.name && x.price > 0 && x.songs > 0 && [1, 2, 3].includes(x.minutes))) throw new Fail(400, 'Each plan needs id, name, price, songs and minutes (1 to 3)');
  await Settings.updateOne({ key: 'main' }, { plans: JSON.stringify(p) }, { upsert: true }); res.json({});
});
r.get('/:tab', async (req, res) => {
  const t = String(req.params.tab); const views: Record<string, () => Promise<any>> = {
    overview: async () => ({ totals: { students: await User.countDocuments({ role: 'student' }), songs: await Song.countDocuments(), materials: await Material.countDocuments(), quizzes: await Quiz.countDocuments() } }),
    users: async () => ({ items: await rows(User, 'name email university role status credits') }),
    universities: async () => ({ items: (await User.aggregate([{ $match: { university: { $nin: [null, ''] } } }, { $group: { _id: '$university', students: { $sum: 1 } } }])).map(u => ({ university: u._id, students: u.students })) }),
    subscriptions: async () => ({ items: await rows(Txn, 'plan amount credits createdAt', { status: 'success' }) }),
    songs: async () => ({ items: await rows(Song, 'title course status audioUrl') }),
    materials: async () => ({ items: await rows(Material, 'title course createdAt') }),
    quizzes: async () => ({ items: await rows(Quiz, 'title difficulty createdAt') }),
    transactions: async () => ({ items: await rows(Txn, 'reference plan amount status createdAt') }),
    revenue: async () => ({ totals: { 'gross revenue (NGN)': await revenue() } }),
    online: async () => ({ items: await rows(User, 'name email university role lastSeen', { lastSeen: { $gt: new Date(Date.now() - 5 * 60000) } }) }),
  };
  if (!Object.hasOwn(views, t)) throw new Fail(404, 'Not found');
  res.json(await views[t]());
});
export default r;
