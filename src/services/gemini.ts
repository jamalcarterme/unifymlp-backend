import { env } from '../config';
import { Fail } from '../http';
export async function gemini(parts: object[], json = false): Promise<any> {
  if (!env.gemini) throw new Fail(503, 'AI is not configured');
  const body = JSON.stringify({ contents: [{ parts }], ...(json && { generationConfig: { responseMimeType: 'application/json' } }) });
  let status = 0, detail = '', slow = false;
  // Busy or rate limited: try again, then fall back to a second model.
  for (const [i, model] of [env.geminiModel, env.geminiModel, env.geminiFallback].entries()) {
    if (i) await new Promise(r => setTimeout(r, i * 2000));
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.gemini }, body,
    }).catch(e => { slow = e.name === 'TimeoutError'; console.error('Gemini unreachable:', e.message); return null; });
    if (!r) { status = 0; continue; }
    if (!r.ok) {
      status = r.status;
      detail = await r.text(); console.error(`Gemini ${model} ${status}: ${detail.slice(0, 500)}`);
      if (status === 404 || status === 429 || status >= 500) continue;
      break;
    }
    const out = ((await r.json()) as any).candidates?.[0]?.content?.parts?.filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
    if (!out) throw new Fail(502, 'The AI service returned nothing');
    try { return json ? JSON.parse(out) : out; } catch { throw new Fail(502, 'The AI response was invalid'); }
  }
  if (status === 429) throw new Fail(429, 'The AI service is at its usage limit. Try again later.');
  // Say what went wrong, so it can be fixed without digging through server logs.
  if (status === 401 || status === 403 || /api.?key/i.test(detail)) throw new Fail(502, `Google rejected the AI key (error ${status}). The site owner must check GEMINI_API_KEY.`);
  if (status === 404) throw new Fail(502, 'The AI model was not found (error 404). The site owner must check GEMINI_MODEL.');
  if (status === 400) throw new Fail(502, 'Google could not process this request (error 400). Try a smaller file or a different format.');
  if (!status) throw new Fail(502, slow ? 'The AI took too long. Try a smaller file.' : 'Could not reach the AI service. Try again.');
  throw new Fail(502, `Google's AI is unavailable right now (error ${status}). Try again in a minute.`);
}
