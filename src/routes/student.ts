import { Router } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { Material, Course, Playlist, Song, Quiz, Attempt, User } from '../models';
import { auth, Fail, text } from '../http';
import { gemini } from '../services/gemini';
import { music } from '../services/music';
const r = Router(); r.use(auth);
const upload = multer({ limits: { fileSize: 8e6, files: 5 } });
const own = async (M: any, req: any, id: unknown) => { const d = /^[a-f\d]{24}$/i.test(String(id)) && (await M.findOne({ _id: id, owner: req.user.id })); if (!d) throw new Fail(404, 'Not found'); return d; };
const songView = (s: any) => ({ id: s.id, title: s.title, course: s.course, genre: s.genre, status: s.status, audioUrl: s.audioUrl, lyrics: s.lyrics });
const list = (M: any, fields: string[]) => async (req: any, res: any) => res.json({ items: (await M.find({ owner: req.user.id }).sort('-createdAt').limit(100)).map((d: any) => Object.fromEntries([['id', d.id], ...fields.map(f => [f, d[f]])])) });
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

r.get('/materials', list(Material, ['title', 'course']));
r.post('/materials', upload.array('files'), async (req: any, res) => {
  const files = (req.files ?? []) as Express.Multer.File[]; if (!files.length) throw new Fail(400, 'Add a file');
  const parts: object[] = [{ text: 'Transcribe the academic content of these files faithfully. Add nothing.' }];
  for (const f of files) {
    if (['application/pdf', 'image/png', 'image/jpeg'].includes(f.mimetype)) parts.push({ inline_data: { mime_type: f.mimetype, data: f.buffer.toString('base64') } });
    else if (f.mimetype === 'text/plain') parts.push({ text: f.buffer.toString('utf8') });
    else if (f.mimetype === DOCX) parts.push({ text: (await mammoth.extractRawText({ buffer: f.buffer })).value });
    else throw new Fail(400, 'Use PDF, DOCX, TXT, JPG or PNG');
  }
  const m = await Material.create({ owner: req.user.id, title: files[0].originalname, course: String(req.body.course ?? '').slice(0, 40), text: await gemini(parts) });
  res.status(201).json({ id: m.id });
});
r.post('/lyrics', async (req, res) => { const m = await own(Material, req, req.body.materialId); res.json({ lyrics: await gemini([{ text: `Write accurate, memorable educational song lyrics (verse, chorus, verse, bridge) using only this material:\n${m.text.slice(0, 60000)}` }]) }); });

r.get('/songs', async (req: any, res) => res.json({ items: (await Song.find({ owner: req.user.id }).sort('-createdAt')).map(songView).filter(s => `${s.title} ${s.course} ${s.genre}`.toLowerCase().includes(String(req.query.q ?? '').toLowerCase())) }));
r.get('/songs/discover', (_req, res) => { res.json({ items: [] }); }); // songs are private until sharing exists
r.get('/songs/jobs/:id', async (req, res) => res.json(songView(await own(Song, req, req.params.id))));
r.post('/songs', async (req: any, res) => {
  const m = await own(Material, req, req.body.materialId); const lyrics = text(req.body.lyrics, 'Lyrics', 6000);
  if (!music.ready) throw new Fail(503, 'Music generation is not connected yet');
  // Atomic charge: free song first, then a credit.
  const free = await User.findOneAndUpdate({ _id: req.user.id, freeUsed: false }, { freeUsed: true });
  if (!free && !(await User.findOneAndUpdate({ _id: req.user.id, credits: { $gt: 0 }, planExpires: { $gt: new Date() } }, { $inc: { credits: -1 } }))) throw new Fail(402, 'Buy credits to make another song');
  try {
    const providerJobId = await music.submit({ lyrics, genre: String(req.body.genre), duration: Number(req.body.duration) });
    const s = await Song.create({ owner: req.user.id, title: m.title, course: m.course, lyrics, genre: req.body.genre, status: 'generating_music', providerJobId });
    res.status(202).json(songView(s));
  } catch (e) { await User.updateOne({ _id: req.user.id }, free ? { freeUsed: false } : { $inc: { credits: 1 } }); throw e; }
});

r.get('/courses', list(Course, ['code', 'title']));
r.post('/courses', async (req: any, res) => { await Course.create({ owner: req.user.id, title: text(req.body.title, 'Title'), code: text(req.body.code, 'Code', 20) }); res.status(201).json({}); });
r.get('/playlists', list(Playlist, ['name']));
r.post('/playlists', async (req: any, res) => { await Playlist.create({ owner: req.user.id, name: text(req.body.name, 'Name') }); res.status(201).json({}); });

r.get('/quizzes', list(Attempt, ['title', 'score']));
r.post('/quizzes', async (req: any, res) => {
  const m = await own(Material, req, req.body.materialId); const difficulty = ['easy', 'medium', 'hard'].includes(req.body.difficulty) ? req.body.difficulty : 'medium';
  const out = await gemini([{ text: `From only this material, write 5 ${difficulty} questions mixing multiple choice, true/false and short answer. Return JSON {"questions":[{"text":"","options":["only for choice or true/false"],"answer":"","explanation":""}]}:\n${m.text.slice(0, 60000)}` }], true);
  const questions = (out.questions ?? []).filter((q: any) => q.text && q.answer).map((q: any, i: number) => ({ ...q, id: `q${i}` }));
  if (!questions.length) throw new Fail(502, 'Could not build a quiz');
  const z = await Quiz.create({ owner: req.user.id, title: m.title, difficulty, questions });
  res.status(201).json({ id: z.id, questions: questions.map(({ id, text, options }: any) => ({ id, text, options: options?.length ? options : undefined })) });
});
r.post('/quizzes/:id/submit', async (req: any, res) => {
  const z = await own(Quiz, req, req.params.id);
  if (await Attempt.exists({ quiz: z.id, owner: req.user.id })) throw new Fail(409, 'Already submitted');
  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
  // Short answers are marked by exact match.
  const results = z.questions.map((q: any) => ({ question: q.text, correct: norm(req.body.answers?.[q.id]) === norm(q.answer) ? 'Yes' : 'No', answer: q.answer, explanation: q.explanation }));
  const score = Math.round((results.filter((x: any) => x.correct === 'Yes').length / results.length) * 100);
  await Attempt.create({ owner: req.user.id, quiz: z.id, title: z.title, score });
  res.json({ score, results });
});
r.get('/progress', list(Attempt, ['title', 'score', 'createdAt']));
r.get('/users/profile', (req: any, res) => { res.json({ items: [{ name: req.user.name, university: req.user.university }] }); });
r.patch('/users/profile', async (req: any, res) => { await User.updateOne({ _id: req.user.id }, { name: text(req.body.name, 'Name'), university: text(req.body.university, 'University') }); res.json({}); });
r.get('/dashboard', async (req: any, res) => {
  const owner = req.user.id; const [songs, mats, courses, tries] = await Promise.all([Song, Material, Course, Attempt].map((M: any) => M.find({ owner }).sort('-createdAt').limit(5)));
  res.json({ name: req.user.name, freeAvailable: !req.user.freeUsed, credits: req.user.planExpires > new Date() ? req.user.credits : 0, plan: req.user.planExpires > new Date() ? req.user.plan : 'Free', recentlyPlayed: [], recommended: songs.map(songView), materials: mats.map((m: any) => ({ title: m.title, course: m.course })), courses: courses.map((c: any) => ({ code: c.code, title: c.title })), quizResults: tries.map((a: any) => ({ title: a.title, score: a.score })) });
});
export default r;
