import { test, mock, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { detectExperience } from '../../src/jobmatch/experience.js';

before(() => mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-11') }));
after(() => mock.timers.reset());

const row = (start, end, extra = {}) => ({ title: 'Engineer', start, end, ...extra });
const years = (...rows) => detectExperience(rows).years;

test('date formats', () => {
  const table = [
    ['2023-02', '2024-01', 1],
    ['2023-02-15', '2024-01-20', 1],
    ['02/2023', '01/2024', 1],
    ['15/02/2023', '20/01/2024', 1],
    ['Feb 2023', 'Jan 2024', 1],
    ['February 2023', 'January 2024', 1],
    ['Feb. 2023', 'Jan. 2024', 1],
    ['Sept 2021', 'Aug 2022', 1],
    ["Feb '23", "Jan '24", 1],
    ['2023', '2023', 0.1],
    ['Summer 2019', '2019', 0.1],
    ['Expected May 2026', 'Present', 0.7],
    ['Jan 2020', 'Dec 2020', 1],
  ];
  for (const [start, end, want] of table) assert.equal(years(row(start, end)), want, `${start} - ${end}`);
});

test('Present, current and similar end texts mean today', () => {
  for (const end of ['Present', 'Current', 'Now', 'Till date', 'ongoing']) assert.equal(years(row('Dec 2025', end)), 1.1, end);
  assert.equal(years(row('Dec 2025', 'Jan 2026', { current: true })), 1.1);
});

test('overlapping, touching and nested ranges merge; a gap does not count', () => {
  assert.equal(years(row('Jan 2020', 'Dec 2020'), row('Jul 2020', 'Jun 2021')), 1.5);
  assert.equal(years(row('Jan 2020', 'Jun 2020'), row('Jul 2020', 'Dec 2020')), 1);
  assert.equal(years(row('Jan 2018', 'Dec 2022'), row('Jan 2019', 'Dec 2019')), 5);
  assert.equal(years(row('Jan 2020', 'Dec 2020'), row('Jan 2022', 'Dec 2022')), 2);
});

test('internships are left out by type and by title', () => {
  const rows = [row('Jan 2020', 'Dec 2020', { type: 'Internship' }), row('Jan 2021', 'Dec 2021', { title: 'Software Intern' })];
  assert.equal(detectExperience(rows).years, 0);
  assert.deepEqual(detectExperience(rows), { years: 0, level: 'junior', basis: 'none' });
  const mixed = [{ title: 'Senior Engineer', start: 'Jan 2020', end: 'Dec 2020' }, { title: 'Intern', start: 'Jan 2020', end: 'Dec 2025' }];
  assert.deepEqual(detectExperience(mixed), { years: 1, level: 'senior', basis: 'title' });
});

test('rows without start are ignored for years but their title is used', () => {
  assert.deepEqual(detectExperience([{ title: 'Senior Engineer' }]), { years: 0, level: 'senior', basis: 'title' });
  assert.deepEqual(detectExperience([{ title: 'Senior Engineer' }, row('Jan 2020', 'Dec 2020', { title: 'Developer' })]), { years: 1, level: 'junior', basis: 'years' });
  assert.deepEqual(detectExperience([{ title: 'Developer', start: 'soon' }]), { years: 0, level: 'junior', basis: 'none' });
});

test('end before start is ignored; future end is capped at today', () => {
  assert.equal(years(row('Jan 2022', 'Jan 2021')), 0);
  assert.equal(years(row('Dec 2025', 'Dec 2030')), 1.1);
});

test('empty end: today for the latest start, same month for older rows', () => {
  assert.equal(years(row('Dec 2025', ''), row('Jan 2020', '')), 1.2);
  assert.equal(years(row('Dec 2025', 'garbage')), 1.1);
  assert.equal(years(row('Dec 2025', 'Dec 2025'), row('Jan 2020', 'garbage')), 0.2);
  assert.equal(years(row('Dec 2025', undefined)), 1.1);
});

test('level from title', () => {
  assert.deepEqual(detectExperience([row('Jan 2024', 'Dec 2024', { title: 'Senior Developer' })]), { years: 1, level: 'senior', basis: 'title' });
  assert.equal(detectExperience([row('Jan 2024', 'Dec 2024', { title: 'Engineering Manager' })]).level, 'manager');
  const old = row('Jan 2010', 'Dec 2012', { title: 'Principal Engineer' });
  const latest = row('Jan 2020', '', { title: 'Staff Engineer', current: true });
  assert.equal(detectExperience([old, latest]).level, 'staff');
  assert.equal(detectExperience([latest, old]).level, 'staff');
  const ended = row('Jan 2018', 'Dec 2019', { title: 'Junior Developer' });
  assert.equal(detectExperience([ended, row('Jan 2010', 'Dec 2011', { title: 'Principal Engineer' })]).level, 'junior');
});

test('level from years at the boundaries', () => {
  const cases = [
    ['Nov 2024', 'Jan 2023', 1.9, 'junior'],
    ['Dec 2024', 'Jan 2023', 2, 'mid'],
    ['Nov 2024', 'Jan 2020', 4.9, 'mid'],
    ['Dec 2024', 'Jan 2020', 5, 'senior'],
    ['Nov 2018', 'Jan 2010', 8.9, 'senior'],
    ['Dec 2018', 'Jan 2010', 9, 'staff'],
  ];
  for (const [end, start, y, level] of cases) {
    assert.deepEqual(detectExperience([row(start, end)]), { years: y, level, basis: 'years' }, `${start} - ${end}`);
  }
});

test('empty, null and odd input never throw', () => {
  const none = { years: 0, level: 'junior', basis: 'none' };
  for (const bad of [[], null, undefined, 'x', 5, {}, [null, 1, 'a', [], {}, { start: 5, end: {}, title: 7, type: 3 }]]) {
    assert.deepEqual(detectExperience(bad), none);
  }
});
