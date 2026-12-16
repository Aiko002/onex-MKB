/**
 * POST /api/job-match/explain and /tailor. Groq first, Gemini if Groq errors or
 * its answer is unusable. Resume and job text are never logged or stored.
 */
import { log } from './logger.js';
import { parseJsonLenient } from './llmJson.js';
import { callGemini } from './lib/gemini.js';
import { getGroq, GROQ_ANSWER_MODEL, groqAssistantMessageText } from './groqClient.js';
import { candidateText, explainRequirementsPrompt, explainEvidencePrompt } from './prompts/explainFit.js';
import { tailorPrompt } from './prompts/tailorCv.js';
import { factGate } from './factGate.js';

async function groq({ system, user, maxTokens }) {
  const completion = await getGroq().chat.completions.create({
    model: GROQ_ANSWER_MODEL,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature: 0.1,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
  });
  const choice = completion?.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('truncated');
  return groqAssistantMessageText(choice?.message);
}

async function gemini({ system, user, maxTokens }) {
  const { text } = await callGemini({ prompt: user, systemInstruction: system, maxTokens, temperature: 0.1, json: true, timeoutMs: 30000 });
  return text;
}

const MODELS = [groq, gemini];

// An unusable answer falls back to the next model just like a provider error.
async function ask(prompt, read, models) {
  let last;
  for (const model of models) {
    try {
      return read(parseJsonLenient(await model(prompt)));
    } catch (error) {
      last = error;
      log.warn('job action model failed', { model: model.name, errName: error?.name, status: error?.status ?? error?.statusCode });
    }
  }
  throw last;
}

const norm = (s) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()} `;
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const fail = (res, error) => {
  const status = error?.status ?? error?.statusCode;
  log.error('job action failed', { errName: error?.name, status });
  return status === 429
    ? res.status(429).json({ error: 'The AI has hit its free limit. Try again in a minute.' })
    : res.status(502).json({ error: 'The AI could not answer. Try again in a moment.' });
};

function readRequirements(data) {
  if (!Array.isArray(data?.requirements)) throw new Error('no requirements');
  return data.requirements
    .filter((r) => isText(r?.text))
    .map((r) => ({ text: r.text.replace(/\s+/g, ' ').trim().slice(0, 200), importance: r.importance === 'must' ? 'must' : 'nice' }))
    .slice(0, 12);
}

export async function explainRoute(req, res, models = MODELS) {
  const { job, candidate } = req.body || {};
  if (!isText(job?.text)) return res.status(400).json({ error: 'No job description provided' });
  const cv = candidateText(candidate);
  if (!cv) return res.status(400).json({ error: 'No CV provided' });
  try {
    const requirements = await ask(explainRequirementsPrompt(job), readRequirements, models);
    if (!requirements.length) return res.json({ requirements: [], verdict: '' });
    const cvNorm = norm(cv);
    const readMatches = (data) => {
      const byN = new Map((Array.isArray(data?.matches) ? data.matches : []).map((m) => [Number(m?.n), m]));
      const merged = requirements.map((r, i) => {
        const m = byN.get(i + 1);
        if (!['met', 'partial', 'gap'].includes(m?.status)) throw new Error('missing match');
        const evidence = isText(m.evidence) && m.status !== 'gap' && cvNorm.includes(norm(m.evidence)) ? m.evidence.trim() : null;
        return { ...r, status: m.status, evidence };
      });
      return { requirements: merged, verdict: isText(data.verdict) ? data.verdict.trim() : '' };
    };
    return res.json(await ask(explainEvidencePrompt(requirements, candidate), readMatches, models));
  } catch (error) {
    return fail(res, error);
  }
}

export async function tailorRoute(req, res, models = MODELS) {
  const { job, resume } = req.body || {};
  if (!isText(job?.text)) return res.status(400).json({ error: 'No job description provided' });
  const cvText = typeof resume?.cvText === 'string' ? resume.cvText : '';
  if (!cvText.trim() && !candidateText(resume?.parsed)) return res.status(400).json({ error: 'No CV provided' });
  try {
    const read = (data) => {
      const ok = data && typeof data === 'object' && (isText(data.summary) || data.experience?.length || data.skills?.length);
      if (!ok) throw new Error('empty answer');
      return data;
    };
    const tailored = await ask(tailorPrompt(job, resume), read, models);
    return res.json(factGate(tailored, { cvText, parsed: resume.parsed }));
  } catch (error) {
    return fail(res, error);
  }
}
