import { env } from '../config';
import { Fail } from '../http';
export async function gemini(parts: object[], json = false): Promise<any> {
  if (!env.gemini) throw new Fail(503, 'AI is not configured');
  const body = JSON.stringify({ contents: [{ parts }], ...(json && { generationConfig: { responseMimeType: 'application/json' } }) });
  let status = 0;
  // Busy or rate limited: try again, then fall back to a second model.
  for (const [i, model] of [env.geminiModel, env.geminiModel, env.geminiFallback].entries()) {
    if (i) await new Promise(r => setTimeout(r, i * 2000));
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.gemini }, body,
    }).catch(e => { console.error('Gemini unreachable:', e.message); return null; });
    if (!r) { status = 0; continue; }
    if (!r.ok) {
      status = r.status;
      console.error(`Gemini ${model} ${status}: ${(await r.text()).slice(0, 500)}`);
      if (status === 404 || status === 429 || status >= 500) continue;
      break;
    }
    const out = ((await r.json()) as any).candidates?.[0]?.content?.parts?.filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
    if (!out) throw new Fail(502, 'The AI service returned nothing');
    try { return json ? JSON.parse(out) : out; } catch { throw new Fail(502, 'The AI response was invalid'); }
  }
  if (status === 429) throw new Fail(429, 'The AI service is at its usage limit. Try again later.');
  throw new Fail(502, 'The AI service could not complete the request');
}
