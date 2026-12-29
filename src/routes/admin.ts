import { Router } from 'express';
import { User, Material, Song, Quiz, Txn, Settings } from '../models';
import { auth, admin, Fail, text } from '../http';
import { audioBucket } from '../services/songs';
import { plans } from './billing';
const r = Router(); r.use(auth, admin);
const rows = async (M: any, fields: string, filter = {}) => (await M.find(filter).sort('-createdAt').limit(200).select(fields).lean()).map(({ _id, ...d }: any) => d);
const revenue = async () => (await Txn.aggregate([{ $match: { status: 'success' } }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0]?.t ?? 0;
r.get('/settings', async (_req, res) => res.json({ settings: { plans: JSON.stringify(await plans()) } }));
r.patch('/settings', async (req, res) => {
  let p: any; try { p = JSON.parse(req.body.plans); } catch { throw new Fail(400, 'Plans must be valid JSON'); }
  if (!Array.isArray(p) || !p.every(x => x.id && x.name && x.price > 0 && x.songs > 0 && [1, 2, 3].includes(x.minutes))) throw new Fail(400, 'Each plan needs id, name, price, songs and minutes (1 to 3)');
  await Settings.updateOne({ key: 'pricing-2' }, { plans: JSON.stringify(p) }, { upsert: true }); res.json({});
});
const userRows = async () => {
  const [users, songs] = await Promise.all([User.find().sort('-createdAt').limit(200).lean(), Song.aggregate([{ $group: { _id: '$owner', made: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } } } }])]);
  const by = new Map(songs.map((s: any) => [String(s._id), s]));
  return users.map((u: any) => ({ name: u.name, email: u.email, university: u.university, role: u.role, status: u.status, 'songs made': by.get(String(u._id))?.made ?? 0, 'songs failed': by.get(String(u._id))?.failed ?? 0, 'free song': u.freeUsed ? 'Used' : 'Available', credits: u.credits, plan: u.plan }));
};
const songRows = async () => {
  const songs: any[] = await Song.find().sort('-createdAt').limit(200).populate('owner', 'email').lean();
  const files = await audioBucket().find({ _id: { $in: songs.map(s => s.audioId).filter(Boolean) } }).toArray();
  const size = new Map(files.map(f => [String(f._id), Math.round(f.length / 1024)]));
  return songs.map(s => ({ id: String(s._id), student: s.owner?.email, title: s.title, status: s.status, 'asked (sec)': s.seconds ?? '', 'file (KB)': size.get(String(s.audioId)) ?? '', 'paid with': s.charge, created: s.createdAt?.toISOString().slice(0, 16).replace('T', ' '), audioUrl: s.audioUrl }));
};
// One more free song for a student. Plans stay hidden from them until they use it.
r.post('/free-song', async (req, res) => {
  const u = await User.findOneAndUpdate({ email: text(req.body.email, 'Email').toLowerCase() }, { freeUsed: false, freeRetry: true });
  if (!u) throw new Fail(404, 'No user has that email');
  res.json({ message: 'Free song given' });
});
r.get('/:tab', async (req, res) => {
  const t = String(req.params.tab); const views: Record<string, () => Promise<any>> = {
    overview: async () => ({ totals: { students: await User.countDocuments({ role: 'student' }), songs: await Song.countDocuments(), materials: await Material.countDocuments(), quizzes: await Quiz.countDocuments() } }),
    users: async () => ({ items: await userRows() }),
    universities: async () => ({ items: (await User.aggregate([{ $match: { university: { $nin: [null, ''] } } }, { $group: { _id: '$university', students: { $sum: 1 } } }])).map(u => ({ university: u._id, students: u.students })) }),
    subscriptions: async () => ({ items: await rows(Txn, 'plan amount credits createdAt', { status: 'success' }) }),
    songs: async () => ({ items: await songRows() }),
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
