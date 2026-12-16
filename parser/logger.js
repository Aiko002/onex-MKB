// The server's logger, reduced to the console: the parser only logs error
// classes and timings, never resume text.
export const log = {
  info: (...a) => console.info('[parse-resume]', ...a),
  warn: (...a) => console.warn('[parse-resume]', ...a),
  error: (...a) => console.error('[parse-resume]', ...a),
};
