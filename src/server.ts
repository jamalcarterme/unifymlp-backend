import express, { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { env } from './config';
import { User } from './models';
import authRoutes from './routes/auth';
import student from './routes/student';
import billing, { webhook } from './routes/billing';
import adminRoutes from './routes/admin';

const app = express();
app.set('trust proxy', 1);
app.use(helmet(), cors({ origin: env.origins, credentials: true }));
app.post('/api/webhooks/paystack', express.raw({ type: '*/*' }), webhook);
app.use(express.json({ limit: '100kb' }), cookieParser());
// Block cross-site writes made with the session cookie.
app.use((req, res, next) => { const o = req.headers.origin; if (req.method !== 'GET' && o && !env.origins.includes(o)) { res.status(403).json({ message: 'Origin not allowed' }); return; } next(); });
app.use('/api/auth', rateLimit({ windowMs: 15 * 60000, limit: 100 }), authRoutes);
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.get('/api/public/stats', async (_req, res) => { const students = await User.countDocuments({ role: 'student' }); res.json(students >= 50 ? { students } : {}); });
app.use('/api/billing', billing);
app.use('/api/admin', adminRoutes);
app.use('/api', rateLimit({ windowMs: 60000, limit: 120 }), student);
const errors: ErrorRequestHandler = (e, _req, res, _next) => { const status = e.status || (e.name === 'MulterError' ? 400 : 500); if (status === 500) console.error(e.message); res.status(status).json({ message: status === 500 ? 'Something went wrong' : e.message }); };
app.use(errors);

(async () => {
  await mongoose.connect(env.mongo, { dbName: env.db });
  console.log(`Database: ${env.db}`);
  if (env.adminEmail && env.adminPassword && env.adminPassword.length >= 8 && !(await User.exists({ email: env.adminEmail })))
    await User.create({ name: 'Admin', email: env.adminEmail, password: await bcrypt.hash(env.adminPassword, 12), role: 'admin' });
  else if (!env.adminEmail || !env.adminPassword || env.adminPassword.length < 8) console.warn('Admin not created: set ADMIN_EMAIL and an ADMIN_PASSWORD of 8+ characters');
  const server = app.listen(env.port, () => console.log(`API on ${env.port}`));
  process.on('SIGTERM', () => server.close(() => mongoose.disconnect()));
})().catch(e => { console.error(e.message); process.exit(1); });
