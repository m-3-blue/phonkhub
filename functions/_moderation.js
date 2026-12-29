// Shared server-side moderation for user-generated text.
// Runs inside the API functions so web, Android, and desktop are all covered.

export const DISALLOWED_LANGUAGE_ERROR =
  'Please keep PhonkHub respectful. This content contains language that is not allowed.';
export const DISALLOWED_LANGUAGE_CODE = 'DISALLOWED_LANGUAGE';

// Common substitutions and lookalikes. Characters are listed lowercase because
// input is normalized to lowercase before matching.
const LETTER_EQUIVALENTS = {
  a: 'a4@аα',
  b: 'b8вβ',
  c: 'cс',
  d: 'dд',
  e: 'e3еёєε',
  f: 'f',
  g: 'g69',
  h: 'hн',
  i: 'i1!|іι',
  j: 'jј',
  k: 'kкκ',
  l: 'l1|',
  m: 'mмμ',
  n: 'nпη',
  o: 'o0оο',
  p: 'pрρ',
  q: 'q',
  r: 'rгρ',
  s: 's5$с',
  t: 't7+тτ',
  u: 'uυ',
  v: 'vν',
  w: 'wω',
  x: 'xхχ',
  y: 'yуγ',
  z: 'z2',
};

const LETTER_SEPARATOR = '[\\W_]*';

// A trailing * means the term may be followed by more letters.
// That catches inflections/compounds like "raped", "fucking", "niggerfaggot".
// Terms without * must end at a word boundary (protects "class", "grapefruit",
// "drape", "therapist", "cocktail", etc.).
const BLOCKED_TERMS = [
  // --- Sexual violence & euphemisms (highest priority) ---
  'rape*', // rape, raped, rapes, raper, rapey, rapeseed...
  'raping',
  'rapist*',
  'rpe*', // r*pe / r*ped
  'grape', // the "grape" euphemism; fruit compounds like grapefruit stay allowed
  'grapes',
  'graped',
  'graping',
  'grapeing',
  'graper',
  'grapey',
  'grpe*', // gr*pe / gr*ped
  'molest*',
  'sexualassault',
  'sexualabuse',
  'childporn*',
  'csam',
  'pedo',
  'pedos',
  'pedophile*',
  'pedophilia',
  'pedophilic',
  'loli',
  'lolicon',
  'shota',
  'shotacon',
  'kys',
  'killyourself',

  // --- Slurs ---
  'nigger*',
  'nigga*',
  'niggah*',
  'niggaz',
  'ngger*', // n*gger
  'nger*', // n**ger
  'ngga*', // n*gga / n*ggaz
  'niglet*',
  'nignog*',
  'sandnigger*',
  'wigger*',
  'fag',
  'fags',
  'faggot*', // faggot, faggots, faggotry...
  'fggot*', // f*ggot
  'fgga*', // f*gga
  'dyke*',
  'tranny',
  'trannies',
  'shemale*',
  'chink',
  'chinks',
  'gook',
  'gooks',
  'spic',
  'spics',
  'spick',
  'spicks',
  'wetback*',
  'beaner',
  'beaners',
  'kike*',
  'wop',
  'wops',
  'dago',
  'dagos',
  'paki',
  'pakis',
  'raghead*',
  'towelhead*',
  'zipperhead*',
  'coon',
  'coons',
  'coonass*',
  'jap',
  'japs',
  'kraut*',
  'honky',
  'honkies',
  'cracker',
  'crackers',
  'redskin*',
  'injun*',
  'squaw',
  'squaws',
  'gringo*',
  'yid',
  'yids',
  'pikey*',
  'gyppo',
  'gyppos',
  'whitetrash',
  'cameljockey',
  'currymuncher',
  'retard',
  'retards',
  'retarded',
  'retardation',
  'tard',
  'tards',
  'spaz*',
  'spastic',
  'spastics',
  'cripple*',
  'midget*',
  'mongoloid*',
  'homo',
  'homos',
  'poof',
  'poofs',
  'poofter*',

  // --- Profanity / swears ---
  'fuck*',
  'fck*', // f*ck
  'phuck*',
  'motherfuck*',
  'clusterfuck*',
  'shit*',
  'sht', // sh*t
  'shtty*', // sh*tty
  'bullshit*',
  'horseshit*',
  'dogshit*',
  'dipshit*',
  'batshit*',
  'apeshit*',
  'chickenshit*',
  'piss*',
  'bitch*',
  'btch*', // b*tch
  'sonofabitch*',
  'cunt*',
  'asshole*',
  'asshat*',
  'asswipe*',
  'assclown*',
  'assface*',
  'assbag*',
  'dumbass*',
  'jackass*',
  'smartass*',
  'badass*',
  'kickass*',
  'kissass*',
  'hardass*',
  'fatass*',
  'lardass*',
  'arsehole*',
  'arsehat*',
  'prick',
  'pricks',
  'cock',
  'cocks',
  'cockhead*',
  'cocksucker*',
  'cockface*',
  'cocktease*',
  'cockwad*',
  'dick*',
  'dck*', // d*ck
  'pussy',
  'pussies',
  'pssy*', // p*ssy
  'pussyhole*',
  'whore*',
  'whoring',
  'whre*', // wh*re
  'slut*',
  'twat*',
  'wank*',
  'douche*',
  'bastard*',
  'bollocks*',
  'bugger*',
  'tosser*',
  'bellend*',
  'shag',
  'shags',
  'shagged',
  'shagging',
  'shagger*',
  'thot',
  'thots',
  'skank*',
  'porn*',
  'cum',
  'cums',
  'cumming',
  'cumshot*',
  'cumdump*',
  'jizz*',
  'tits',
  'titties',
  'titfuck*',
  'boob',
  'boobs',
  'jerkoff*',
  'jackoff*',
  'blowjob*',
  'handjob*',
  'rimjob*',
];

// Terms that are severe/unambiguous enough to also catch when embedded inside
// a single token (e.g. username "xniggerx"). They are matched without word
// boundaries, but still with leetspeak and repeated-letter handling.
const EMBEDDED_TERMS = [
  'nigger',
  'nigga',
  'niggah',
  'niggaz',
  'niglet',
  'nignog',
  'sandnigger',
  'wigger',
  'fag',
  'tranny',
  'trannies',
  'shemale',
  'kike',
];

// Evasions that need a visible separator so they do not collide with ordinary
// shorthand (for example, "cnt" for "can't").
const MASKED_ONLY_PATTERNS = [
  { raw: 'c*nt', pattern: /(?<!\p{L})c[^\p{L}]+n[^\p{L}]*t/u },
];

// innocent words that happen to contain an embedded term
const ALLOWED_EMBEDDED_TOKENS = new Set([
  'snigger',
  'sniggers',
  'sniggered',
  'sniggering',
  'sniggerer',
  'sniggerers',
  'fagin',
  'fagaceae',
]);

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

function buildBody(term, includeSeparators) {
  const clean = term.replace(/[^a-z]/g, '');
  const joiner = includeSeparators ? LETTER_SEPARATOR : '';
  const atoms = [];

  // Emit one atom per letter occurrence so spaced-out spelling still matches.
  // Single vowels may repeat ("raaape", "fuuuck"), and repeated consonants in
  // the real spelling may repeat more ("nigg ger", "assss"). Single consonants
  // must stay single, which keeps "rapper", "rapped", "rappel", and "ship"
  // safe from "rape"/"shit" matches.
  let i = 0;
  while (i < clean.length) {
    const ch = clean[i];
    let runEnd = i + 1;
    while (runEnd < clean.length && clean[runEnd] === ch) runEnd++;
    const runLength = runEnd - i;

    for (let k = 0; k < runLength; k++) {
      const klass = LETTER_EQUIVALENTS[ch] || ch;
      const isLastInRun = k === runLength - 1;
      const mayRepeat = runLength > 1 ? isLastInRun : VOWELS.has(ch);
      atoms.push(`[${klass}]${mayRepeat ? '+' : ''}`);
    }
    i = runEnd;
  }

  return atoms.join(joiner);
}

function buildPattern(rawTerm, options) {
  const { boundaries, separators, suffixOpen } = options;
  const body = buildBody(rawTerm.replace(/\*$/, ''), separators);
  if (!boundaries) return new RegExp(body, 'u');
  return new RegExp(`(?<!\\p{L})${body}${suffixOpen ? '' : '(?!\\p{L})'}`, 'u');
}

const TERM_PATTERNS = BLOCKED_TERMS.map((raw) => ({
  raw,
  pattern: buildPattern(raw, {
    boundaries: true,
    separators: true,
    suffixOpen: raw.endsWith('*'),
  }),
}));

const EMBEDDED_PATTERNS = EMBEDDED_TERMS.map((raw) => ({
  raw,
  pattern: buildPattern(raw, {
    boundaries: false,
    separators: false,
    suffixOpen: true,
  }),
}));

function normalizeText(value) {
  if (typeof value !== 'string' || value.length === 0) return '';
  return value
    .slice(0, 2000)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\p{Cf}/gu, '')
    .toLowerCase();
}

// Innocent words that can collide with a blocked term when extra repeated
// letters are allowed. They are removed only when they appear as whole words.
const ALLOWED_BOUNDARY_WORDS = new Set([
  'assess', // "asses" + extra s
  'assessing',
  'assessed',
  'assesses',
  'assessment',
  'assessments',
  'dickens',
  'dickensian',
  'shiitake',
  'shiitakes',
  'shittake',
  'shittakes',
  'rapeseed',
  'rapeseeds',
]);

function stripAllowedBoundaryWords(text) {
  return text.replace(/(?<!\p{L})[a-z]+(?!\p{L})/gu, (word) =>
    ALLOWED_BOUNDARY_WORDS.has(word) ? ' ' : word
  );
}

function findTermMatch(text) {
  const sanitized = stripAllowedBoundaryWords(text);
  for (const { raw, pattern } of MASKED_ONLY_PATTERNS) {
    if (pattern.test(sanitized)) return raw;
  }
  for (const { raw, pattern } of TERM_PATTERNS) {
    if (pattern.test(sanitized)) return raw;
  }
  return null;
}

function findEmbeddedMatch(text) {
  const tokens = text.split(/\s+/);
  for (const token of tokens) {
    if (!token) continue;
    const lettersOnly = token.replace(/[^a-z]/g, '');
    if (lettersOnly && ALLOWED_EMBEDDED_TOKENS.has(lettersOnly)) continue;

    for (const { raw, pattern } of EMBEDDED_PATTERNS) {
      if (pattern.test(token)) return raw;
    }
  }
  return null;
}

export function findDisallowedTerm(...values) {
  for (const value of values) {
    if (Array.isArray(value)) {
      const found = findDisallowedTerm(...value);
      if (found) return found;
      continue;
    }
    if (value && typeof value === 'object') {
      const found = findDisallowedTerm(...Object.values(value));
      if (found) return found;
      continue;
    }

    const text = normalizeText(value);
    if (!text) continue;
    const termMatch = findTermMatch(text);
    if (termMatch) return termMatch;
    const embeddedMatch = findEmbeddedMatch(text);
    if (embeddedMatch) return embeddedMatch;
  }
  return null;
}

export function containsDisallowedLanguage(...values) {
  return findDisallowedTerm(...values) !== null;
}
