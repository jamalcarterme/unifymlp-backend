import { env } from '../config';
import { Fail } from '../http';
export async function gemini(parts: object[], json = false): Promise<any> {
  if (!env.gemini) throw new Fail(503, 'AI is not configured');
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', {
    method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.gemini },
    body: JSON.stringify({ contents: [{ parts }], ...(json && { generationConfig: { responseMimeType: 'application/json' } }) }),
  });
  if (!r.ok) throw new Fail(502, 'The AI service could not complete the request');
  const out = ((await r.json()) as any).candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('');
  if (!out) throw new Fail(502, 'The AI service returned nothing');
  try { return json ? JSON.parse(out) : out; } catch { throw new Fail(502, 'The AI response was invalid'); }
}
