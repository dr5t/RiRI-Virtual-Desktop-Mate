const fs = require('node:fs');

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function numberToWords(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0 || num > 9999) return String(n);
  if (num < 20) return ONES[num];
  if (num < 100) return TENS[Math.floor(num / 10)] + (num % 10 ? ` ${ONES[num % 10]}` : '');
  if (num < 1000) {
    const rest = num % 100;
    return `${ONES[Math.floor(num / 100)]} hundred${rest ? ` ${numberToWords(rest)}` : ''}`;
  }
  const thou = Math.floor(num / 1000);
  const rest = num % 1000;
  return `${ONES[thou]} thousand${rest ? ` ${numberToWords(rest)}` : ''}`;
}

const EN_LEX = {
  a: 'ə', about: 'əbˈaʊt', action: 'ˈækʃən', activate: 'ˈæktɪveɪt', active: 'ˈæktɪv',
  add: 'æd', added: 'ˈædɪd', after: 'ˈæftɚ', afternoon: 'ˌæftɚnˈuːn', again: 'əɡˈɛn',
  alarm: 'əlˈɑːɹm', algorithm: 'ˈælɡɚˌɪðəm', all: 'ˈɔːl', already: 'ɔːlɹˈɛdi', also: 'ˈɔːlsoʊ', always: 'ˈɔːlweɪz',
  database: 'dˈeɪtəbeɪs', improvise: 'ˈɪmpɹəvaɪz', improve: 'ɪmpɹˈuːv', improves: 'ɪmpɹˈuːvz',
  integrity: 'ɪntˈɛɡɹəti', memory: 'mˈɛmɚi', normalization: 'nˌɔːɹməlʌɪzˈeɪʃən', operating: 'ˈɑːpɚeɪtɪŋ',
  paging: 'pˈeɪdʒɪŋ', process: 'pɹˈɑːsɛs', reduces: 'ɹɪdˈuːsɪz', reduce: 'ɹɪdˈuːs',
  redundancy: 'ɹɪdˈʌndənsi', shaurya: 'ʃˈɔːɹjə', thread: 'θɹˈɛd',
  am: 'ˈeɪ ˈɛm', an: 'æn', and: 'ænd', another: 'ənˈʌðɚ', answer: 'ˈænsɚ', any: 'ˈɛni',
  app: 'ˈæp', apple: 'ˈæpəl', apps: 'ˈæps', are: 'ɑːɹ', around: 'əɹˈaʊnd', as: 'æz',
  ask: 'æsk', assistant: 'əsˈɪstənt', at: 'æt', audio: 'ˈɔːdioʊ', auto: 'ˈɔːtoʊ',
  available: 'əvˈeɪləbəl', away: 'əwˈeɪ',
  back: 'bæk', baje: 'bədʒeɪ', bas: 'bʌs', be: 'biː', because: 'bɪkˈʌz', been: 'bɪn',
  before: 'bɪfˈɔːɹ', best: 'bɛst', better: 'bˈɛtɚ', between: 'bɪtwˈiːn', brave: 'bɹˈeɪv',
  browser: 'bɹˈaʊzɚ', build: 'bɪld', built: 'bɪlt', but: 'bʌt', by: 'baɪ', bye: 'bˈaɪ',
  calculator: 'kˈælkjəleɪtɚ', calendar: 'kˈælɪndɚ', call: 'kɔːl', can: 'kæn', cancel: 'kˈænsəl',
  cannot: 'kænˈɑːt', check: 'tʃˈɛk', checked: 'tʃˈɛkt', chrome: 'kɹˈoʊm', clear: 'klˈɪɹ',
  cleared: 'klˈɪɹd', close: 'klˈoʊs', cloud: 'klˈaʊd', code: 'kˈoʊd', command: 'kəmˈænd',
  complete: 'kəmplˈiːt', completed: 'kəmplˈiːtɪd', computer: 'kəmpjˈuːtɚ', configured: 'kənfˈɪɡjɚd',
  control: 'kəntɹˈoʊl', could: 'kʊd', create: 'kɹiˈeɪt', current: 'kˈɜːɹənt',
  daily: 'dˈeɪli', data: 'dˈeɪtə', date: 'dˈeɪt', day: 'dˈeɪ', days: 'dˈeɪz',
  dbms: 'dˌiː bˌiː ˈɛm ˈɛs', default: 'dɪfˈɔːlt', delete: 'dɪlˈiːt', deleted: 'dɪlˈiːtɪd',
  dena: 'dˈeɪnɑː', deskmate: 'dˈɛskmeɪt', desktop: 'dˈɛsktɑːp', did: 'dɪd', do: 'duː',
  does: 'dʌz', done: 'dˈʌn', dont: 'dˈoʊnt', down: 'daʊn', download: 'dˈaʊnloʊd', due: 'dˈuː',
  earth: 'ˈɜːθ', easy: 'ˈiːzi', eight: 'ˈeɪt', email: 'ˈiːmeɪl', empty: 'ˈɛmpti',
  end: 'ɛnd', english: 'ˈɪŋɡlɪʃ', enough: 'ɪnˈʌf', error: 'ˈɛɹɚ', evening: 'ˈiːvnɪŋ',
  every: 'ˈɛvɹi', example: 'ɪɡzˈæmpəl', exit: 'ˈɛɡzɪt', explain: 'ɪksplˈeɪn',
  failed: 'fˈeɪld', fast: 'fˈæst', file: 'fˈaɪl', files: 'fˈaɪlz', find: 'fˈaɪnd',
  finder: 'fˈaɪndɚ', finished: 'fˈɪnɪʃt', first: 'fˈɜːst', five: 'fˈaɪv', focus: 'fˈoʊkəs',
  folder: 'fˈoʊldɚ', followup: 'fˈɑːloʊ ʌp', for: 'fɔːɹ', found: 'faʊnd', four: 'fˈɔːɹ',
  friday: 'fɹˈaɪdeɪ', from: 'fɹʌm', full: 'fʊl',
  get: 'ɡɛt', github: 'ɡˈɪthʌb', give: 'ɡɪv', gmail: 'dʒˈiːmeɪl', go: 'ɡoʊ', good: 'ɡʊd',
  google: 'ɡˈuːɡəl', got: 'ɡɑːt', great: 'ɡɹˈeɪt',
  had: 'hæd', hai: 'hɛː', hands: 'hændz', happens: 'hˈæpənz', has: 'hæz', have: 'hæv',
  he: 'hiː', hear: 'hˈɪɹ', heard: 'hˈɜːd', hello: 'həlˈoʊ', help: 'hɛlp', here: 'hˈɪɹ',
  hey: 'hˈeɪ', hi: 'hˈaɪ', hindi: 'hˈɪndi', hinglish: 'hˈɪŋɡlɪʃ', hmm: 'ˈʌm', hm: 'ˈʌm',
  hold: 'hoʊld', home: 'hoʊm', hour: 'ˈaʊɚ', hours: 'ˈaʊɚz', how: 'haʊ',
  i: 'aɪ', idea: 'aɪdˈiːə', if: 'ɪf', ill: 'ˈaɪl', im: 'ˈaɪm', in: 'ɪn', info: 'ˈɪnfoʊ',
  internet: 'ˈɪntɚnɛt', into: 'ˈɪntuː', is: 'ɪz', it: 'ɪt', its: 'ɪts',
  just: 'dʒʌst',
  kal: 'kˈʌl', karo: 'kəɹˈoʊ', keep: 'kiːp', kholo: 'kˈoʊloʊ', know: 'noʊ',
  language: 'lˈæŋɡwɪdʒ', last: 'læst', later: 'lˈeɪtɚ', launch: 'lɔːntʃ', launched: 'lɔːntʃt',
  left: 'lɛft', less: 'lɛs', let: 'lɛt', lets: 'lɛts', like: 'laɪk', list: 'lɪst',
  listen: 'lˈɪsən', listening: 'lˈɪsənɪŋ', local: 'lˈoʊkəl', lock: 'lɑːk', lofi: 'lˈoʊ fˈaɪ',
  log: 'lɔːɡ', login: 'lˈɔːɡɪn', look: 'lʊk',
  mac: 'mˈæk', macos: 'mˈæk oʊ ˈɛs', made: 'meɪd', mail: 'meɪl', make: 'meɪk', mark: 'mɑːɹk',
  match: 'mætʃ', math: 'mæθ', may: 'meɪ', maybe: 'mˈeɪbi', me: 'miː', meaning: 'mˈiːnɪŋ',
  media: 'mˈiːdiə', meeting: 'mˈiːtɪŋ', message: 'mˈɛsɪdʒ', mic: 'mˈaɪk', microphone: 'mˈaɪkɹəfoʊn',
  min: 'mˈɪnɪt', minute: 'mˈɪnɪt', minutes: 'mˈɪnɪts', missed: 'mɪst', missing: 'mˈɪsɪŋ',
  model: 'mˈɑːdəl', models: 'mˈɑːdəlz', monday: 'mˈʌndeɪ', more: 'mɔːɹ', morning: 'mˈɔːɹnɪŋ',
  music: 'mjˈuːzɪk', mute: 'mjˈuːt', muted: 'mjˈuːtɪd', my: 'maɪ',
  name: 'neɪm', need: 'niːd', network: 'nˈɛtwɜːk', never: 'nˈɛvɚ', new: 'nuː', next: 'nɛkst',
  night: 'naɪt', nine: 'naɪn', no: 'noʊ', none: 'nʌn', not: 'nɑːt', note: 'noʊt',
  noted: 'nˈoʊtɪd', notes: 'noʊts', nothing: 'nˈʌθɪŋ', notify: 'nˈoʊtɪfaɪ', now: 'naʊ',
  number: 'nˈʌmbɚ',
  of: 'ʌv', off: 'ɔːf', offline: 'ˌɔːflˈaɪn', ok: 'ˌoʊ kˈeɪ', okay: 'ˌoʊkˈeɪ', on: 'ɑːn',
  once: 'wʌns', one: 'wʌn', online: 'ˌɑːnlˈaɪn', only: 'ˈoʊnli', open: 'ˈoʊpən',
  opened: 'ˈoʊpənd', opening: 'ˈoʊpənɪŋ', or: 'ɔːɹ', order: 'ˈɔːɹdɚ', other: 'ˈʌðɚ',
  our: 'ˈaʊɚ', out: 'aʊt', over: 'ˈoʊvɚ',
  page: 'peɪdʒ', par: 'pˈɑːɹ', pause: 'pɔːz', paused: 'pɔːzd', pending: 'pˈɛndɪŋ',
  permission: 'pɚmˈɪʃən', phone: 'foʊn', play: 'pleɪ', played: 'pleɪd', playing: 'plˈeɪɪŋ',
  please: 'pliːz', pm: 'pˌiː ˈɛm', power: 'pˈaʊɚ', press: 'pɹɛs', previous: 'pɹˈiːviəs',
  push: 'pʊʃ', put: 'pʊt',
  question: 'kwˈɛstʃən', quick: 'kwɪk', quiet: 'kwˈaɪət', quit: 'kwɪt', qwen: 'kwˈɛn',
  ready: 'ɹˈɛdi', really: 'ɹˈiːəli', recent: 'ɹˈiːsənt', record: 'ɹɪkˈɔːɹd', reddit: 'ɹˈɛdɪt',
  remind: 'ɹɪmˈaɪnd', reminded: 'ɹɪmˈaɪndɪd', reminder: 'ɹɪmˈaɪndɚ', reminders: 'ɹɪmˈaɪndɚz',
  reply: 'ɹɪplˈaɪ', reset: 'ɹiːsˈɛt', resume: 'ɹɪzˈuːm', retry: 'ɹiːtɹˈaɪ', revision: 'ɹɪvˈɪʒən',
  right: 'ɹaɪt', riri: 'ɹˈiːɹi', run: 'ɹʌn', running: 'ɹˈʌnɪŋ',
  safari: 'səfˈɑːɹi', said: 'sɛd', saturday: 'sˈætɚdeɪ', save: 'seɪv', saved: 'seɪvd',
  say: 'seɪ', schedule: 'skˈɛdʒuːl', scheduled: 'skˈɛdʒuːld', school: 'skuːl', search: 'sɜːtʃ',
  searched: 'sɜːtʃt', searching: 'sˈɜːtʃɪŋ', second: 'sˈɛkənd', seconds: 'sˈɛkəndz',
  see: 'siː', send: 'sɛnd', sent: 'sɛnt', session: 'sˈɛʃən', set: 'sɛt', settings: 'sˈɛtɪŋz',
  setup: 'sˈɛt ʌp', seven: 'sˈɛvən', shaam: 'ʃˈɑːm', share: 'ʃɛɹ', she: 'ʃiː',
  should: 'ʃʊd', show: 'ʃoʊ', showing: 'ʃˈoʊɪŋ', shown: 'ʃoʊn', shut: 'ʃʌt', silence: 'sˈaɪləns',
  simple: 'sˈɪmpəl', six: 'sɪks', skip: 'skɪp', sleep: 'sliːp', slow: 'sloʊ', small: 'smɔːl',
  snooze: 'snuːz', snoozed: 'snuːzd', so: 'soʊ', some: 'sʌm', something: 'sˈʌmθɪŋ',
  song: 'sɔːŋ', sorry: 'sˈɑːɹi', sound: 'saʊnd', speak: 'spiːk', speaking: 'spˈiːkɪŋ',
  speech: 'spiːtʃ', speed: 'spiːd', spotify: 'spˈɑːtɪfaɪ', start: 'stɑːɹt', started: 'stˈɑːɹtɪd',
  status: 'stˈeɪtəs', stay: 'steɪ', still: 'stɪl', stop: 'stɑːp', stopped: 'stɑːpt',
  study: 'stˈʌdi', summary: 'sˈʌmɚi', sunday: 'sˈʌndeɪ', sure: 'ʃʊɹ', sync: 'sɪŋk',
  system: 'sˈɪstəm',
  tab: 'tæb', take: 'teɪk', talk: 'tɔːk', task: 'tæsk', tasks: 'tæsks', tell: 'tɛl',
  ten: 'tɛn', terminal: 'tˈɜːmɪnəl', test: 'tɛst', text: 'tɛkst', thank: 'θæŋk', thanks: 'θæŋks',
  that: 'ðæt', thats: 'ðæts', the: 'ðə', their: 'ðɛɹ', them: 'ðɛm', then: 'ðɛn', there: 'ðɛɹ',
  these: 'ðiːz', they: 'ðeɪ', thing: 'θɪŋ', things: 'θɪŋz', think: 'θɪŋk', thinking: 'θˈɪŋkɪŋ',
  this: 'ðɪs', those: 'ðoʊz', three: 'θɹiː', through: 'θɹuː', thursday: 'θˈɜːzdeɪ',
  time: 'taɪm', timer: 'tˈaɪmɚ', title: 'tˈaɪtəl', to: 'tuː', today: 'tədˈeɪ',
  tomorrow: 'təmˈɑːɹoʊ', too: 'tuː', top: 'tɑːp', track: 'tɹæk', transcript: 'tɹˈænskɹɪpt',
  tray: 'tɹeɪ', try: 'tɹaɪ', tuesday: 'tˈuːzdeɪ', turn: 'tɜːn', two: 'tuː', type: 'taɪp',
  ui: 'jˌuː ˈaɪ', under: 'ˈʌndɚ', understand: 'ˌʌndɚstˈænd', until: 'əntˈɪl', up: 'ʌp',
  update: 'ˌʌpdˈeɪt', us: 'ʌs', use: 'juːz', used: 'juːzd', user: 'jˈuːzɚ', using: 'jˈuːzɪŋ',
  verified: 'vˈɛɹɪfaɪd', version: 'vˈɜːʒən', very: 'vˈɛɹi', video: 'vˈɪdioʊ', view: 'vjuː',
  voice: 'vɔːɪs', voices: 'vɔːɪsɪz', volume: 'vˈɑːljuːm', vscode: 'vˌiː ˌɛs kˈoʊd',
  wait: 'weɪt', wake: 'weɪk', want: 'wɑːnt', was: 'wʌz', watch: 'wɑːtʃ', water: 'wˈɔːtɚ',
  way: 'weɪ', we: 'wiː', weather: 'wˈɛðɚ', website: 'wˈɛbsaɪt', wednesday: 'wˈɛnzdeɪ',
  week: 'wiːk', welcome: 'wˈɛlkəm', well: 'wɛl', were: 'wɜː', what: 'wʌt', whats: 'wʌts',
  when: 'wɛn', where: 'wɛɹ', which: 'wɪtʃ', while: 'waɪl', who: 'huː', why: 'waɪ',
  wifi: 'wˈaɪ faɪ', wikipedia: 'ˌwɪkɪpˈiːdiə', will: 'wɪl', window: 'wˈɪndoʊ',
  windows: 'wˈɪndoʊz', with: 'wɪð', without: 'wɪðˈaʊt', word: 'wɜːd', work: 'wɜːk',
  working: 'wˈɜːkɪŋ', world: 'wɜːld', would: 'wʊd', write: 'ɹaɪt',
  yaad: 'jˈɑːd', year: 'jɪɹ', yes: 'jɛs', yesterday: 'jˈɛstɚdeɪ', you: 'juː',
  youre: 'jʊɹ', your: 'jʊɹ', youtube: 'jˈuːtuːb', zero: 'zˈɪɹoʊ',
  'lo-fi': 'lˈoʊ fˈaɪ', 'wi-fi': 'wˈaɪ faɪ', "what's": 'wʌts', "that's": 'ðæts',
  "i'm": 'aɪm', "don't": 'doʊnt', "can't": 'kænt', "won't": 'woʊnt', "it's": 'ɪts'
};

function englishWordToIpa(rawWord) {
  const lower = rawWord.toLowerCase();
  if (EN_LEX[lower]) return EN_LEX[lower];
  const bare = lower.replace(/[^a-z']/g, '');
  if (EN_LEX[bare]) return EN_LEX[bare];
  const noApos = bare.replace(/'/g, '');
  if (EN_LEX[noApos]) return EN_LEX[noApos];
  if (bare.endsWith('s') && EN_LEX[bare.slice(0, -1)]) {
    const base = EN_LEX[bare.slice(0, -1)];
    return /[szʃʒtʃdʒ]$/.test(base) ? `${base}ɪz` : `${base}z`;
  }
  if (bare.endsWith('ed') && EN_LEX[bare.slice(0, -2)]) {
    return `${EN_LEX[bare.slice(0, -2)]}d`;
  }
  if (bare.endsWith('ing') && EN_LEX[bare.slice(0, -3)]) {
    return `${EN_LEX[bare.slice(0, -3)]}ɪŋ`;
  }
  let w = noApos;
  if (!w) return '';
  if (w.length <= 4 && !/[aeiouy]/.test(w)) {
    const letters = {
      a: 'eɪ', b: 'biː', c: 'siː', d: 'diː', e: 'iː', f: 'ɛf', g: 'dʒiː', h: 'eɪtʃ',
      i: 'aɪ', j: 'dʒeɪ', k: 'keɪ', l: 'ɛl', m: 'ɛm', n: 'ɛn', o: 'oʊ', p: 'piː',
      q: 'kjuː', r: 'ɑːɹ', s: 'ɛs', t: 'tiː', u: 'juː', v: 'viː', w: 'dʌbəljuː',
      x: 'ɛks', y: 'waɪ', z: 'ziː'
    };
    return Array.from(w).map((ch) => letters[ch] || ch).join(' ');
  }
  let out = '';
  let i = 0;
  const silentE = w.length > 3 && w.endsWith('e') && /[aeiouy][^aeiouy]e$/.test(w);
  const limit = silentE ? w.length - 1 : w.length;
  while (i < limit) {
    const rest = w.slice(i, limit);
    if (rest.startsWith('tion')) { out += 'ʃən'; i += 4; continue; }
    if (rest.startsWith('sion')) { out += 'ʒən'; i += 4; continue; }
    if (rest.startsWith('igh')) { out += 'aɪ'; i += 3; continue; }
    if (rest.startsWith('ch')) { out += 'tʃ'; i += 2; continue; }
    if (rest.startsWith('sh')) { out += 'ʃ'; i += 2; continue; }
    if (rest.startsWith('th')) { out += 'θ'; i += 2; continue; }
    if (rest.startsWith('ph')) { out += 'f'; i += 2; continue; }
    if (rest.startsWith('ng')) { out += 'ŋ'; i += 2; continue; }
    if (rest.startsWith('qu')) { out += 'kw'; i += 2; continue; }
    if (rest.startsWith('ee') || rest.startsWith('ea')) { out += 'iː'; i += 2; continue; }
    if (rest.startsWith('oo')) { out += 'uː'; i += 2; continue; }
    if (rest.startsWith('ou') || rest.startsWith('ow')) { out += 'aʊ'; i += 2; continue; }
    if (rest.startsWith('ai') || rest.startsWith('ay')) { out += 'eɪ'; i += 2; continue; }
    if (rest.startsWith('oa')) { out += 'oʊ'; i += 2; continue; }
    if (rest.startsWith('oi') || rest.startsWith('oy')) { out += 'ɔɪ'; i += 2; continue; }
    if (rest.startsWith('ar')) { out += 'ɑːɹ'; i += 2; continue; }
    if (rest.startsWith('er') || rest.startsWith('ir') || rest.startsWith('ur')) { out += 'ɜːɹ'; i += 2; continue; }
    if (rest.startsWith('or')) { out += 'ɔːɹ'; i += 2; continue; }
    if (rest.startsWith('ck')) { out += 'k'; i += 2; continue; }
    const ch = rest[0];
    const nxt = rest[1] || '';
    if (ch === 'c') { out += 'eiy'.includes(nxt) ? 's' : 'k'; i += 1; continue; }
    if (ch === 'g') { out += 'eiy'.includes(nxt) ? 'dʒ' : 'ɡ'; i += 1; continue; }
    if (ch === 'j') { out += 'dʒ'; i += 1; continue; }
    if (ch === 'r') { out += 'ɹ'; i += 1; continue; }
    if (ch === 'x') { out += 'ks'; i += 1; continue; }
    if (ch === 'y') { out += i === 0 ? 'j' : 'i'; i += 1; continue; }
    if (ch === 'a') { out += silentE && i === limit - 2 ? 'eɪ' : 'æ'; i += 1; continue; }
    if (ch === 'e') { out += 'ɛ'; i += 1; continue; }
    if (ch === 'i') { out += silentE && i === limit - 2 ? 'aɪ' : 'ɪ'; i += 1; continue; }
    if (ch === 'o') { out += silentE && i === limit - 2 ? 'oʊ' : 'ɑː'; i += 1; continue; }
    if (ch === 'u') { out += silentE && i === limit - 2 ? 'uː' : 'ʌ'; i += 1; continue; }
    if (nxt === ch) { i += 1; continue; }
    out += ch;
    i += 1;
  }
  return out;
}

const HI_CONSONANTS = {
  क: 'k', ख: 'kʰ', ग: 'ɡ', घ: 'ɡʰ', ङ: 'ŋ',
  च: 'tʃ', छ: 'tʃʰ', ज: 'dʒ', झ: 'dʒʰ', ञ: 'ɲ',
  ट: 'ʈ', ठ: 'ʈʰ', ड: 'ɖ', ढ: 'ɖʰ', ण: 'ɳ',
  त: 't̪', थ: 't̪ʰ', द: 'd̪', ध: 'd̪ʰ', न: 'n',
  प: 'p', फ: 'pʰ', ब: 'b', भ: 'bʰ', म: 'm',
  य: 'j', र: 'ɾ', ल: 'l', व: 'ʋ',
  श: 'ʃ', ष: 'ʂ', स: 's', ह: 'ɦ',
  क़: 'q', ख़: 'x', ग़: 'ɣ', ज़: 'z', झ़: 'ʒ', ड़: 'ɽ', ढ़: 'ɽʰ', फ़: 'f'
};

const HI_VOWELS = {
  अ: 'ə', आ: 'aː', इ: 'ɪ', ई: 'iː', उ: 'ʊ', ऊ: 'uː',
  ऋ: 'ɾɪ', ए: 'eː', ऐ: 'ɛː', ओ: 'oː', औ: 'ɔː', ऑ: 'ɔː'
};

const HI_MATRAS = {
  'ा': 'aː', 'ि': 'ɪ', 'ी': 'iː', 'ु': 'ʊ', 'ू': 'uː',
  'ृ': 'ɾɪ', 'े': 'eː', 'ै': 'ɛː', 'ो': 'oː', 'ौ': 'ɔː', 'ॉ': 'ɔː'
};

const HI_NUMS = {
  0: 'ʃuːnjə', 1: 'eːk', 2: 'd̪oː', 3: 't̪iːn', 4: 'tʃaːɾ',
  5: 'paːntʃ', 6: 'tʃʰeː', 7: 'saːt̪', 8: 'aːʈʰ', 9: 'nɔː',
  10: 'd̪əs', 11: 'ɡjaːɾəɦ', 12: 'baːɾəɦ', 15: 'pənd̪ɾəɦ',
  20: 'biːs', 30: 't̪iːs', 45: 'pɛːnt̪aːliːs', 50: 'pətʃaːs'
};

function devanagariWordToIpa(word) {
  const chars = Array.from(word);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const next = chars[i + 1] || '';
    if (c === '्' || c === '़') continue;
    if (c === 'ं' || c === 'ँ') {
      out += next && (HI_CONSONANTS[next] || '').length ? 'n' : '̃';
      continue;
    }
    if (c === 'ः') { out += 'ɦ'; continue; }
    if (HI_VOWELS[c]) {
      out += HI_VOWELS[c];
      continue;
    }
    const pair = next === '़' ? c + next : c;
    const cons = HI_CONSONANTS[pair] || HI_CONSONANTS[c];
    if (cons) {
      if (next === '़') i += 1;
      const after = chars[i + 1] || '';
      out += cons;
      if (after === '्') {
        i += 1;
      } else if (HI_MATRAS[after]) {
        out += HI_MATRAS[after];
        i += 1;
      } else {
        const atEnd = i === chars.length - 1;
        const followedByCluster = HI_CONSONANTS[after] && chars[i + 2] === '्';
        const followedByMatra = HI_CONSONANTS[after] && HI_MATRAS[chars[i + 2]];
        if (followedByCluster || (!atEnd && !followedByMatra && !'ंँ'.includes(after)) || (i === 0 && chars.length <= 2)) {
          out += 'ə';
        }
      }
      continue;
    }
  }
  return out;
}

const HI_ROMA_MAP = {
  abhi: 'अभी', aaj: 'आज', aapka: 'आपका', aapke: 'आपके', aur: 'और',
  baad: 'बाद', baaki: 'बाकी', baje: 'बजे', bas: 'बस', batao: 'बताओ', bhi: 'भी',
  dena: 'देना', dila: 'दिला', diya: 'दिया', diye: 'दिए',
  gaya: 'गया', gaye: 'गए',
  hai: 'है', hain: 'हैं', ho: 'हो', hota: 'होता', hoti: 'होती',
  kaam: 'काम', kal: 'कल', kar: 'कर', karo: 'करो', ke: 'के', khol: 'खोल', kholo: 'खोलो', koi: 'कोई', kya: 'क्या',
  mein: 'में', mera: 'मेरा', mere: 'मेरे', meri: 'मेरी',
  naam: 'नाम', nahi: 'नहीं',
  par: 'पर', pending: 'पेंडिंग',
  raha: 'रहा', rahe: 'रहे', rahi: 'रही',
  sakta: 'सकता', sakti: 'सकती', samay: 'समय', se: 'से', set: 'सेट', shaam: 'शाम', subah: 'सुबह',
  theek: 'ठीक',
  yaad: 'याद', yeh: 'यह'
};

function prepareMixedHinglishForSpeech(text, lang = 'hi') {
  const input = String(text || '').trim();
  if (lang !== 'hi' || !input) return input;
  return input
    .replace(/\b([A-Za-z]+)\b/g, (word) => HI_ROMA_MAP[word.toLowerCase()] || word)
    .replace(/(\d{1,2}):00\s*(am|pm)\b/gi, (_, h, ap) => `${h} ${ap.toUpperCase()}`)
    .replace(/(\d{1,2}:\d{2})\s*(am|pm)\b/gi, (_, t, ap) => `${t} ${ap.toUpperCase()}`);
}

function normalizeTextForSpeech(text, lang = 'en') {
  let out = prepareMixedHinglishForSpeech(text, lang)
    .replace(/[\r\n]+/g, '. ')
    .replace(/।/g, '. ')
    .replace(/[“”"()\[\]{}]/g, ' ');
  if (lang !== 'hi') {
    out = out
      .replace(/(\d{1,2}):00\b/g, (_, h) => numberToWords(h))
      .replace(/(\d{1,2}):(\d{2})\b/g, (_, h, m) => `${numberToWords(h)} ${Number(m) < 10 ? `oh ${numberToWords(m)}` : numberToWords(m)}`)
      .replace(/\b(\d{1,4})\b/g, (m) => numberToWords(m));
  }
  return out.replace(/\s+/g, ' ').trim();
}

function splitSentences(text, lang = 'en') {
  return normalizeTextForSpeech(text, lang)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadAllowedTokens(tokensPath) {
  const allowed = new Set([' ']);
  const lines = fs.readFileSync(tokensPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line) continue;
    const sp = line.lastIndexOf(' ');
    if (sp <= 0) continue;
    const sym = line.slice(0, sp);
    if (sym && !['_', '^', '$'].includes(sym)) allowed.add(sym);
  }
  return allowed;
}

function textToPhonemeCodepoints(text, { lang = 'en', tokensPath } = {}) {
  const allowed = tokensPath ? loadAllowedTokens(tokensPath) : null;
  const sentences = splitSentences(text, lang);
  const out = [];

  for (const sentence of sentences) {
    const tokens = sentence.match(/[\u0900-\u097F]+|[A-Za-z0-9'-]+|[.,!?;:]/g) || [];
    const ipaParts = [];
    for (const tok of tokens) {
      if (/^[.,!?;:]$/.test(tok)) {
        if (ipaParts.length > 0) ipaParts[ipaParts.length - 1] += tok;
        continue;
      }
      if (/^[\u0900-\u097F]+$/.test(tok)) {
        ipaParts.push(devanagariWordToIpa(tok));
        continue;
      }
      if (/^\d+$/.test(tok)) {
        const mapped = lang === 'hi' && HI_NUMS[Number(tok)] ? HI_NUMS[Number(tok)] : englishWordToIpa(numberToWords(tok));
        ipaParts.push(mapped);
        continue;
      }
      ipaParts.push(englishWordToIpa(tok));
    }
    const ipaString = ipaParts.filter(Boolean).join(' ').trim();
    if (!ipaString) continue;
    const cps = [];
    for (const ch of ipaString) {
      if (!allowed || allowed.has(ch)) {
        cps.push(ch.codePointAt(0));
      }
    }
    if (cps.length > 0) out.push(cps);
  }

  return out;
}

module.exports = {
  textToPhonemeCodepoints,
  englishWordToIpa,
  devanagariWordToIpa,
  normalizeTextForSpeech,
  prepareMixedHinglishForSpeech
};
