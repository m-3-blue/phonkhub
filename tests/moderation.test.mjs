import test from 'node:test';
import assert from 'node:assert/strict';
import { containsDisallowedLanguage } from '../functions/_moderation.js';

test('blocks sexual violence terms and the "grape" euphemism', () => {
  const blocked = [
    'rape',
    'RAPE',
    'raped',
    'raping',
    'rapist',
    'rapists',
    'r4pe',
    'r@pe',
    'r*pe',
    'r*ped',
    'r a p e',
    'r.a.p.e',
    'r\u200bape',
    'rаpe', // Cyrillic а
    'raaape',
    'grape',
    'grapes',
    'graped',
    'graping',
    'grapeing',
    'gr4pe',
    'gr*pe',
    'gr*ped',
    'g r a p e',
    'GraPe',
    'grape soda',
    'molest',
    'molested',
    'molester',
    'sexual assault',
    'sexualassault',
    'child porn',
    'csam',
    'pedo',
    'pedophile',
    'lolicon',
  ];
  for (const text of blocked) {
    assert.equal(containsDisallowedLanguage(text), true, `expected blocked: ${JSON.stringify(text)}`);
  }
});

test('blocks slurs, including evasions and embedded usernames', () => {
  const blocked = [
    'nigger',
    'NIGGER',
    'n1gger',
    'n!gger',
    'n*gger',
    'n**ger',
    'n*gga',
    'n i g g e r',
    'n.i.g.g.e.r',
    'n\u200b i g g e r',
    'niiigger',
    'nigger123',
    'niggerfaggot',
    'xniggerx',
    'nigger_king',
    'nigga',
    'niggas',
    'fag',
    'faggot',
    'f4ggot',
    'f*ggot',
    'dyke',
    'tranny',
    'trannies',
    'shemale',
    'chink',
    'spic',
    'kike',
    'wetback',
    'retarded',
    'midget',
    'xfaggotx',
  ];
  for (const text of blocked) {
    assert.equal(containsDisallowedLanguage(text), true, `expected blocked: ${JSON.stringify(text)}`);
  }
});

test('blocks swears and abusive phrases', () => {
  const blocked = [
    'fuck',
    'f*ck',
    'f*cking',
    'fucking',
    'motherfucker',
    'fuck you',
    'shit',
    'sh*t',
    'sh*tty',
    'bullshit',
    'bitch',
    'b*tch',
    'bitches',
    'cunt',
    'c*nt',
    'asshole',
    'dumbass',
    'bastard',
    'piss',
    'pissed',
    'pissing',
    'kill yourself',
    'kys',
    'white trash',
    'sonofabitch',
  ];
  for (const text of blocked) {
    assert.equal(containsDisallowedLanguage(text), true, `expected blocked: ${JSON.stringify(text)}`);
  }
});

test('does not block innocent words that contain blocked substrings', () => {
  const allowed = [
    '',
    'hello world',
    'class',
    'classes',
    'classic',
    'assassin',
    'assess',
    'asset',
    'assume',
    'assist',
    'pass',
    'mass',
    'grass',
    'bass',
    'Scunthorpe',
    'drape',
    'scrape',
    'rapid',
    'therapist',
    'therapy',
    'shell',
    'cocktail',
    'cockpit',
    'pussycat',
    'Dickens',
    'grapefruit',
    'grapevine',
    'grapefruit soda',
    'snigger',
    'sniggering',
    'niggling',
    'niggle',
    'Pakistani',
    'spice',
    'spicy',
    'peacock',
    'I love rap music and phonk',
    'check out this track',
    'therapist appointment at 4pm',
    'brass instrument',
    'Tardis',
    'tardy',
    'rapper',
    'rappers',
    'rapped',
    'rapping',
    'rappel',
    'rappelling',
    'shiitake',
    'shiitake mushrooms',
    'rapeseed oil',
    'assess',
    'assessed',
    'assesses',
    'assessing',
    'assessment',
    'assessments',
    'sniggers',
    'sniggered',
    'sniggerer',
    'damn',
    'dammit',
    'hell',
    'crap',
    'crappy',
    'ass',
    'asses',
    'arse',
    'what the hell, thats a damn good track',
    'pls',
    'plss',
    'plssss',
    'plz',
    'cnt',
    'man I jus cnt fail this nov.',
  ];
  for (const text of allowed) {
    assert.equal(containsDisallowedLanguage(text), false, `expected allowed: ${JSON.stringify(text)}`);
  }
});

test('checks multiple fields and nested social values', () => {
  assert.equal(
    containsDisallowedLanguage('hello', { youtube: 'https://youtube.com/@grape' }),
    true
  );
  assert.equal(
    containsDisallowedLanguage('normal display name', 'normal bio', {
      youtube: 'https://youtube.com/@phonkhub',
      discord: 'phonkhub',
    }),
    false
  );
});
