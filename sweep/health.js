import fs from 'node:fs';
import path from 'node:path';

const DAY = 24 * 60 * 60 * 1000;
const PARK_DAYS = { not_found: 7, empty: 3 };

export function loadHealth(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

export function saveHealth(file, health) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(health));
  fs.renameSync(tmp, file);
}

export function isParked(health, key, now) {
  return (health[key] ?? 0) > now;
}

export function recordBoard(health, key, outcome, now) {
  if (outcome === 'ok') delete health[key];
  else if (PARK_DAYS[outcome]) health[key] = now + PARK_DAYS[outcome] * DAY;
}
