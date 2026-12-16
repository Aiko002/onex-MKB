import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';
import { resumeParser } from './parser/vitePlugin.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// Serves the dashboard at /dashboard/; the shared modules in src/ load via @app.
export default defineConfig(({ mode }) => {
  // The parser's keys (GROQ_API_KEY, GEMINI_API_KEY) for Node only: not VITE_*, so never bundled.
  Object.assign(process.env, loadEnv(mode, here('.'), ''), process.env);
  return {
    // POST /api/parse-resume on `npm run dev` and `npm run preview` (parser/).
    plugins: [resumeParser()],
    root: here('./web'),
    envDir: here('.'),
    publicDir: here('./web/public'),
    resolve: { alias: { '@app': here('./src') } },
    // 5173: the local origin the extension accepts (externally_connectable).
    server: { port: 5173, strictPort: true, fs: { allow: [here('.')] } },
    preview: { port: 5173, strictPort: true },
    build: {
      outDir: here('./dist'),
      emptyOutDir: true,
      rollupOptions: { input: { dashboard: here('./web/dashboard/index.html') } },
    },
  };
});
