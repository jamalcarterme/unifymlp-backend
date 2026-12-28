import mongoose from 'mongoose';
import { Song, User } from '../models';
import { music } from './music';

export const audioBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: 'audio' });
const PENDING = ['generating_music', 'preparing'];

export const refundCharge = (owner: unknown, charge: string, cost = 1) => User.updateOne({ _id: owner }, charge === 'free' ? { freeUsed: false } : { $inc: { credits: cost } });

// Only the request that flips the status gives the refund.
async function failSong(s: any) {
  const prev = await Song.findOneAndUpdate({ _id: s._id, status: { $in: PENDING } }, { status: 'failed' });
  if (prev) await refundCharge(prev.owner, prev.charge, prev.cost ?? 1);
}

async function save(s: any, item: any) {
  // Claim the job so two polls don't both save it. A claim older than 5 minutes is retried.
  const claimed = await Song.findOneAndUpdate({ _id: s._id, $or: [{ status: 'generating_music' }, { status: 'preparing', updatedAt: { $lt: new Date(Date.now() - 5 * 60000) } }] }, { status: 'preparing' });
  if (!claimed) return;
  try {
    let data: Buffer;
    if (item?.url) {
      const r = await fetch(item.url, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`audio download HTTP ${r.status}`);
      data = Buffer.from(await r.arrayBuffer());
    } else if (item?.b64_json) data = Buffer.from(item.b64_json, 'base64');
    else throw new Error('no audio in response');
    const up = audioBucket().openUploadStream(`${s.id}.mp3`);
    await new Promise<void>((ok, no) => { up.on('finish', () => ok()); up.on('error', no); up.end(data); });
    await Song.updateOne({ _id: s._id }, { status: 'completed', audioId: up.id, audioUrl: `/api/songs/${s.id}/audio` });
  } catch (e) {
    await Song.updateOne({ _id: s._id }, { status: 'generating_music' });
    throw e;
  }
}

// Checks Eroq for a pending song and returns its latest state.
export async function refresh(s: any): Promise<any> {
  if (!PENDING.includes(s.status) || !s.providerJobId || !music.ready) return s;
  try {
    const d = await music.status(s.providerJobId);
    if (d.status === 'succeeded') await save(s, d.data?.[0]);
    else if (d.status === 'failed' || Date.now() - s.createdAt.getTime() > 60 * 60000) await failSong(s);
  } catch (e: any) {
    if (e.status === 404) await failSong(s);
    else console.error('Song refresh:', e.message); // temporary: the next poll retries
  }
  return (await Song.findById(s._id)) ?? s;
}
