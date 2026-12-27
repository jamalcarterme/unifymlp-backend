import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config';
import { User } from '../models';
import { Fail, signIn, auth, cookie, text } from '../http';
const r = Router(); const google = new OAuth2Client();
r.post('/register', async (req, res) => {
  const name = text(req.body.name, 'Name'), email = text(req.body.email, 'Email').toLowerCase(), pw = text(req.body.password, 'Password', 72);
  if (pw.length < 8 || !/^\S+@\S+\.\S+$/.test(email)) throw new Fail(400, 'Use a valid email and at least 8 characters');
  if (email === env.adminEmail || (await User.exists({ email }))) throw new Fail(409, 'This email cannot be registered');
  signIn(res, await User.create({ name, email, password: await bcrypt.hash(pw, 12) }));
});
r.post('/login', async (req, res) => {
  const u = await User.findOne({ email: text(req.body.email, 'Email').toLowerCase() }).select('+password');
  if (!u?.password || !(await bcrypt.compare(text(req.body.password, 'Password', 72), u.password)) || u.status !== 'active') throw new Fail(401, 'Wrong email or password');
  signIn(res, u);
});
r.get('/config', (_req, res) => { res.json({ googleClientId: env.google ?? '' }); });
r.post('/google', async (req, res) => {
  if (!env.google) throw new Fail(503, 'Google sign-in is not configured');
  const p = (await google.verifyIdToken({ idToken: text(req.body.credential, 'Credential', 5000), audience: env.google }).catch(() => { throw new Fail(401, 'Google sign-in failed'); })).getPayload();
  if (!p?.email || !p.email_verified) throw new Fail(401, 'Google email is not verified');
  const email = p.email.toLowerCase();
  let u = await User.findOne({ email });
  if (!u) {
    // Only the sign-up button may create an account.
    if (req.body.mode !== 'register') throw new Fail(404, 'No account found. Please sign up first.');
    u = await User.create({ name: p.name, email, role: 'student' });
  }
  if (u.status !== 'active') throw new Fail(401, 'Account unavailable');
  signIn(res, u);
});
r.get('/me', auth, (req: any, res) => { const { name, email, role } = req.user; res.json({ user: { name, email, role } }); });
r.post('/logout', (_req, res) => { res.clearCookie('token', cookie); res.json({}); });
export default r;
