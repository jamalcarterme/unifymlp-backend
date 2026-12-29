import { Router } from 'express';
import multer from 'multer';
import study from './study';
import { later } from '../services/later';
import { Job } from '../models';
import { fileParts } from '../services/files';
import { Material, Course, Playlist, Song, Quiz, Attempt, User, Play } from '../models';
import { auth, Fail, text } from '../http';
import { gemini } from '../services/gemini';
import { music } from '../services/music';
import { audioBucket, refresh, refundCharge } from '../services/songs';
const r = Router(); r.use(auth);
r.use('/study', study);
r.get('/tasks/:id', async (req: any, res) => {
  const j: any = /^[a-f\d]{24}$/i.test(req.params.id) && (await Job.findOne({ _id: req.params.id, owner: req.user.id }));
  if (!j) throw new Fail(404, 'Not found');
  res.json({ done: j.done, result: j.result, error: j.error });
});
const upload = multer({ limits: { fileSize: 8e6, files: 5 } });
const own = async (M: any, req: any, id: unknown) => { const d = /^[a-f\d]{24}$/i.test(String(id)) && (await M.findOne({ _id: id, owner: req.user.id })); if (!d) throw new Fail(404, 'Not found'); return d; };
const songView = (s: any) => ({ id: s.id, title: s.title, course: s.course, genre: s.genre, status: s.status, audioUrl: s.audioUrl, lyrics: s.lyrics, shared: s.shared });
// A student can play their own songs and finished songs that others shared.
const visible = (req: any) => ({ $or: [{ owner: req.user._id }, { shared: true, status: 'completed' }] });
const playable = async (req: any, id: unknown) => {
  const s = /^[a-f\d]{24}$/i.test(String(id)) && (await Song.findOne({ _id: id, ...(req.user.role !== 'admin' && visible(req)) }));
  if (!s) throw new Fail(404, 'Song not found'); return s;
};
const inOrder = async (req: any, ids: any[]) => {
  const found = new Map((await Song.find({ _id: { $in: ids }, ...visible(req) })).map((s: any) => [s.id, s]));
  return ids.map(i => found.get(String(i))).filter(Boolean).map(songView);
};
const list = (M: any, fields: string[]) => async (req: any, res: any) => res.json({ items: (await M.find({ owner: req.user.id }).sort('-createdAt').limit(100)).map((d: any) => Object.fromEntries([['id', d.id], ...fields.map(f => [f, d[f]])])) });
r.get('/materials', list(Material, ['title', 'course']));
r.post('/materials', upload.array('files'), later(async (req: any, res) => {
  const files = (req.files ?? []) as Express.Multer.File[];
  const chapter = String(req.body.chapter ?? '').replace(/["\n]/g, ' ').trim().slice(0, 80);
  const parts = [{ text: `The files may hold a whole book. Transcribe faithfully the academic content of ONE chapter only: ${chapter ? `"${chapter}"` : 'the first one'}. If the files have no chapter divisions, transcribe them as one chapter. Add nothing. If that chapter is not in the files, reply with exactly CHAPTER_NOT_FOUND.` }, ...(await fileParts(files))];
  const notes = await gemini(parts);
  if (notes.trim() === 'CHAPTER_NOT_FOUND') throw new Fail(422, 'That chapter is not in your upload. Check the number or name.');
  const m = await Material.create({ owner: req.user.id, title: chapter ? `${files[0].originalname} (${chapter})` : files[0].originalname, course: String(req.body.course ?? '').slice(0, 40), text: notes });
  res.status(201).json({ id: m.id });
}));
r.post('/lyrics', later(async (req, res) => { const m: any = await own(Material, req, req.body.materialId); const secs = Number(req.body.duration);
  const length = [60, 120, 180].includes(secs) ? ` It must be sung in ${secs / 60} minute(s), so keep it under ${secs * 13} characters.` : '';
  const maths = m.maths ? ' This is mathematics: write every formula and symbol in words exactly as spoken (x squared plus five x), keep each formula identical to the material, and repeat key formulas in the chorus.' : '';
  res.json({ lyrics: await gemini([{ text: `Write accurate, memorable educational song lyrics with [Verse], [Chorus] and [Bridge] tags on their own lines, under 2500 characters, using only this material.${length}${maths} Return only the lyrics:\n${m.text.slice(0, 60000)}` }]) }); }));

r.get('/songs', async (req: any, res) => res.json({ items: (await Promise.all((await Song.find({ owner: req.user.id }).sort('-createdAt').limit(100)).map((s: any, i: number) => i < 10 ? refresh(s) : s))).map(songView).filter(s => `${s.title} ${s.course} ${s.genre}`.toLowerCase().includes(String(req.query.q ?? '').toLowerCase())) }));
r.get('/songs/discover', async (req: any, res) => {
  const songs = await Song.find({ shared: true, status: 'completed', owner: { $ne: req.user._id } }).sort('-createdAt').limit(200).populate('owner', 'university');
  const q = String(req.query.q ?? '').toLowerCase();
  res.json({ items: songs.map((s: any) => ({ ...songView(s), shared: undefined, university: s.owner?.university ?? '' })).filter(s => `${s.title} ${s.course} ${s.genre} ${s.university}`.toLowerCase().includes(q)) });
});
r.patch('/songs/:id/share', async (req, res) => {
  const s = await own(Song, req, req.params.id);
  if (s.status !== 'completed') throw new Fail(400, 'Only finished songs can be shared');
  await Song.updateOne({ _id: s._id }, { shared: req.body.shared === true }); res.json({});
});
r.post('/songs/:id/play', async (req: any, res) => {
  const s = await playable(req, req.params.id);
  await Play.updateOne({ owner: req.user._id, song: s._id }, { $set: { updatedAt: new Date() } }, { upsert: true }); res.json({});
});
r.get('/songs/jobs/:id', async (req, res) => res.json(songView(await refresh(await own(Song, req, req.params.id)))));
r.get('/songs/:id/audio', async (req: any, res) => {
  const s = await playable(req, req.params.id);
  const file = s?.audioId && (await audioBucket().find({ _id: s.audioId }).next());
  if (!file) throw new Fail(404, 'Audio not found');
  const size = file.length; let start = 0, end = size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? ''); // iPhones need range requests
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), end); }
    else start = Math.max(size - Number(range[2]), 0);
    if (start > end) { res.status(416).set('Content-Range', `bytes */${size}`).end(); return; }
    res.status(206).set('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.set({ 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'private, max-age=86400' });
  audioBucket().openDownloadStream(s.audioId, { start, end: end + 1 }).on('error', () => res.destroy()).pipe(res);
});
r.post('/songs', async (req: any, res) => {
  const m = await own(Material, req, req.body.materialId); const lyrics = text(req.body.lyrics, 'Lyrics', 3000);
  const genre = text(req.body.genre, 'Genre', 40); const asked = Number(req.body.duration); const seconds = [120, 180].includes(asked) ? asked : 60;
  if (!music.ready) throw new Fail(503, 'Music generation is not connected yet');
  // Song plans: one song each, up to the plan's length. Older credit purchases: 1 credit per minute, 2 minutes at most.
  const max: number = req.user.maxSeconds ?? 0; const cost = max ? 1 : seconds === 120 ? 2 : 1;
  // Atomic charge: free song first, then the plan.
  const free = seconds === 60 && (await User.findOneAndUpdate({ _id: req.user.id, freeUsed: false }, { freeUsed: true }));
  if (!free) {
    if (seconds > (max || 120)) throw new Fail(402, `Your plan allows songs up to ${(max || 120) / 60} minutes`);
    if (!(await User.findOneAndUpdate({ _id: req.user.id, credits: { $gte: cost }, planExpires: { $gt: new Date() } }, { $inc: { credits: -cost } }))) throw new Fail(402, 'Choose a plan to make more songs');
  }
  const charge = free ? 'free' : 'credit';
  try {
    const providerJobId = await music.submit({ title: m.title, lyrics, genre, seconds });
    const s = await Song.create({ owner: req.user.id, materialId: m._id, seconds, title: m.title, course: m.course, lyrics, genre, status: 'generating_music', providerJobId, charge, cost });
    res.status(202).json(songView(s));
  } catch (e) { await refundCharge(req.user.id, charge, cost); throw e; }
});

r.get('/courses', list(Course, ['code', 'title']));
r.post('/courses', async (req: any, res) => { await Course.create({ owner: req.user.id, title: text(req.body.title, 'Title'), code: text(req.body.code, 'Code', 20) }); res.status(201).json({}); });
r.get('/playlists', list(Playlist, ['name']));
r.post('/playlists', async (req: any, res) => { await Playlist.create({ owner: req.user.id, name: text(req.body.name, 'Name') }); res.status(201).json({}); });
r.get('/playlists/:id', async (req: any, res) => { const p = await own(Playlist, req, req.params.id); res.json({ name: p.name, items: await inOrder(req, p.songs) }); });
r.post('/playlists/:id/songs', async (req: any, res) => {
  const p = await own(Playlist, req, req.params.id); const s = await playable(req, req.body.songId);
  await Playlist.updateOne({ _id: p._id }, { $addToSet: { songs: s._id } }); res.json({});
});
r.delete('/playlists/:id/songs/:songId', async (req: any, res) => {
  const p = await own(Playlist, req, req.params.id);
  if (/^[a-f\d]{24}$/i.test(req.params.songId)) await Playlist.updateOne({ _id: p._id }, { $pull: { songs: req.params.songId } });
  res.json({});
});
r.delete('/playlists/:id', async (req, res) => { await (await own(Playlist, req, req.params.id)).deleteOne(); res.json({}); });

r.get('/quizzes', list(Attempt, ['title', 'score']));
r.post('/quizzes', later(async (req: any, res) => {
  const m = await own(Material, req, req.body.materialId); const difficulty = ['easy', 'medium', 'hard'].includes(req.body.difficulty) ? req.body.difficulty : 'medium';
  const out = await gemini([{ text: `From only this material, write 5 ${difficulty} questions mixing multiple choice, true/false and short answer (one to three words). For choice and true/false, answer must exactly equal one of the options. For choice and true/false also give "why": an object mapping each WRONG option to one or two simple sentences telling the student why that choice is wrong. Make "explanation" say why the answer is right. Return JSON {"questions":[{"text":"","options":["only for choice or true/false"],"answer":"","explanation":"","why":{}}]}:\n${m.text.slice(0, 60000)}` }], true);
  const questions = (out.questions ?? []).filter((q: any) => q.text && q.answer).map((q: any, i: number) => ({ ...q, id: `q${i}` }));
  if (!questions.length) throw new Fail(502, 'Could not build a quiz');
  const z = await Quiz.create({ owner: req.user.id, title: m.title, difficulty, questions });
  res.status(201).json({ id: z.id, questions: questions.map(({ id, text, options }: any) => ({ id, text, options: options?.length ? options : undefined })) });
}));
r.post('/quizzes/:id/submit', async (req: any, res) => {
  const z = await own(Quiz, req, req.params.id);
  if (await Attempt.exists({ quiz: z.id, owner: req.user.id })) throw new Fail(409, 'Already submitted');
  const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Short answers are marked by exact match.
  const results = z.questions.map((q: any) => ({ question: q.text, correct: norm(req.body.answers?.[q.id]) === norm(q.answer) ? 'Yes' : 'No', yours: String(req.body.answers?.[q.id] ?? ''), answer: q.answer, explanation: q.explanation, why: norm(req.body.answers?.[q.id]) === norm(q.answer) ? undefined : q.why?.[req.body.answers?.[q.id]] }));
  const score = Math.round((results.filter((x: any) => x.correct === 'Yes').length / results.length) * 100);
  await Attempt.create({ owner: req.user.id, quiz: z.id, title: z.title, score });
  res.json({ score, results });
});
r.get('/progress', list(Attempt, ['title', 'score', 'createdAt']));
r.get('/users/profile', (req: any, res) => { res.json({ items: [{ name: req.user.name, university: req.user.university }] }); });
r.patch('/users/profile', async (req: any, res) => { await User.updateOne({ _id: req.user.id }, { name: text(req.body.name, 'Name'), university: text(req.body.university, 'University') }); res.json({}); });
r.get('/dashboard', async (req: any, res) => {
  const owner = req.user.id; const [songs, mats, courses, tries] = await Promise.all([Song, Material, Course, Attempt].map((M: any) => M.find({ owner }).sort('-createdAt').limit(5)));
  const recent = await Play.find({ owner }).sort('-updatedAt').limit(5);
  res.json({ hidePlans: !!req.user.freeRetry && !req.user.freeUsed, maxMinutes: req.user.planExpires > new Date() && req.user.maxSeconds ? req.user.maxSeconds / 60 : 0, name: req.user.name, freeAvailable: !req.user.freeUsed, credits: req.user.planExpires > new Date() ? req.user.credits : 0, plan: req.user.planExpires > new Date() ? req.user.plan : 'Free', recentlyPlayed: await inOrder(req, recent.map((p: any) => p.song)), recommended: songs.map(songView), materials: mats.map((m: any) => ({ title: m.title, course: m.course })), courses: courses.map((c: any) => ({ code: c.code, title: c.title })), quizResults: tries.map((a: any) => ({ title: a.title, score: a.score })) });
});
export default r;
