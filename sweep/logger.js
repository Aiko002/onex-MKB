export const log = {
  info(line) { process.stdout.write(`${line}\n`); },
  warn(line) { process.stderr.write(`${line}\n`); },
};
