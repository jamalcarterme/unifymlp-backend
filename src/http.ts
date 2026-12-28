import { RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from './config';
import { User } from './models';
export class Fail extends Error { constructor(public status: number, message: string) { super(message); } }
export const cookie = { httpOnly: true, secure: env.prod, sameSite: 'lax' as const, maxAge: 7 * 864e5 };
export const signIn = (res: Response, u: any) => { res.cookie('token', jwt.sign({ id: u.id }, env.jwt, { expiresIn: '7d' }), cookie); res.json({ user: { name: u.name, email: u.email, role: u.role } }); };
export const auth: RequestHandler = async (req: any, _res, next) => {
  let id: string;
  try { id = (jwt.verify(req.cookies.token, env.jwt) as any).id; } catch { throw new Fail(401, 'Please log in'); }
  const u = await User.findById(id);
  if (!u || u.status !== 'active') throw new Fail(401, 'Account unavailable');
  // For the admin online list; written at most once a minute.
  if (!u.lastSeen || Date.now() - u.lastSeen.getTime() > 60000) await User.updateOne({ _id: u._id }, { lastSeen: new Date() });
  req.user = u; next();
};
export const admin: RequestHandler = (req: any, _res, next) => { if (req.user.role !== 'admin') throw new Fail(403, 'Admin access only'); next(); };
export const text = (v: unknown, name: string, max = 200) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Fail(400, `${name} is required`); return v.trim(); };
