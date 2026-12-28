import { env } from '../config';
import { Fail } from '../http';
// Eroq music API: POST /v1/music/generations, then GET /v1/music/generations/{id}.
const BASE = 'https://eroq.ai/v1';
async function call(path: string, body?: object): Promise<any> {
  const r = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${env.eroq}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  }).catch(e => { console.error('Eroq unreachable:', e.message); throw new Fail(502, 'The music service could not be reached. Try again.'); });
  const d: any = await r.json().catch(() => null);
  if (!r.ok || !d) {
    console.error(`Eroq ${r.status}: ${d?.error?.code ?? ''} ${d?.error?.message ?? ''}`);
    // Key and balance problems are for the owner (see the server log), not the student.
    throw new Fail(r.status === 404 ? 404 : 502, [401, 402, 403].includes(r.status) ? 'Music generation is temporarily unavailable' : 'The music service could not complete the request');
  }
  return d;
}
export const music = {
  get ready() { return !!env.eroq; },
  async submit(input: { title: string; lyrics: string; genre: string; seconds: number }): Promise<string> {
    const d = await call('/music/generations', { model: 'eroq-music-one', n: 1, title: input.title.slice(0, 80), style: `${input.genre}, clear vocals, educational song`, lyrics: input.lyrics, seconds: input.seconds });
    const id = d.jobs?.[0]?.id;
    if (!id) throw new Fail(502, 'The song could not be started');
    return String(id);
  },
  status: (id: string) => call(`/music/generations/${encodeURIComponent(id)}`),
};
