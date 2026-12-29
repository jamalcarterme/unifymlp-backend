import { Schema, model, Types } from 'mongoose';
const make = (name: string, def: object) => model<any>(name, new Schema(def, { timestamps: true }));
const owner = { type: Types.ObjectId, ref: 'User', required: true, index: true };
export const User = make('User', { name: String, email: { type: String, unique: true, required: true, lowercase: true }, password: { type: String, select: false }, university: String, role: { type: String, default: 'student' }, status: { type: String, default: 'active' }, freeUsed: { type: Boolean, default: false }, credits: { type: Number, default: 0, min: 0 }, maxSeconds: Number, freeRetry: Boolean, plan: String, planExpires: Date, lastSeen: Date });
export const Material = make('Material', { owner, title: String, course: String, text: String, maths: Boolean });
export const Course = make('Course', { owner, title: String, code: String });
export const Playlist = make('Playlist', { owner, name: String, songs: [{ type: Types.ObjectId, ref: 'Song' }] });
export const Song = make('Song', { owner, materialId: { type: Types.ObjectId, index: true }, seconds: Number, title: String, course: String, lyrics: String, genre: String, audioUrl: String, status: String, providerJobId: String, charge: String, cost: Number, audioId: Types.ObjectId, shared: { type: Boolean, default: false } });
export const Quiz = make('Quiz', { owner, title: String, difficulty: String, questions: [Schema.Types.Mixed] });
export const Attempt = make('Attempt', { owner, quiz: Types.ObjectId, title: String, score: Number });
export const Txn = make('Txn', { owner, reference: { type: String, unique: true }, amount: Number, credits: Number, maxSeconds: Number, plan: String, status: { type: String, default: 'pending' } });
export const Settings = make('Settings', { key: { type: String, unique: true }, plans: String });
export const Play = make('Play', { owner, song: { type: Types.ObjectId, ref: 'Song', required: true } });
export const Study = make('Study', { owner, title: String, course: String, maths: Boolean, parts: [{ title: String, materialId: Types.ObjectId, plays: { type: Number, default: 0 }, need: { type: Number, default: 3 }, passed: { type: Boolean, default: false }, quizId: Types.ObjectId, heardAt: Date }] });
// Slow AI work, kept for an hour.
export const Job = make('Job', { owner, done: Boolean, result: Schema.Types.Mixed, error: String, code: Number, expires: { type: Date, default: () => new Date(Date.now() + 3600000), expires: 0 } });
