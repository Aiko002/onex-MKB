import { parseResumeRoute } from './resume.js';
import { explainRoute, tailorRoute } from './jobActions.js';

// The JSON body limit: a 2 MB file is
// about 2.7 MB as base64 (ONEXTAP-full mounts 3mb on this path).
const MAX_BODY_BYTES = 3 * 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) reject(Object.assign(new Error('Request body too large'), { status: 413 }));
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

const ROUTES = new Map([
  ['/api/parse-resume', parseResumeRoute],
  ['/api/job-match/explain', explainRoute],
  ['/api/job-match/tailor', tailorRoute],
]);

// The POST routes above on `vite` and `vite preview`, run in Node so the
// GROQ/GEMINI keys never reach the browser bundle.
async function middleware(req, res, next) {
  const route = ROUTES.get(req.url);
  if (!route) return next();
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  let body;
  try {
    body = await readJson(req);
  } catch (error) {
    return send(res, error.status || 400, { error: error.message });
  }
  // The Express-style surface the copied route expects.
  const wrapped = {
    status(code) { res.statusCode = code; return wrapped; },
    json(obj) { send(res, res.statusCode || 200, obj); return wrapped; },
  };
  await route({ body }, wrapped);
}

export function resumeParser() {
  return {
    name: 'resume-parser',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
