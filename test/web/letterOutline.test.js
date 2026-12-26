/**
 * The outline a cover letter starts from (web/dashboard/js/letter-outline.js):
 * it holds what is known and [brackets] for the rest, and never a claim nobody made.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { firstBracket, letterOutline } from '../../web/dashboard/js/letter-outline.js';

test('says what is known, in order', () => {
  const letter = letterOutline({
    company: ' Marlowe  Freight ', role: 'QA Engineer', name: 'Maya Lindqvist', skills: ['Selenium', 'Java', 'SQL'], points: '- I moved to Leeds in May\n\nI use their app; I can start in June',
  });
  assert.equal(letter, [
    'Dear Marlowe Freight hiring team,',
    'I am applying for the QA Engineer role.',
    '[Why Marlowe Freight, in one or two sentences]',
    '[Where you have used Selenium, Java and SQL, and what came of it]',
    'I moved to Leeds in May',
    'I use their app',
    'I can start in June',
    '[When you can talk, or start]',
    'Kind regards,\nMaya Lindqvist',
  ].join('\n\n'));
});

test('with nothing known, brackets stand where it would go', () => {
  for (const from of [undefined, {}, { company: null, role: 7, name: '  ', skills: [], points: null }]) {
    const letter = letterOutline(from);
    assert.match(letter, /^Dear \[company\] hiring team,\n\nI am applying for the \[role\] role\./);
    assert.match(letter, /\[your name\]$/);
    assert.doesNotMatch(letter, /undefined|null|NaN/);
  }
});

test('an essay is not addressed to a hiring team', () => {
  assert.doesNotMatch(letterOutline({ company: 'Leeds', role: 'BSc Physics', forJobs: false }), /hiring|applying|Dear|regards/);
});

test('firstBracket finds what to replace first, on one line', () => {
  const letter = letterOutline({ company: 'Marlowe', role: 'QA' });
  assert.equal(letter.slice(...firstBracket(letter)), '[Why Marlowe, in one or two sentences]');
  assert.equal(firstBracket('Done.'), null);
  assert.equal(firstBracket('a [ b\n c ]'), null);
  assert.equal(firstBracket(undefined), null);
});
