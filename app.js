const API_URL = 'https://script.google.com/macros/s/AKfycbwV5-BadjUAKJ7ose-IiOO3yBqCZmlOJDSj2BTuHODTNurw9qznJr4KPXB4xFTvEtk7/exec';

// Real-world match history files, one per sport, committed alongside app.js in
// this same repo. Every game for every team, regardless of whether the
// syndicate ever picked it - this is what lets Worth Watching and Rate Your
// Pick surface a pattern like "Man City have scored 2+ in 15 of their last 15
// home games" even when nobody in the syndicate has ever picked Man City.
const REAL_WORLD_SOURCES = {
  NRL: 'nrl_full_match_history.json',
  NFL: 'nfl_full_match_history.json',
  'Super Rugby': 'super_rugby_full_match_history.json',
  EPL: 'epl_full_match_history.json',
  AFL: 'afl_full_match_history.json',
  NPC: 'npc_full_match_history.json',
  'La Liga': 'laliga_full_match_history.json',
  'Top 14': 'top14_full_match_history.json',
  'Super League': 'super_league_full_match_history.json',
  NHL: 'nhl_full_match_history.json',
  NBA: 'nba_full_match_history.json',
  'Rugby International': 'rugby_international_full_match_history.json',
};

// Finishing-position sports (no home/away score): each event is a field of
// drivers or golfers and a finishing order. Built by the same daily
// TheSportsDB job - see scripts/update-sports-data.js.
const RANKED_SOURCES = {
  'Formula 1': 'f1_results_history.json',
  'PGA Tour': 'pga_results_history.json',
};

// Maps a syndicate Sport tag to the real-world sport group it belongs to, so
// syndicate activity (used to make real-world patterns activity-responsive -
// see computeActivityBySport) can be matched up with the right file above.
// Deliberately mirrors every Sport tag variant actually seen in Raw_History,
// not just the "main" one - the English football tag alone silently missed
// over half its rows early on by only checking one of four tag variants.
const REAL_WORLD_SPORT_GROUPS = {
  'Rugby League (NRL)': 'NRL',
  'Rugby Union (NRL)': 'NRL',
  'American Football (NFL)': 'NFL',
  'Rugby Union (Super Rugby)': 'Super Rugby',
  'Rugby Union (Super Rugby Pacific)': 'Super Rugby',
  'Rugby Union (Super Rugby Aotearoa)': 'Super Rugby',
  'Rugby Union (Super Rugby Transtasman)': 'Super Rugby',
  'Rugby Union (Super Rugby Australia)': 'Super Rugby',
  'Rugby Union (Super Rugby South Africa)': 'Super Rugby',
  'Football (England Domestic)': 'EPL',
  'Football (EPL)': 'EPL',
  'Football (English Domestic)': 'EPL',
  'Football (English Championship)': 'EPL',
  'Football (England Championship)': 'EPL',
  AFL: 'AFL',
  // Checked against the full Raw_History + Raw_Live Sport list on
  // 2026-09-24. The NPC tag is "Rugby Union (NPC)" - the old bare "NPC"
  // key matched nothing, so NPC picks were never counted here. Bunnings
  // Warehouse Cup is the NPC under its sponsor's name.
  'Rugby Union (NPC)': 'NPC',
  'Rugby Union (Bunnings Warehouse Cup)': 'NPC',
  NPC: 'NPC',
  'Football (La Liga)': 'La Liga',
  'Rugby Union (French Top 14)': 'Top 14',
  'Rugby League (Super League)': 'Super League',
  'Ice Hockey (NHL)': 'NHL',
  'Basketball (NBA)': 'NBA',
  'Rugby Union (International)': 'Rugby International',
  'Rugby Union (Rugby Championship)': 'Rugby International',
  'Rugby Union (Tri Nations)': 'Rugby International',
  'Rugby Union (Nations Championship)': 'Rugby International',
  'Rugby Union (Autumn Nations Cup)': 'Rugby International',
  'Rugby Union (Six Nations)': 'Rugby International',
  'Motor Racing (Formula One)': 'Formula 1',
  'Motor Racing (F1)': 'Formula 1',
  Golf: 'PGA Tour',
  'Golf (US Open)': 'PGA Tour',
  'Golf (Open Championship)': 'PGA Tour',
  'Golf (The Masters)': 'PGA Tour',
  'Golf (US Masters)': 'PGA Tour',
  'Gold (Masters)': 'PGA Tour',
  'Gold (The Players Championship)': 'PGA Tour',
  'PGA Golf (Pebble Beach Pro Am)': 'PGA Tour',
};

const state = {
  raw: [],
  apiCount: 0,
  page: 'dashboard',
  sort: {},
  tableExpanded: {}, // { tableId: true } once a folded table's "show more" has been clicked
  sportDrilldown: false,
  statsTab: null, // null (shows ball selector) | 'members' | 'sports' | 'bettypes' | 'odds' | 'trends' | 'reference'
  trends: null, // Trends what-if controls: { scope: 'cur' | 'five', minOdds }
  selectedMember: null, // shared "who am I" selection for Pick Assistant / Stats -> Members / Records
  dropPick: {
    step: 'grid', // 'grid' | 'checking' | 'existing' | 'confirmOverwrite' | 'form' | 'submitting' | 'done' | 'error'
    member: null,
    lists: null, // { options, betTypes, sports } - fetched once per session, cached here
    popularity: null, // { option, betType, sport } - computed once per session from state.raw, cached here
    existingPick: null, // { option, betType, sport, odds } if checkPick found one, else null
    form: { option: '', betType: '', sport: '', odds: '', sportAutoFilled: false },
    error: null,
    roundStatus: null, // { date, members: [{member, hasPicked}] } - who's already dropped a pick this round, shown on the tile grid
    roundStatusLoading: false,
  },
  fineAck: {
    step: 'grid', // 'grid' | 'fines' | 'saving'
    member: null,
    selected: [], // fine dates (as shown in the Sheet) ticked for acknowledgement
    message: null, // { text, tone: 'good' | 'bad' | 'muted' }
  },
  filters: { member: '', group: '', betType: '', year: '', odds: '', result: '', query: '' }, // Search-page-local
  realWorldGames: {}, // sport -> array of {date, home_team, away_team, home_score, away_score, ...}
  upcoming: null, // upcoming_fixtures.json - next ~5 weeks of games per sport (see sportPlaysThisWeek)
  rankedEvents: {}, // sport -> array of {date, dateObj, event, results: [{position, status, name, ...}]}, oldest first
  presidentDialIndex: null, // Records page President/Benson dial - null until first touched, then persists across re-renders
};

const MEMBER_NICKNAMES = { TP: 'Te Pioneer', LS: 'Wayfinder', MA: 'Chief', TF: 'Reformer', MV: 'Ace', SB: 'Maverick' };
// Was a hardcoded { TP: 1, LS: 2, ... } list - meant a new president (like
// AA for 2026/27) silently got zero trophies until someone remembered to
// add them by hand. Computed directly from PRESIDENTS_DIAL_DATA instead,
// counting how many terms each member's full name appears as president -
// this picks up every future presidency automatically, no list to maintain.
function presidentTermCount(code) {
  const name = fullName(code);
  return PRESIDENTS_DIAL_DATA.filter(d => d.president === name).length;
}

// Full names for all 12 member codes, confirmed against the Syndicate
// Records sheet and AGM packs - used to show award-worthy full names on
// the Records page instead of bare 2-letter codes.
const MEMBER_FULL_NAMES = {
  MA: 'Aiono Matthew Aileone',
  AA: "Andrew Amituana'i",
  SB: 'Stanley Bradbrook',
  AF: 'Tuaopepe Abba Fidow',
  LS: "Fa'aolatane Lemi Siitia",
  SF: 'Shane Fenika',
  AT: "Fa'aofonu'u Va'aulu Atapana Togiaso",
  PN: 'Paul Nanai',
  TP: 'Tony Paki',
  MV: 'Mano Mau Vili',
  JF: 'John Fenika',
  TF: 'Misa Malaesilia Tupu Fidow',
};
// Replaces any standalone 2-letter member code in a string with that
// member's full name, leaving everything else untouched - safe against
// unrelated 2-letter uppercase tokens (e.g. "MM", "IM") since those never
// match a key in MEMBER_FULL_NAMES.
function expandMemberCodes(str) {
  return str.replace(/\b([A-Z]{2})\b/g, code => MEMBER_FULL_NAMES[code] || code);
}
// Single-code lookup, for the one-member case.
function fullName(code) {
  return MEMBER_FULL_NAMES[code] || code;
}
// More than two members in a list reads better as initials (LS, MA, TP)
// than a wall of full names - one or two members still get the full-name
// treatment used everywhere else on the Records page.
function namesOrInitials(codes) {
  return codes.length > 2 ? codes.join(', ') : codes.map(fullName).join(', ');
}

// Presidents & Benson (last place) by syndicate term - static syndicate
// history, confirmed against the "Syndicate Records" sheet tab, that
// changes at most once a year. Hardcoded directly here rather than pulled
// through Website_Data since it doesn't need to interact with any other
// data. Honorifics are only bestowed at the end of a term, so a term still
// in progress shows 'TBC'; empty strings (not 'N/A') for venue/activity/
// winner mean no AGM process was held that year, and the Records page
// hides that info entirely rather than showing blank fields.
// Best/worst-ever finish, hardcoded from the syndicate's own "Syndicate
// Finish Order" spreadsheets - same source/maintenance convention as
// PRESIDENTS_DIAL_DATA and AVERAGE_FINISH_DATA (manually updated once a
// season's finish order is finalised, not derived from picks data, since
// the Presidential Race scoring model itself has changed several times
// over the syndicate's history - see PRESIDENTS_DIAL_DATA's own comment).
// Two separate datasets, since the Post Season Finals Series (introduced
// under Model 4.0) can move a member's final placement up or down from
// where they sat in the regular season - a member's best/worst REGULAR
// SEASON finish and best/worst POST SEASON finish are genuinely
// different figures, not the same number relabelled. Manually
// transcribed from the syndicate's two finish-order spreadsheets; ties
// on the same position were broken by taking the more recent season.
// Worth a spot check against the source spreadsheets before relying on
// this - a grid this size, read by eye, is the kind of thing a single
// transcription slip can hide in.
const FINISH_ORDER_REGULAR = {
  AF: { best: { position: 2, season: '2016/17' }, worst: { position: 12, season: '2024/25' } },
  LS: { best: { position: 1, season: '2016/17' }, worst: { position: 11, season: '2022/23' } },
  MA: { best: { position: 1, season: '2017/18' }, worst: { position: 12, season: '2025/26' } },
  SB: { best: { position: 1, season: '2025/26' }, worst: { position: 12, season: '2020/21' } },
  TF: { best: { position: 1, season: '2024/25' }, worst: { position: 9, season: '2017/18' } },
  TP: { best: { position: 1, season: '2017/18' }, worst: { position: 10, season: '2024/25' } },
  MV: { best: { position: 1, season: '2020/21' }, worst: { position: 12, season: '2021/22' } },
  JF: { best: { position: 3, season: '2023/24' }, worst: { position: 10, season: '2018/19' } },
  AT: { best: { position: 1, season: '2021/22' }, worst: { position: 10, season: '2019/20' } },
  PN: { best: { position: 3, season: '2019/20' }, worst: { position: 12, season: '2023/24' } },
  SF: { best: { position: 4, season: '2024/25' }, worst: { position: 11, season: '2019/20' } },
  AA: { best: { position: 2, season: '2025/26' }, worst: { position: 13, season: '2020/21' } },
};
const FINISH_ORDER_POST_SEASON = {
  AF: { best: { position: 2, season: '2016/17' }, worst: { position: 12, season: '2024/25' } },
  LS: { best: { position: 1, season: '2016/17' }, worst: { position: 11, season: '2022/23' } },
  MA: { best: { position: 1, season: '2021/22' }, worst: { position: 12, season: '2025/26' } },
  SB: { best: { position: 1, season: '2024/25' }, worst: { position: 12, season: '2020/21' } },
  TF: { best: { position: 1, season: '2018/19' }, worst: { position: 9, season: '2017/18' } },
  TP: { best: { position: 1, season: '2014/15' }, worst: { position: 10, season: '2024/25' } },
  MV: { best: { position: 1, season: '2020/21' }, worst: { position: 12, season: '2021/22' } },
  JF: { best: { position: 2, season: '2023/24' }, worst: { position: 10, season: '2018/19' } },
  AT: { best: { position: 3, season: '2022/23' }, worst: { position: 10, season: '2019/20' } },
  PN: { best: { position: 3, season: '2023/24' }, worst: { position: 12, season: '2022/23' } },
  SF: { best: { position: 6, season: '2024/25' }, worst: { position: 11, season: '2019/20' } },
  AA: { best: { position: 1, season: '2025/26' }, worst: { position: 13, season: '2020/21' } },
};

// 1 -> "1st", 2 -> "2nd", 11 -> "11th", etc.
function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]}`;
}

const PRESIDENTS_DIAL_DATA = [
  { term: '2011/12', president: 'N/A', honorific: '', benson: 'N/A', venue: '', activity: '', winner: '' },
  { term: '2012/13', president: 'N/A', honorific: '', benson: 'N/A', venue: '', activity: '', winner: '' },
  { term: '2013/14', president: 'N/A', honorific: '', benson: 'N/A', venue: '', activity: '', winner: '' },
  { term: '2014/15', president: 'N/A', honorific: '', benson: 'N/A', venue: '', activity: '', winner: '' },
  { term: '2015/16', president: 'Tony Paki', honorific: 'Te Pioneer', benson: 'Tuaopepe Abba Fidow', venue: 'Queenstown', activity: 'Skyline Luge', winner: 'Stanley Bradbrook' },
  { term: '2016/17', president: "Fa'aolatane Lemi Siitia", honorific: 'Wayfinder', benson: 'John Fenika', venue: 'Queenstown', activity: 'Skyline Luge', winner: 'Tony Paki' },
  { term: '2017/18', president: "Fa'aolatane Lemi Siitia", honorific: 'Wayfinder', benson: 'Misa Malaesilia Tupu Fidow', venue: 'Queenstown', activity: 'Skyline Luge', winner: 'Stanley Bradbrook' },
  { term: '2018/19', president: 'Aiono Matthew Aileone', honorific: 'Chief', benson: 'Paul Nanai', venue: 'Mt Maunganui', activity: 'Tauranga Mini Golf', winner: 'Tony Paki' },
  { term: '2019/20', president: 'Misa Malaesilia Tupu Fidow', honorific: 'Reformer', benson: 'Shane Fenika', venue: 'Nelson', activity: 'Pro Combat Laser Tag', winner: 'Aiono Matthew Aileone' },
  { term: '2020/21', president: 'Mano Mau Vili', honorific: 'Ace', benson: 'Stanley Bradbrook', venue: 'Taupo', activity: 'Hole in One Challenge', winner: 'Tuaopepe Abba Fidow' },
  { term: '2021/22', president: 'Mano Mau Vili', honorific: 'Ace', benson: "Fa'aolatane Lemi Siitia", venue: 'Queenstown (Rebel AGM)', activity: '', winner: '' },
  { term: '2022/23', president: 'Aiono Matthew Aileone', honorific: 'Chief', benson: 'Tuaopepe Abba Fidow', venue: 'Mt Maunganui', activity: 'Spin the Wheel', winner: 'Shane Fenika' },
  { term: '2023/24', president: 'Stanley Bradbrook', honorific: 'Maverick', benson: 'Shane Fenika', venue: 'Rotorua', activity: 'Corporate Casino', winner: 'Tuaopepe Abba Fidow' },
  { term: '2024/25', president: 'Stanley Bradbrook', honorific: 'Maverick', benson: 'Tuaopepe Abba Fidow', venue: 'Christchurch', activity: 'Clay Shooting', winner: 'Stanley Bradbrook' },
  { term: '2025/26', president: 'Stanley Bradbrook', honorific: 'Maverick', benson: 'Aiono Matthew Aileone', venue: 'Wellington', activity: 'Pistol Shooting', winner: "Fa'aolatane Lemi Siitia" },
  { term: '2026/27', president: "Andrew Amituana'i", honorific: 'TBC', benson: 'TBC', venue: 'Gold Coast', activity: 'Top Golf', winner: 'Aiono Matthew Aileone' },
];

// Swipeable/tappable year dial for Records - President above the line,
// Benson below, AGM venue/activity/immunity winner as small info boxes
// underneath (each omitted individually when that term has no value).
// Position persists in state.presidentDialIndex so it survives re-renders
// triggered by other page interactions, without needing a full page
// re-render on every swipe (see bindPresidentDial).
function presidentDialHtml() {
  if (state.presidentDialIndex === null || state.presidentDialIndex === undefined) {
    state.presidentDialIndex = PRESIDENTS_DIAL_DATA.length - 1;
  }
  const idx = Math.max(0, Math.min(PRESIDENTS_DIAL_DATA.length - 1, state.presidentDialIndex));
  const d = PRESIDENTS_DIAL_DATA[idx];
  const hasInfo = Boolean(d.venue || d.activity || d.winner);

  const infoBox = (label, value) => value
    ? `<div class="pres-dial-box"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    : '';

  const ticks = PRESIDENTS_DIAL_DATA.map((row, i) =>
    `<button type="button" class="pres-dial-tick${i === idx ? ' active' : ''}" data-idx="${i}" aria-label="${escapeHtml(row.term)}"></button>`
  ).join('');

  return `<div class="panel pres-dial-panel">
    <h3>List of Presidents</h3>
    <div class="pres-dial-stage" id="presDialStage">
      <p class="pres-dial-label good">President</p>
      <p class="pres-dial-name" id="presDialName">${escapeHtml(d.president)}</p>
      <p class="pres-dial-honorific" id="presDialHonorific">${d.honorific ? `&ldquo;${escapeHtml(d.honorific)}&rdquo;` : ''}</p>
      <div class="pres-dial-nav">
        <button type="button" class="pres-dial-arrow" id="presDialPrev" aria-label="Previous year">&#8249;</button>
        <div class="pres-dial-ruler" id="presDialRuler">${ticks}</div>
        <button type="button" class="pres-dial-arrow" id="presDialNext" aria-label="Next year">&#8250;</button>
      </div>
      <p class="pres-dial-year" id="presDialYear">${escapeHtml(d.term)}</p>
      <p class="pres-dial-name" id="presDialBenson">${escapeHtml(d.benson)}</p>
      <p class="pres-dial-label bad">Benson</p>
    </div>
    <div class="pres-dial-info" id="presDialInfo" style="${hasInfo ? '' : 'display:none;'}">${infoBox('AGM venue', d.venue)}${infoBox('Immunity activity', d.activity)}${infoBox('Immunity winner', d.winner)}</div>
  </div>`;
}

function bindPresidentDial() {
  const stage = document.getElementById('presDialStage');
  const ruler = document.getElementById('presDialRuler');
  const info = document.getElementById('presDialInfo');
  if (!stage || !ruler || !info) return;

  const infoBox = (label, value) => value
    ? `<div class="pres-dial-box"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    : '';

  const setIndex = (idx) => {
    idx = Math.max(0, Math.min(PRESIDENTS_DIAL_DATA.length - 1, idx));
    state.presidentDialIndex = idx;
    const d = PRESIDENTS_DIAL_DATA[idx];

    document.getElementById('presDialName').textContent = d.president;
    document.getElementById('presDialHonorific').textContent = d.honorific ? `\u201c${d.honorific}\u201d` : '';
    document.getElementById('presDialBenson').textContent = d.benson;
    document.getElementById('presDialYear').textContent = d.term;

    const hasInfo = Boolean(d.venue || d.activity || d.winner);
    info.style.display = hasInfo ? '' : 'none';
    info.innerHTML = `${infoBox('AGM venue', d.venue)}${infoBox('Immunity activity', d.activity)}${infoBox('Immunity winner', d.winner)}`;

    ruler.querySelectorAll('.pres-dial-tick').forEach(t => {
      const active = Number(t.dataset.idx) === idx;
      t.classList.toggle('active', active);
      if (active && t.scrollIntoView) t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });
  };

  const prevBtn = document.getElementById('presDialPrev');
  const nextBtn = document.getElementById('presDialNext');
  if (prevBtn) prevBtn.onclick = () => setIndex(state.presidentDialIndex - 1);
  if (nextBtn) nextBtn.onclick = () => setIndex(state.presidentDialIndex + 1);
  ruler.querySelectorAll('.pres-dial-tick').forEach(t => { t.onclick = () => setIndex(Number(t.dataset.idx)); });

  let touchStartX = null;
  stage.ontouchstart = (e) => { touchStartX = e.touches[0].clientX; };
  stage.ontouchend = (e) => {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 40) setIndex(state.presidentDialIndex + (dx > 0 ? -1 : 1));
    touchStartX = null;
  };
}

function svgTrophy() {
  // Bumped from 10x10 - previously so small the gold trophy barely read as
  // a trophy at all next to the enlarged member tiles/codes.
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="#ffd700"><path d="M7,3 L17,3 L17,6 C17,9 15,11 12.5,11.5 L12.5,15 L15,15 L15,17 L9,17 L9,15 L11.5,15 L11.5,11.5 C9,11 7,9 7,6 Z M5,4 L7,4 L7,7.2 C6,6.6 5,5.5 5,4 Z M17,4 L19,4 C19,5.5 18,6.6 17,7.2 Z"/></svg>`;
}

function memberPickerHtml(promptText) {
  const members = Object.keys(TEAM_MAP).slice().sort();
  const buttons = members.map(m => {
    const nick = MEMBER_NICKNAMES[m];
    const trophyCount = presidentTermCount(m);
    const trophies = trophyCount ? `<span class="member-pick-trophies">${svgTrophy().repeat(trophyCount)}</span>` : '';
    // Trophy and nickname render independently - previously the trophy was
    // nested inside the nickname's own conditional, so a president with no
    // honorific yet (a term still in progress) got no trophy at all, not
    // just no nickname text.
    const subline = nick || trophies
      ? `<span class="member-pick-nick">${nick ? escapeHtml(nick) : ''}${trophies}</span>`
      : '';
    return `<button class="member-pick-btn" data-member="${m}"><span class="member-pick-code">${m}</span>${subline}</button>`;
  }).join('');
  return `<p class="member-pick-prompt">${escapeHtml(promptText || 'Select your name below to personalise for you.')}</p><div class="member-pick-grid">${buttons}</div>`;
}

function bindMemberPicker() {
  setTimeout(() => {
    document.querySelectorAll('.member-pick-btn').forEach(btn => {
      btn.onclick = () => {
        state.selectedMember = btn.dataset.member;
        render();
      };
    });
  }, 0);
}

const ODDS = [
  ['under1.20', 'Under 1.20', 1, 1.199999],
  ['1.20-1.39', '1.20-1.39', 1.2, 1.399999],
  ['1.40-1.59', '1.40-1.59', 1.4, 1.599999],
  ['1.60-1.89', '1.60-1.89', 1.6, 1.899999],
  ['1.90-1.99', '1.90-1.99', 1.9, 1.999999],
  ['2plus', '2.00+', 2, 999],
];

// Team membership, Aug 2026 AGM decision. Captain is the first-named member
// of each team. Hardcoded deliberately, not Sheet-driven - a live fetch
// from PickEntry.gs was tried but reverted: it made every Drop a Pick
// request slower and more failure-prone (an extra sheet read on every
// call), without actually fixing the once-a-year sync risk it was meant
// to solve. Reshuffled once a year at the AGM - update this AND the
// matching TEAM_MAP in PickEntry.gs together whenever that happens;
// nothing enforces the two staying in sync, so this is a genuine manual
// checklist item at AGM time, not something to forget.
const TEAM_MAP = {
  MA: 'Team One', AA: 'Team One', SB: 'Team One',
  AF: 'Team Two', LS: 'Team Two', SF: 'Team Two',
  AT: 'Team Three', PN: 'Team Three', TP: 'Team Three',
  MV: 'Team Four', JF: 'Team Four', TF: 'Team Four',
};
const TEAM_ORDER = ['Team One', 'Team Two', 'Team Three', 'Team Four'];

// Historical team rosters by season - teams are reconstituted every year,
// so unlike TEAM_MAP (this season's roster only), "Team One" in 2021/22
// shares almost no members with "Team One" in 2025/26. Confirmed against
// the syndicate's own Teams roster sheet. Used only for the Top earning
// team record, which needs to know who was actually on a team in a given
// past season - hardcoded rather than pulled from Website_Data since it's
// static history that doesn't change once a season closes.
const TEAM_ROSTERS_BY_SEASON = {
  '2021/22': { 'Team One': ['LS', 'AA', 'MA'], 'Team Two': ['TF', 'AF', 'TP'], 'Team Three': ['MV', 'AT', 'PN'], 'Team Four': ['SB', 'JF', 'SF'] },
  '2022/23': { 'Team One': ['SF', 'AF', 'AA'], 'Team Two': ['TP', 'JF', 'MV'], 'Team Three': ['MA', 'AT', 'LS'], 'Team Four': ['SB', 'TF', 'PN'] },
  '2023/24': { 'Team One': ['AA', 'SF', 'TP'], 'Team Two': ['TF', 'JF', 'MV'], 'Team Three': ['PN', 'AT', 'SB'], 'Team Four': ['AF', 'MA', 'LS'] },
  '2024/25': { 'Team One': ['AA', 'TF', 'SB'], 'Team Two': ['AF', 'JF', 'AT'], 'Team Three': ['TP', 'MA', 'MV'], 'Team Four': ['PN', 'LS', 'SF'] },
  '2025/26': { 'Team One': ['SF', 'LS', 'TP'], 'Team Two': ['SB', 'JF', 'PN'], 'Team Three': ['AT', 'TF', 'AA'], 'Team Four': ['AF', 'MV', 'MA'] },
};

// The syndicate year's start date isn't fixed - it moves around by AGM
// decision. Rather than hardcoding a calendar month, derive the CURRENT
// season's actual start date from the earliest recorded date among rows
// tagged with the current Synd. Year - that data is already there and
// stays correct automatically even if the boundary shifts again.
function currentSeasonStartDate(data) {
  const currentSeason = currentYear(data);
  if (!currentSeason) return null;
  const dates = data
    .filter(r => normalisedSeason(r.year) === currentSeason)
    .map(r => parseDMY(r.date))
    .filter(Boolean);
  if (!dates.length) return null;
  return new Date(Math.min(...dates.map(d => d.getTime())));
}

function isPastSeasonHalfway(data, today = new Date()) {
  const start = currentSeasonStartDate(data);
  if (!start) return false;
  // Assumes a roughly year-long season (365.25 days) to find the midpoint -
  // the exact end date isn't known mid-season, but the length is stable
  // even when the start date itself moves.
  const halfway = new Date(start.getTime() + 182.625 * 24 * 60 * 60 * 1000);
  return today >= halfway;
}

const $ = id => document.getElementById(id);
const clean = value => String(value ?? '').trim();
const lower = value => clean(value).toLowerCase();
const num = value => {
  const n = parseFloat(String(value ?? '').replace(/[$,%]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const pct = value => `${((Number.isFinite(value) ? value : 0) * 100).toFixed(1)}%`;
const oddsFmt = value => Number.isFinite(value) ? value.toFixed(2) : '-';

function pick(row, names) {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name) && clean(row[name]) !== '') return row[name];
  }
  const normalised = Object.fromEntries(Object.keys(row).map(k => [k.toLowerCase().replace(/[^a-z0-9]/g, ''), k]));
  for (const name of names) {
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normalised[key] && clean(row[normalised[key]]) !== '') return row[normalised[key]];
  }
  return '';
}

// The Sheet accumulates inconsistent capitalization over years of manual
// entry (e.g. "H2H", "h2h", "H2h" all meaning the same thing). Grouped
// views already lowercase before comparing so they're unaffected, but exact
// -match fields (Rate Your Pick's dropdowns, comboCandidates' keys/labels)
// need one consistent string per real-world value, or the same underlying
// bet type/team/sport silently fragments into several. Picks whichever
// exact casing is most common in the data as the canonical form.
function canonicalizeCasing(rows, field) {
  const variantCounts = new Map();
  rows.forEach(r => {
    const value = r[field];
    if (!value) return;
    const key = value.toLowerCase();
    if (!variantCounts.has(key)) variantCounts.set(key, new Map());
    const variants = variantCounts.get(key);
    variants.set(value, (variants.get(value) || 0) + 1);
  });
  const canonical = new Map();
  variantCounts.forEach((variants, key) => {
    let best = null, bestCount = -1;
    variants.forEach((count, casing) => { if (count > bestCount) { best = casing; bestCount = count; } });
    canonical.set(key, best);
  });
  rows.forEach(r => {
    const value = r[field];
    if (!value) return;
    r[field] = canonical.get(value.toLowerCase());
  });
}

function normalise(row, index) {

  const member = clean(row["Member code"]);

  const year = clean(row["Synd. Year"]);

  const date = clean(row["Date"]);

  const sport = clean(row["Sport"]);

  const betType = clean(row["Bet Type"]);

  const name = clean(row["Option"]);

  const key = clean(row["Key"]);

  const mm = clean(row["MM drop"]);
  const mmKiller = clean(row["MM Killer?"]);

  const winningMM = clean(row["Winning MM?"]);

  const tierKiller = clean(row["Tier Killer?"]);

  const lonesomeLoser = clean(row["Lonesome Loser?"]);

  const comments = clean(row["Comments"]);

  const odds = num(row["Odds"]);

  const mmReturn = num(row["MM Return"]) || 0;

  // Raw_Live's "Result" column header has a trailing space ("Result "),
  // unlike Raw_History's clean "Result" - if the two tabs get merged
  // server-side without normalising this, every current-season row would
  // silently fail to resolve a result at all. Checked defensively here
  // regardless of which tab a row actually came from.
  const resultRaw = lower(row["Result"] ?? row["Result "]);

  let result = "";

  if (["yes","y","win","won","true","1"].includes(resultRaw))
    result = "Win";

  else if (["no","n","loss","lost","false","0"].includes(resultRaw))
    result = "Loss";

  return {

    key: key || String(index + 1),

    member: member || "Unknown",

    year,

    date,

    sport,

    group: sportGroup(sport),

    betType,

    betTypeGroup: betTypeGroup(betType),

    name,

    odds,

    mmReturn,

    result,

    win: result === "Win",

    loss: result === "Loss",

    mm,
    mmKiller,

    winningMM,

    tierKiller,

    lonesomeLoser,

    comments,

    row

  };

}

// A middle tier between the raw sport string (used by Search) and the
// broad sportGroup (used by Stats/Dashboard) - consolidates competitions
// that have simply been renamed over the years, without merging genuinely
// different competitions or eras where the underlying picks aren't safely
// knowable to be the same thing. Used by Rate Your Pick, where statistical
// robustness matters more than granularity.
function competitionFamily(sport, teamName) {
  const x = lower(sport);

  // Super Rugby: renamed several times (regional splits during COVID,
  // current Pacific-wide format) but it's the same underlying competition.
  if (x.includes('super rugby')) return 'Super Rugby';

  // Six Nations: "Six Nations" / "6 Nations", same thing.
  if (x.includes('six nations') || x === '6 nations') return 'Six Nations';

  // English club rugby: Premiership Rugby was renamed Gallagher
  // Premiership on a new sponsorship deal - same competition.
  if (x.includes('gallagher premiership') || x.includes('premiership rugby') || x === 'rugby union (english domestic)') return 'English Premiership Rugby';

  // French club rugby: Top 14 / French Top 14, same competition. Pro D2
  // is genuinely the second tier, kept separate.
  if (x.includes('top 14')) return 'French Top 14';

  // Pro14 was renamed United Rugby Championship when South African teams
  // joined - same underlying competition, real rename.
  if (x.includes('pro14') || x.includes('pro 14') || x.includes('united rugby championship')) return 'United Rugby Championship';

  // German football: Bundesliga renamed/reformatted label over the years.
  if (x.includes('bundesliga')) return 'German Bundesliga';

  // Spanish football: La Liga / Spanish Domestic, same competition.
  if (x.includes('la liga') || x === 'football (spanish domestic)') return 'Spanish La Liga';

  // Rugby World Cup: "World Cup" / "Mens World Cup", same event (women's
  // version already says so explicitly and stays separate).
  if (x.includes('rugby union') && x.includes('world cup') && !x.includes('womens')) return 'Rugby World Cup';

  // MMA: fold all promotions together (UFC, Bellator, TUF, bare MMA).
  if (x.includes('mma')) return 'MMA';

  // Basketball NBL: genuinely ambiguous on its own, since both Australia
  // and NZ have a league called this. NZ Breakers play in the Australian
  // league (ANBL) despite being an NZ-based team; anything else under a
  // bare "NBL" label defaults to the NZ domestic league (NZNBL), since
  // ANBL/NZNBL-labelled rows already say which one they are. This default
  // is an assumption, not a confirmed rule - flag any misclassifications.
  if (x.includes('anbl') || (teamName && lower(teamName).includes('nz breakers'))) return 'Basketball (ANBL)';
  if (x.includes('nznbl')) return 'Basketball (NZNBL)';
  if (x === 'basketball (nbl)') return 'Basketball (NZNBL)';

  // Genuinely ambiguous historical catch-alls - do NOT merge into any
  // specific competition, since the underlying picks could plausibly be
  // any of several different real competitions and merging would silently
  // misattribute data into the wrong bucket.
  if (x === 'football (england domestic)') return 'Football (England Domestic - mixed competitions)';
  if (x === 'rugby union (european competition)') return 'Rugby Union (European Competition - mixed competitions)';

  // Default: no known family, just use the sport as-is.
  return sport || 'Other';
}

function sportGroup(sport) {
  const x = lower(sport);
  if (x.includes('rugby league') || x.includes('nrl') || x.includes('super league')) return 'Rugby League';
  // Super Rugby (men's) collapsed into one collective display group -
  // every men's-era variant actually seen in the Sheet ("Super Rugby"
  // plain, the 2020/21 COVID-split conferences "Aotearoa"/"Australia"/
  // "South Africa", 2021's one-off "Transtasman" format, and the
  // current "Pacific" competition) all read as one "Super Rugby"
  // category in the Hub. Super Rugby Aupiki - the separate women's
  // competition - is deliberately excluded here and falls through to
  // the generic Rugby Union group below instead, since it's a genuinely
  // different competition, not another men's-era name for the same
  // thing (a distinct "Super Rugby Aupiki"/women's group can be carved
  // out the same way later if wanted - not done here since only men's
  // was asked for). Purely a display-layer collapse - the raw Sport tag
  // on every row is completely untouched, so the exact competition a
  // pick was recorded under is still there for anyone who needs to
  // trace it back.
  if (x.includes('super rugby') && !x.includes('aupiki')) return 'Super Rugby';
  if (x.includes('rugby union') || x.includes('six nations') || x.includes('npc')) return 'Rugby Union';
  if (x.includes('american football') || x.includes('nfl') || x.includes('ncaaf')) return 'American Football';
  if (x.includes('football') || x.includes('epl') || x.includes('premier league') || x.includes('soccer')) return 'Football';
  if (x.includes('basketball') || x.includes('nba') || x.includes('anbl') || x.includes('wnbl')) return 'Basketball';
  if (x.includes('afl')) return 'AFL';
  if (x.includes('mma') || x.includes('ufc')) return 'MMA';
  if (x.includes('olympic')) return 'Olympics';
  return sport ? sport.split('(')[0].trim() : 'Other';
}

function betTypeGroup(betType) {
  const x = lower(betType);
  if (x.includes('h2h') || x.includes('head to head') || x.includes('moneyline')) return 'Head to Head (H2H)';
  if (x.includes('point start') || x.includes('points start') || x.includes('handicap') || x.includes('line ')) return 'Point Starts';
  if (x.includes('margin')) return 'Winning Margins';
  if (x.includes('scorer') || x.includes('anytime') || x.includes('try scorer') || x.includes('goal scorer')) return 'Anytime Scorers';
  if (x.includes('total') || x.includes('over') || x.includes('under')) return 'Totals (Over/Under)';
  if (x.includes('half/full') || (x.includes('half time') && x.includes('full time'))) return 'Half Time/Full Time';
  if (x.includes('multi') || x.includes('parlay') || x.includes('accumulator')) return 'Multis';
  if (x.includes('future') || x.includes('outright') || x.includes('premiership') || x.includes('winner')) return 'Futures/Outrights';
  return betType || 'Other';
}

function qualifies(row) {

  // Ignore future template rows
  if (!row.name) return false;

  if (!row.sport) return false;

  if (!row.betType) return false;

  return true;
}

// index.html's #loading-screen overlay (the bowtie logo, "Loading
// syndicate data..." text, and progress bar) has no code anywhere that
// hides it again once loading actually finishes - index.html itself has
// no real application logic (just a one-line cache-busting stylesheet
// tag), so it was stuck on screen permanently from the moment it was
// added, overlapping the real content rendering underneath it. Hidden
// here rather than in index.html, since this is where the rest of the
// "loading is done" sequence (bind, render, updating the status text)
// already runs. Called from BOTH the success path and the catch block
// below, so a genuine load failure doesn't leave the loading screen
// stuck forever either - the error text in $('status') is still visible
// underneath it either way.
function hideLoadingScreen() {
  const el = document.getElementById('loading-screen');
  if (el) el.style.display = 'none';
}

// ---------- Startup data loading (v7.4) ----------
// The Sheet feed comes from a Google Apps Script web app, which can take
// 10-20s to answer when it hasn't been used for a while ("cold start"), and
// occasionally fails outright on that first wake-up. Three changes here:
//   1. The last successful feed is saved on the member's own device
//      (IndexedDB), so on every visit after the first the Hub opens
//      instantly with that copy, then quietly swaps in fresh data.
//   2. Each fetch has a time limit and is retried automatically, so a slow
//      or failed first wake-up no longer ends in an error.
//   3. If Google still can't be reached, the member keeps the saved copy
//      (with its age shown), or - with no saved copy - gets a Retry button
//      instead of a dead end.
// Code.gs is untouched; this is all on the Hub side.
const FEED_TIMEOUT_MS = 25000;
const FEED_ATTEMPTS = 3;
const FEED_CACHE_DB = 'iq2gq-hub';
const FEED_CACHE_STORE = 'feed';

function feedCacheOpen() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(FEED_CACHE_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(FEED_CACHE_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function feedCacheRead() {
  try {
    const db = await feedCacheOpen();
    return await new Promise(resolve => {
      const req = db.transaction(FEED_CACHE_STORE, 'readonly').objectStore(FEED_CACHE_STORE).get('latest');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null; // private browsing, storage blocked, etc. - just load from Google as before
  }
}

async function feedCacheWrite(json) {
  try {
    const db = await feedCacheOpen();
    db.transaction(FEED_CACHE_STORE, 'readwrite').objectStore(FEED_CACHE_STORE)
      .put({ savedAt: Date.now(), count: json.count, data: json.data }, 'latest');
  } catch (e) {
    // Not being able to save a copy only means the next visit loads the slow way.
  }
}

async function fetchFeedOnce() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}?v=${Date.now()}`, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) throw new Error(`Google returned ${res.status}`);
    const json = await res.json();
    if (!json || !Array.isArray(json.data) || !json.data.length) throw new Error('Empty response from Google');
    return json;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeedWithRetry(onAttempt) {
  let lastError;
  for (let attempt = 1; attempt <= FEED_ATTEMPTS; attempt++) {
    if (onAttempt) onAttempt(attempt);
    try {
      return await fetchFeedOnce();
    } catch (error) {
      lastError = error;
      console.warn(`Sheet feed attempt ${attempt} failed:`, error);
      if (attempt < FEED_ATTEMPTS) await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastError;
}

// Sheet headers can carry stray spaces (Raw_Live's "Result " already does),
// and a header that doesn't match exactly is silently read as empty - which
// for "Date MM / Fine Paid" means every fine paid in the Spreadsheet looks
// unpaid in the Hub. Header names are tidied (trimmed, single spaces) before
// anything reads them, and the two fines columns are also found by a looser
// match in case their wording drifts slightly (Oct 2026).
function tidyFeedRow(row) {
  const out = {};
  Object.keys(row || {}).forEach(key => {
    const tidy = String(key).replace(/\s+/g, ' ').trim();
    if (!(tidy in out) || clean(out[tidy]) === '') out[tidy] = row[key];
  });
  if (!('Date MM / Fine Paid' in out)) {
    const k = Object.keys(out).find(x => /fine\s*paid/i.test(x));
    if (k) out['Date MM / Fine Paid'] = out[k];
  }
  if (!('Fines' in out)) {
    const k = Object.keys(out).find(x => /^fines?$/i.test(x));
    if (k) out.Fines = out[k];
  }
  return out;
}

// "$10" or "10 " in the Fines column should still read as 10.
function fineAmountOf(value) {
  const n = Number(String(value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function applyFeed(json) {
  state.apiCount = Number(json.count || 0);
  state.raw = (json.data || []).map(tidyFeedRow).map(normalise).filter(r => r.name !== '');
  state.lastFeedAt = Date.now();
  canonicalizeCasing(state.raw, 'betType');
  canonicalizeCasing(state.raw, 'name');
  canonicalizeCasing(state.raw, 'sport');
  deriveTierKillers(state.raw);
}

// Tier Crashers (v9.1, Dec 2026): the Sheet's "Tier Killer?" column is
// typed in by hand, so a round where a whole team lost can be missed (it
// was for Team Four on 18/12/2026). For the CURRENT season only, flag any
// round where every resulted real pick from one team (TEAM_MAP) lost -
// at least 2 picks, so a stand-down still counts but a lone pick doesn't.
// Manual flags are kept as they are; past seasons are finalised history
// and are not changed.
function deriveTierKillers(rows) {
  const cy = currentYear(rows);
  if (!cy) return;
  const byDateTeam = {};
  rows.forEach(r => {
    if (!seasonEqual(r.year, cy) || !isRealPick(r)) return;
    const team = teamOf(r.member);
    const d = parseDMY(r.date);
    if (!team || !d) return;
    const k = `${d.getTime()}|${team}`;
    (byDateTeam[k] = byDateTeam[k] || []).push(r);
  });
  Object.values(byDateTeam).forEach(picks => {
    if (picks.length >= 2 && picks.every(p => p.loss)) {
      picks.forEach(p => { if (!p.tierKiller) p.tierKiller = p.member; });
    }
  });
}

function feedAgeLabel(savedAt) {
  const mins = Math.round((Date.now() - savedAt) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function setLoadingText(text) {
  const el = document.querySelector('#loading-screen .loading-text');
  if (el) el.textContent = text;
}

function liveStatusText() {
  return `${state.raw.length.toLocaleString()} picks loaded from Google Sheets (${state.apiCount.toLocaleString()} source rows)`;
}

// Re-render with fresh data only where it can't interrupt someone - not in
// the middle of dropping a pick or acknowledging a fine, and not on Search
// (re-rendering there steals focus from the search box). Those pages pick
// the fresh data up on their next render anyway.
function renderIfSafe() {
  const busy = (state.page === 'droppick' && state.dropPick.step !== 'grid')
    || (state.page === 'fineack' && state.fineAck.step !== 'grid')
    || state.page === 'search'
    || (state.page === 'results' && resultsHasChanges());
  if (!busy) render();
}

function showLoadFailure(error) {
  console.error(error);
  setLoadingText('Google Sheets is taking too long to respond.');
  const screen = document.getElementById('loading-screen');
  if (screen && !document.getElementById('loadRetry')) {
    const btn = document.createElement('button');
    btn.id = 'loadRetry';
    btn.type = 'button';
    btn.className = 'drop-pick-btn';
    btn.style.marginTop = '16px';
    btn.textContent = 'Try again';
    btn.onclick = () => { btn.remove(); init(); };
    screen.appendChild(btn);
  }
  $('status').textContent = 'Could not reach Google Sheets';
}

// Re-reads the Sheet in the background (Oct 2026) so changes made directly
// in the Spreadsheet - fines paid, results entered - show up without a full
// reload: whenever the member comes back to the Hub (tab/app switched back
// to), and when Acknowledge payment is opened. At most once every 30
// seconds unless forced; failures are silent (the current data stays).
let feedRefreshInFlight = false;
async function refreshFeedQuietly(force) {
  if (!hubStarted || feedRefreshInFlight) return;
  if (!force && state.lastFeedAt && Date.now() - state.lastFeedAt < 30000) return;
  feedRefreshInFlight = true;
  try {
    const json = await fetchFeedOnce();
    applyFeed(json);
    feedCacheWrite(json);
    renderIfSafe();
    $('status').textContent = liveStatusText();
  } catch (error) {
    console.warn('Background refresh failed:', error);
  } finally {
    feedRefreshInFlight = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshFeedQuietly(false);
});

let hubStarted = false;
function startHub() {
  if (hubStarted) return;
  hubStarted = true;
  // Real-world match history is separate from the syndicate's own Sheet
  // data and loaded independently - if one sport's file is missing or
  // fails to fetch, that sport's real-world patterns simply won't appear
  // rather than breaking the whole Hub.
  loadRealWorldGames();
  history.replaceState({ page: state.page }, '');
  bind();
  render();
  hideLoadingScreen();
  loadAgmReport();
  if (state.agm.preview) openAgmReport();
}

async function init() {
  // 1. Open instantly from the saved copy, if this device has one.
  const cached = hubStarted ? null : await feedCacheRead();
  if (cached && Array.isArray(cached.data) && cached.data.length) {
    try {
      applyFeed(cached);
      startHub();
      $('status').textContent = `Showing data from ${feedAgeLabel(cached.savedAt)} - updating...`;
    } catch (error) {
      console.error('Saved copy could not be used:', error);
    }
  }

  // 2. Fetch fresh data from Google (with time limit + automatic retries).
  let json;
  try {
    json = await fetchFeedWithRetry(attempt => {
      if (!hubStarted) {
        setLoadingText(attempt === 1 ? 'Loading syndicate data...' : 'Google Sheets is waking up - still loading...');
      }
    });
  } catch (error) {
    if (hubStarted) {
      $('status').textContent = cached
        ? `Couldn't reach Google Sheets - showing data from ${feedAgeLabel(cached.savedAt)}`
        : 'Could not reach Google Sheets';
      console.error(error);
    } else {
      showLoadFailure(error);
    }
    return;
  }

  // 3. Use the fresh data and save it for next time.
  console.log('API count:', json.count, '| API data length:', json.data.length);
  applyFeed(json);
  feedCacheWrite(json);
  if (hubStarted) {
    renderIfSafe();
  } else {
    startHub();
  }
  $('status').textContent = liveStatusText();
}

async function loadRealWorldGames() {
  const entries = Object.entries(REAL_WORLD_SOURCES);
  const rankedEntries = Object.entries(RANKED_SOURCES);
  await Promise.all(rankedEntries.map(async ([sport, filename]) => {
    try {
      const res = await fetch(filename, { cache: 'no-cache' }); // revalidates with GitHub; only re-downloads files that changed
      const json = await res.json();
      state.rankedEvents[sport] = (json.events || [])
        .map(e => ({ ...e, dateObj: e.date ? new Date(`${e.date}T00:00:00Z`) : null }))
        .filter(e => e.dateObj)
        .sort((a, b) => a.dateObj - b.dateObj);
    } catch (error) {
      console.error(`Could not load real-world results for ${sport}:`, error);
      state.rankedEvents[sport] = [];
    }
  }));
  const fixturesLoad = (async () => {
    try {
      const res = await fetch(UPCOMING_FIXTURES_FILE, { cache: 'no-cache' });
      state.upcoming = res.ok ? await res.json() : null;
    } catch (error) {
      // Missing or unreadable - every sport quietly falls back to its
      // season dates (SPORT_SEASON_WINDOWS), exactly as before this file existed.
      state.upcoming = null;
    }
  })();
  await Promise.all(entries.map(async ([sport, filename]) => {
    try {
      const res = await fetch(filename, { cache: 'no-cache' }); // revalidates with GitHub; only re-downloads files that changed
      const json = await res.json();
      state.realWorldGames[sport] = (json.games || []).map(g => ({
        ...g,
        dateObj: g.date ? new Date(`${g.date}T00:00:00Z`) : null,
      }));
    } catch (error) {
      console.error(`Could not load real-world match history for ${sport}:`, error);
      state.realWorldGames[sport] = [];
    }
  }));
  await fixturesLoad;
  warnUnmatchedFixtureTeams();
  // Real-world patterns depend on data that arrives after the initial
  // render, so re-render once loading settles (success or failure) to pick
  // them up - a no-op if the member is currently on a page that doesn't use
  // this data at all.
  render();
}

function isRealPick(row) {
  // Excludes admin/non-pick rows (e.g. Stand Down) from team-MM detection,
  // so a standing-down member doesn't get silently counted as part of a drop.
  const name = lower(row.name);
  const betType = lower(row.betType);
  return name !== 'stand down' && betType !== 'stand down';
}

// Drop a Pick: looks at every past pick recorded under this exact Option
// name and, if the Sport value has been unanimous (or at least meets
// requiredAgreement, default 100%), returns it as a confident, editable
// suggestion. If the name's history is genuinely split across more than
// one Sport - or has never been picked before - returns no suggestion, so
// the member has to choose from the Sport (Combined) list themselves
// rather than risk a wrong pre-fill. A compound Option name like "Beauden
// Barrett (All Blacks)" vs "Beauden Barrett (Blues)" is just a different
// string here, so club and country picks for the same player are never
// confused - the disambiguation already lives in how the Option itself is
// recorded, not in anything this function needs to know about.
// Deliberately does NOT filter by win/loss/pending status: a pending
// pick's recorded Sport tag is just as valid a signal as a resulted one
// for this purpose - only isRealPick's Stand Down exclusion applies, same
// convention as the rest of the codebase.
//
// requiredAgreement is a fraction (1 = unanimous, 0.95 = 95%+) - kept as a
// parameter rather than hardcoded so the threshold can be loosened later
// without touching the calling code, once real usage shows whether 100%
// is too strict in practice.
function sportSuggestionForOption(rows, optionName, requiredAgreement = 1) {
  const target = clean(optionName);
  if (!target) return { suggestion: null, confident: false, history: [], totalPicks: 0 };

  const matches = rows.filter(r => isRealPick(r) && clean(r.name) === target && clean(r.sport));
  const counts = {};
  matches.forEach(r => {
    const sport = clean(r.sport);
    counts[sport] = (counts[sport] || 0) + 1;
  });

  const history = Object.entries(counts)
    .map(([sport, count]) => ({ sport, count }))
    .sort((a, b) => b.count - a.count);

  const totalPicks = matches.length;
  if (!totalPicks) return { suggestion: null, confident: false, history, totalPicks };

  const top = history[0];
  const confident = (top.count / totalPicks) >= requiredAgreement;
  return {
    suggestion: confident ? top.sport : null,
    confident,
    history,
    totalPicks,
  };
}

// A team's weekly MM is "dropped" when all three of that team's members have
// a real pick recorded for the same date (columns H/I/J/K all filled in per
// member), and "successful" when all three of those picks won (column L =
// Yes for everyone). There is no dedicated flag column for this on the
// Sheet - it's derived purely from team membership + date, confirmed against
// how the Sheet's own Team Race table works.
function computeTeamMM(rows) {
  const perTeamDate = new Map();
  rows.forEach(row => {
    const team = teamOf(row.member);
    if (!team || !isRealPick(row)) return;
    if (!perTeamDate.has(team)) perTeamDate.set(team, new Map());
    const byDate = perTeamDate.get(team);
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  });
  const result = new Map();
  perTeamDate.forEach((byDate, team) => {
    const teamMembers = Object.keys(TEAM_MAP).filter(m => TEAM_MAP[m] === team);
    byDate.forEach((rawMemberRows, date) => {
      // A member should only ever have ONE row for a given team+date, but
      // a duplicate row in the Sheet (confirmed happening at least once -
      // see the Most crashes in a season bug this fixed, where SB/SF/AT's
      // real 3 crashes each were reading as 6) would otherwise double-
      // count everything downstream that reads memberRows: crash totals,
      // MM Killer tallies, successful-MM detection. Deduplicated here, at
      // the source, rather than in each of those callers separately - one
      // row per member per date, keeping the first one seen.
      const seen = new Set();
      const memberRows = rawMemberRows.filter(r => {
        if (seen.has(r.member)) return false;
        seen.add(r.member);
        return true;
      });
      const membersPresent = uniq(memberRows.map(r => r.member));
      const dropped = teamMembers.length > 0 && teamMembers.every(m => membersPresent.includes(m));
      if (!dropped) return;
      const successful = memberRows.every(r => r.win);
      result.set(`${date}||${team}`, { team, date, successful, memberRows });
    });
  });
  return result;
}

function uniq(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)));
}

// Same logic as computeTeamMM, but scored against an explicit roster
// (team -> member codes) instead of the current global TEAM_MAP - needed
// because teams are reconstituted every season, so a past season's "Team
// One" must be scored against who was actually on it that year, not
// today's Team One.
function computeTeamMMForRoster(rows, roster) {
  const memberTeam = {};
  Object.entries(roster).forEach(([team, members]) => members.forEach(m => { memberTeam[m] = team; }));
  const perTeamDate = new Map();
  rows.forEach(row => {
    const team = memberTeam[row.member];
    if (!team || !isRealPick(row)) return;
    if (!perTeamDate.has(team)) perTeamDate.set(team, new Map());
    const byDate = perTeamDate.get(team);
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  });
  const result = new Map();
  perTeamDate.forEach((byDate, team) => {
    const teamMembers = roster[team] || [];
    byDate.forEach((rawMemberRows, date) => {
      // Same duplicate-row guard as computeTeamMM above - see its comment.
      const seen = new Set();
      const memberRows = rawMemberRows.filter(r => {
        if (seen.has(r.member)) return false;
        seen.add(r.member);
        return true;
      });
      const membersPresent = uniq(memberRows.map(r => r.member));
      const dropped = teamMembers.length > 0 && teamMembers.every(m => membersPresent.includes(m));
      if (!dropped) return;
      const successful = memberRows.every(r => r.win);
      result.set(`${date}||${team}`, { team, date, successful, memberRows });
    });
  });
  return result;
}

// Highest earning team: the team's total gross MM earnings (sum of
// payouts from successful MMs only - NOT the same figure as the Team
// winnings tally table below, which subtracts the ~$25 stake for every MM
// dropped, win or lose, to get a net profit/ROI figure). "Highest earning"
// means the most money that actually came back in, full stop.
function teamGrossEarningsForRoster(rows, roster) {
  const teamMM = computeTeamMMForRoster(rows, roster);
  const totals = new Map(Object.keys(roster).map(t => [t, 0]));
  teamMM.forEach(entry => {
    if (!entry.successful) return;
    const current = totals.get(entry.team);
    if (current === undefined) return;
    totals.set(entry.team, current + entry.memberRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0));
  });
  return [...totals.entries()]
    .map(([team, amount]) => ({ team, amount }))
    .sort((a, b) => b.amount - a.amount);
}

// The single best team-in-a-season by gross earnings, since 2021/22 (the
// earliest season TEAM_ROSTERS_BY_SEASON covers, roughly the last five
// years). Not a cumulative sum across years - team membership changes
// every season, so "Team One's all-time total" would silently blend
// several unrelated groups of people together. This finds whichever one
// team, in whichever one PAST season, actually earned the most - the
// current in-progress season is deliberately excluded (it isn't yet a
// completed "any season" to compare against, and it's already shown on
// this tile's own front face), so it can never win its own "any season"
// comparison against itself.
// v9.2 (Dec 2026): the current season IS now included, using TEAM_MAP.
// Gross earnings only ever go up during a season, so once a current team
// passes the past best it has genuinely set the record and should show
// straight away (Team Two 2026/27 passed 2025/26's record mid-season and
// the tile kept showing the old one). Worst team still excludes the
// current season - an in-progress total would always look worst early on.
function bestTeamSeasonGrossEarnings(allTimeData) {
  const seasons = { ...TEAM_ROSTERS_BY_SEASON };
  const cy = currentYear(allTimeData);
  if (cy && !seasons[cy]) seasons[cy] = TEAM_MAP_AS_ROSTER();
  let best = null;
  Object.entries(seasons).forEach(([season, roster]) => {
    if (!season || !roster) return;
    const seasonRows = allTimeData.filter(r => seasonEqual(r.year, season));
    if (!seasonRows.length) return;
    const ranked = teamGrossEarningsForRoster(seasonRows, roster);
    const top = ranked[0];
    if (top && (!best || top.amount > best.amount)) {
      best = { team: top.team, season, amount: top.amount, members: roster[top.team] };
    }
  });
  return best;
}

// TEAM_MAP is member -> team; roster helpers need team -> members. Built
// once from TEAM_MAP rather than hand-duplicating the current roster.
function TEAM_MAP_AS_ROSTER() {
  const roster = {};
  Object.entries(TEAM_MAP).forEach(([member, team]) => {
    if (!roster[team]) roster[team] = [];
    roster[team].push(member);
  });
  return roster;
}

function bind() {
  document.querySelectorAll('.tab').forEach(button => {
    button.onclick = () => {
      const page = button.dataset.page;
      state.page = page;
      document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
      button.classList.add('active');
      // Record this navigation so the phone/browser back button returns
      // here instead of exiting the Hub entirely - see popstate below.
      history.pushState({ page }, '');
      if (page === 'results') {
        // Always load the round fresh from the Sheet when (re-)entering.
        state.results.data = null;
        state.results.error = null;
        state.results.message = null;
        render();
      } else if (page === 'droppick') {
        // Always land on the tile grid when (re-)entering this tab, not
        // wherever the member last left it - fixes returning to the tab
        // (e.g. after switching away and back) showing a stale pick screen.
        resetDropPick();
      } else {
        render();
      }
    };
  });

  window.addEventListener('popstate', (e) => {
    const dp = state.dropPick;
    // Mid pick-entry on Drop a Pick: one "back" returns to the tile grid
    // first, rather than leaving the Hub entirely.
    if (state.page === 'droppick' && dp.step !== 'grid') {
      resetDropPick();
      return;
    }
    // Same idea for Acknowledge payment: back from a member's fines
    // returns to the member grid first.
    if (state.page === 'fineack' && state.fineAck.step !== 'grid') {
      resetFineAck();
      return;
    }
    const targetPage = (e.state && e.state.page) || 'dashboard';
    state.page = targetPage;
    // Acknowledge payment isn't a tab of its own - it lives under Dashboard.
    const tabPage = (targetPage === 'fineack' || targetPage === 'agmreport') ? 'dashboard' : targetPage;
    document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.page === tabPage));
    render();
  });
}

function filtered() {
  let data = [...state.raw];
  const { member, group, betType, year, odds, result, query } = state.filters;
  if (member) data = data.filter(r => r.member === member);
  if (group) data = data.filter(r => r.group === group);
  if (betType) data = data.filter(r => r.betTypeGroup === betType);
  if (year) data = data.filter(r => r.year === year);
  if (result) data = data.filter(r => r.result === result);
  if (odds) {
    const band = ODDS.find(x => x[0] === odds);
    if (band) data = data.filter(r => r.odds >= band[2] && r.odds <= band[3]);
  }
  if (query) {
    const q = lower(query);
    data = data.filter(r => [r.member, r.sport, r.group, r.betType, r.name, r.year].join(' ').toLowerCase().includes(q));
  }
  return data;
}

function presidentialRace(data) {
  const teamMM = computeTeamMM(data);
  const map = new Map();
  data.forEach(row => {
    if (!row.member) return;
    if (!map.has(row.member)) {
      map.set(row.member, { name: row.member, points: 0, picks: 0, wins: 0, losses: 0, mmBonus: 0, bigWins: 0, bigLosses: 0, winOddsSum: 0, lowestLossOdds: null });
    }
    const m = map.get(row.member);
    m.picks += 1;
    if (row.win) {
      m.points += 0.5; m.wins += 1;
      if (Number.isFinite(row.odds)) m.winOddsSum += row.odds;
    }
    if (row.loss) {
      m.points -= 1; m.losses += 1;
      if (Number.isFinite(row.odds) && (m.lowestLossOdds === null || row.odds < m.lowestLossOdds)) m.lowestLossOdds = row.odds;
    }
    const team = teamOf(row.member);
    const entry = team ? teamMM.get(`${row.date}||${team}`) : null;
    if (entry && entry.successful) { m.points += 1.5; m.mmBonus += 1; }
    if (row.win && Number.isFinite(row.odds) && row.odds >= 2) { m.points += 3; m.bigWins += 1; }
    if (row.loss && Number.isFinite(row.odds) && row.odds >= 2) { m.points -= 3; m.bigLosses += 1; }
  });

  const teamWinningsByTeam = new Map(teamStats(data).map(t => [t.name, t.winnings]));

  // Official tiebreaker order when total points are equal:
  // 1. Wins (highest) 2. MM wins (highest) 3. Avg winning odds (highest)
  // 4. Lowest individual losing odds (lowest) 5. Team MM winnings (highest)
  // 6. Coin flip / spin the wheel - not automatable, flagged instead.
  const rows = [...map.values()].map(m => ({
    ...m,
    avgWinOdds: m.wins ? m.winOddsSum / m.wins : 0,
    lowestLossOdds: m.lowestLossOdds === null ? -Infinity : m.lowestLossOdds,
    teamWinnings: teamOf(m.name) ? (teamWinningsByTeam.get(teamOf(m.name)) || 0) : 0,
  })).sort((a, b) =>
    (b.points - a.points) ||
    (b.wins - a.wins) ||
    (b.mmBonus - a.mmBonus) ||
    (b.avgWinOdds - a.avgWinOdds) ||
    (a.lowestLossOdds - b.lowestLossOdds) ||
    (b.teamWinnings - a.teamWinnings) ||
    a.name.localeCompare(b.name) // unresolved after every tiebreaker - needs an actual coin flip/wheel
  );
  return rows.map((row, index, arr) => {
    const tiedWithNeighbour = other => other && row.points === other.points && row.wins === other.wins &&
      row.mmBonus === other.mmBonus && row.avgWinOdds === other.avgWinOdds &&
      row.lowestLossOdds === other.lowestLossOdds && row.teamWinnings === other.teamWinnings;
    const needsCoinFlip = tiedWithNeighbour(arr[index - 1]) || tiedWithNeighbour(arr[index + 1]);
    return {
      ...row,
      rank: index + 1,
      needsCoinFlip,
      title: index === 0 ? 'Minor Premier' : index === 1 ? 'Runner-up' : index === arr.length - 1 && arr.length > 2 ? 'Benson' : '',
    };
  });
}

function presidentialCols() {
  return [
    { key: 'rank', label: 'Rank', type: 'num' },
    { key: 'name', label: 'Member', primary: true },
    { key: 'points', label: 'Points', type: 'num1' },
    { key: 'wins', label: 'Wins', type: 'num' },
    { key: 'losses', label: 'Losses', type: 'num' },
    { key: 'mmBonus', label: 'Successful MMs', type: 'num' },
    { key: 'bigWins', label: '$2+ wins', type: 'num' },
    { key: 'bigLosses', label: '$2+ losses', type: 'num' },
    { key: 'title', label: 'Standing' },
  ];
}

function aggregate(data, key) {
  const map = new Map();
  data.forEach(row => {
    const name = row[key] || 'Unknown';
    if (!map.has(name)) map.set(name, { name, picks: 0, wins: 0, losses: 0, oddsSum: 0 });
    const item = map.get(name);
    item.picks += 1;
    if (row.win) item.wins += 1;
    if (row.loss) item.losses += 1;
    item.oddsSum += row.odds || 0;
  });
  return [...map.values()].map(item => ({
    ...item,
    success: item.picks ? item.wins / item.picks : 0,
    avgOdds: item.picks ? item.oddsSum / item.picks : 0,
    confidence: confidence(item.picks),
  }));
}

function sortRows(rows, table, defaultKey = 'success') {
  const sort = state.sort[table] || { key: defaultKey, dir: -1 };
  return rows.sort((a, b) => {
    const av = sortValue(a, sort.key);
    const bv = sortValue(b, sort.key);
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * sort.dir;
    return String(av ?? '').localeCompare(String(bv ?? '')) * sort.dir;
  });
}

function sortValue(row, key) {
  if (key === 'currentStreak') return row.streakValue ?? 0;
  if (key === 'last10') return row.last10Value ?? 0;
  return row[key];
}

function table(rows, tableId, columns, options = {}) {
  const sort = state.sort[tableId] || {};
  const head = columns.map(col => {
    const marker = sort.key === col.key ? (sort.dir === -1 ? ' ↓' : ' ↑') : '';
    return `<th data-table="${tableId}" data-key="${col.key}">${col.label}${marker}</th>`;
  }).join('');
  // foldAt: only set by callers with genuinely large reference tables
  // (Competitions, Specific bet types) - every other table's call site is
  // unchanged and renders in full, exactly as before.
  const foldAt = options.foldAt;
  const expanded = Boolean(state.tableExpanded[tableId]);
  const folded = Boolean(foldAt) && !expanded && rows.length > foldAt;
  const visibleRows = folded ? rows.slice(0, foldAt) : rows;
  const body = visibleRows.map(row => `<tr>${columns.map(col => `<td>${format(col, row[col.key], row)}</td>`).join('')}</tr>`).join('');
  const cards = visibleRows.map(row => `<div class="mini-card">${cardContent(columns, row)}</div>`).join('');
  const expandButton = folded
    ? `<button type="button" class="table-expand-btn" data-table-expand="${tableId}">Show ${rows.length - foldAt} more</button>`
    : '';
  setTimeout(() => {
    document.querySelectorAll(`th[data-table="${tableId}"]`).forEach(th => {
      th.onclick = () => {
        const id = th.dataset.table;
        const key = th.dataset.key;
        const current = state.sort[id] || {};
        state.sort[id] = { key, dir: current.key === key ? -current.dir : -1 };
        render();
      };
    });
    const expandBtn = document.querySelector(`[data-table-expand="${tableId}"]`);
    if (expandBtn) expandBtn.onclick = () => { state.tableExpanded[tableId] = true; render(); };
  }, 0);
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div><div class="cards compact-cards">${cards}</div>${expandButton}`;
}

function format(column, value) {
  if (column.type === 'pct') return `<span class="good">${pct(value)}</span>`;
  if (column.type === 'num') return Number(value || 0).toLocaleString();
  if (column.type === 'num1') return Number(value || 0).toFixed(1);
  if (column.type === 'odds') return oddsFmt(value);
  return escapeHtml(value ?? '');
}

function cardContent(columns, row) {
  const titleKey = columns.find(c => c.primary)?.key || columns[1]?.key || columns[0].key;
  const rank = row.rank ? `#${row.rank}` : '';
  const preferred = ['picks', 'success', 'avgOdds', 'confidence', 'streak', 'wins', 'losses'];
  const eligible = columns.filter(col => !col.primary && col.key !== 'rank');
  const preferredMatches = preferred
    .map(key => eligible.find(col => col.key === key))
    .filter(Boolean);
  // Tables whose columns aren't in the preferred list (e.g. Recent picks:
  // bet/betType/sport/odds/result) previously showed nothing on mobile
  // beyond the title and rank - fall back to the table's own column order.
  // Tables whose columns aren't in the preferred list (e.g. Recent picks:
  // bet/betType/sport/odds/result) previously showed nothing on mobile
  // beyond the title and rank - fall back to the table's own columns,
  // prioritising the fields most worth seeing at a glance on a small card.
  const mobilePriority = ['result', 'odds', 'sport', 'bet', 'betType', 'year'];
  const fallback = eligible.slice().sort((a, b) => {
    const ai = mobilePriority.indexOf(a.key);
    const bi = mobilePriority.indexOf(b.key);
    if (ai === -1 && bi === -1) return 0;
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
  const visible = (preferredMatches.length ? preferredMatches : fallback).slice(0, 4);
  const stats = visible.map(col => `<div><span class="muted">${col.label}</span><strong>${format(col, row[col.key], row)}</strong></div>`).join('');
  return `<div class="mini-title"><span>${escapeHtml(row[titleKey])}</span><span>${rank}</span></div><div class="mini-stats">${stats}</div>`;
}

function rank(rows) {
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}

function seasonStart(year) {
  const text = clean(year);
  const match = text.match(/(\d{2,4})\s*\/\s*(\d{2,4})/);
  if (!match) return -1;
  let start = Number(match[1]);
  if (start < 100) start += 2000;
  return start;
}

function normalisedSeason(year) {
  const start = seasonStart(year);
  if (start < 0) return clean(year);
  return `${start}/${String(start + 1).slice(-2)}`;
}

function seasonEqual(a, b) {
  return normalisedSeason(a) === normalisedSeason(b);
}

function currentYear(data) {
  const seasons = uniq(data.map(r => normalisedSeason(r.year))).filter(Boolean);
  return seasons.sort((a, b) => seasonStart(a) - seasonStart(b)).pop() || '';
}

// ---------- Date helpers (Sheet dates are DD/MM/YYYY - not safe to rely on
// the browser's ambiguous Date.parse for these) ----------

function parseDMY(str) {
  const s = clean(str);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function fmtMoney(n) {
  const v = Number.isFinite(n) ? n : 0;
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`;
}

// ---------- Season-to-date comparison (this season vs the same elapsed
// window last season, not a straight calendar-quarter match) ----------

function seasonList() {
  return uniq(state.raw.map(r => normalisedSeason(r.year))).filter(Boolean).sort((a, b) => seasonStart(a) - seasonStart(b));
}

function previousSeasonOf(season) {
  const seasons = seasonList();
  const idx = seasons.indexOf(season);
  return idx > 0 ? seasons[idx - 1] : null;
}

function roundDatesSorted(rows) {
  const map = new Map();
  rows.forEach(r => {
    if (!r.win && !r.loss) return; // not resulted yet - round isn't complete
    const parsed = parseDMY(r.date);
    if (parsed && !map.has(r.date)) map.set(r.date, parsed);
  });
  return [...map.entries()].sort((a, b) => a[1] - b[1]).map(([raw]) => raw);
}

function seasonToDateComparison(currentSeason) {
  const current = state.raw.filter(r => seasonEqual(r.year, currentSeason));
  const currentRoundDates = roundDatesSorted(current);
  const roundCount = currentRoundDates.length;
  const prevSeason = previousSeasonOf(currentSeason);
  if (!prevSeason) return { current, previous: null, roundCount };
  const prevAll = state.raw.filter(r => seasonEqual(r.year, prevSeason));
  const previousRoundDates = roundDatesSorted(prevAll);
  if (!roundCount || !previousRoundDates.length) return { current, previous: null, roundCount };
  // Compare the same number of completed rounds (distinct dates), not elapsed
  // calendar time - season starts, byes etc. don't line up year to year.
  const matchedDates = new Set(previousRoundDates.slice(0, roundCount));
  const previous = prevAll.filter(r => matchedDates.has(r.date));
  return { current, previous, roundCount };
}

function seasonMetrics(rows) {
  const wins = rows.filter(r => r.win);
  const losses = rows.filter(r => r.loss);
  const successRate = (wins.length + losses.length) ? wins.length / (wins.length + losses.length) : 0;
  const winnings = rows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
  const avgWinOdds = wins.length ? wins.reduce((s, r) => s + (r.odds || 0), 0) / wins.length : 0;
  const winningMMs = [...computeTeamMM(rows).values()].filter(e => e.successful).length;
  return { winCount: wins.length, successRate, winnings, avgWinOdds, winningMMs };
}

function extremeOddsPick(rows, wantWin) {
  const pool = rows.filter(r => (wantWin ? r.win : r.loss) && Number.isFinite(r.odds));
  if (!pool.length) return null;
  return pool.reduce((best, r) => (!best || (wantWin ? r.odds > best.odds : r.odds < best.odds)) ? r : best, null);
}

function topSuccessRateTile(rows) {
  const aggRows = aggregate(rows, 'member').filter(x => x.picks > 0);
  if (!aggRows.length) return { names: '-', detail: '' };
  const maxSuccess = Math.max(...aggRows.map(x => x.success));
  const tied = aggRows.filter(x => Math.abs(x.success - maxSuccess) < 1e-9);
  const order = presidentialRace(rows).map(r => r.name);
  tied.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const sameSample = tied.every(x => x.wins === tied[0].wins && x.picks === tied[0].picks);
  const names = tied.map(x => x.name).join(', ');
  const detail = sameSample
    ? `${tied[0].wins} from ${tied[0].picks}`
    : tied.map(x => `${x.name} ${x.wins}/${x.picks}`).join(' \u00b7 ');
  return { names, detail };
}

// ---------- Teams competition (Team One-Four, agreed at AGM) ----------

function teamOf(member) {
  return TEAM_MAP[member] || null;
}

function teamStats(rows) {
  const winnings = new Map(TEAM_ORDER.map(t => [t, 0]));
  rows.forEach(r => {
    const team = teamOf(r.member);
    if (!team) return;
    winnings.set(team, winnings.get(team) + (r.mmReturn || 0));
  });
  const teamMM = computeTeamMM(rows);
  const dropped = new Map(TEAM_ORDER.map(t => [t, 0]));
  const won = new Map(TEAM_ORDER.map(t => [t, 0]));
  teamMM.forEach(entry => {
    dropped.set(entry.team, dropped.get(entry.team) + 1);
    if (entry.successful) won.set(entry.team, won.get(entry.team) + 1);
  });
  return TEAM_ORDER.map(name => {
    const members = Object.keys(TEAM_MAP).filter(m => TEAM_MAP[m] === name);
    return {
      name,
      members,
      winnings: winnings.get(name),
      mmDropped: dropped.get(name),
      mmWon: won.get(name),
      successRate: dropped.get(name) ? won.get(name) / dropped.get(name) : null,
    };
  });
}

function currentQuarterRange(today = new Date()) {
  const q = Math.floor(today.getUTCMonth() / 3);
  const start = new Date(Date.UTC(today.getUTCFullYear(), q * 3, 1));
  const end = new Date(Date.UTC(today.getUTCFullYear(), q * 3 + 3, 0));
  return { start, end };
}

function currentQuarterLabel(today = new Date()) {
  const { start, end } = currentQuarterRange(today);
  const fmt = d => d.toLocaleDateString('en-NZ', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return `${fmt(start)} \u2013 ${fmt(end)}`;
}

function teamQuarterForm(today = new Date()) {
  const { start, end } = currentQuarterRange(today);
  const cy = currentYear(state.raw);
  const rows = state.raw.filter(r => {
    if (!seasonEqual(r.year, cy)) return false;
    const d = parseDMY(r.date);
    return d && d >= start && d <= end;
  });
  return teamStats(rows);
}

// ---------- Dashboard tiles (12, grouped: wins & losses / money & people /
// odds - AGM-agreed layout, Aug 2026) ----------

function dashboardTiles(current, previous, roundCount) {
  const cur = seasonMetrics(current);
  const prev = previous ? seasonMetrics(previous) : null;
  const kills = memberFieldLeaderboard(current, 'mmKiller');
  const topSuccess = topSuccessRateTile(current);
  const highOdds = extremeOddsPick(current, true);
  const lowOdds = extremeOddsPick(current, false);

  const tile = (cls, label, value, hint) =>
    `<div class="tile ${cls}"><div class="tile-label">${escapeHtml(label)}</div><div class="tile-value">${value}</div>${hint ? `<div class="tile-hint">${hint}</div>` : ''}</div>`;

  const roundLabel = `after ${roundCount} round${roundCount === 1 ? '' : 's'} last year`;
  const vsLastYear = (fmt, curVal, prevVal) => prev ? `vs ${fmt(prevVal)} ${roundLabel}` : '';

  const winsLosses = [
    tile('tile-teal', 'Success rate', pct(cur.successRate), vsLastYear(pct, cur.successRate, prev?.successRate)),
    tile('tile-teal', 'Successful picks', cur.winCount.toLocaleString(), vsLastYear(v => v.toLocaleString(), cur.winCount, prev?.winCount)),
    tile('tile-teal', 'Winning MMs YTD', cur.winningMMs.toLocaleString(), vsLastYear(v => v.toLocaleString(), cur.winningMMs, prev?.winningMMs)),
  ].join('');

  const moneyPeople = [
    tile('tile-coral', 'Winnings to date', fmtMoney(cur.winnings), vsLastYear(fmtMoney, cur.winnings, prev?.winnings)),
    tile('tile-coral', 'Highest success rate', escapeHtml(topSuccess.names), escapeHtml(topSuccess.detail)),
    tile('tile-coral', 'Most MM kills', kills.count ? escapeHtml(kills.members.join(', ')) : '-', kills.count ? `${kills.count} MM Kill${kills.count === 1 ? '' : 's'}` : ''),
  ].join('');

  const odds = [
    tile('tile-purple', 'Avg winning odds', fmtMoney(cur.avgWinOdds), vsLastYear(fmtMoney, cur.avgWinOdds, prev?.avgWinOdds)),
    tile('tile-purple', 'Highest winning odds', highOdds ? fmtMoney(highOdds.odds) : '-', highOdds ? `${escapeHtml(highOdds.member)} \u00b7 ${escapeHtml(highOdds.name)}` : ''),
    tile('tile-purple', 'Lowest losing odds', lowOdds ? fmtMoney(lowOdds.odds) : '-', lowOdds ? `${escapeHtml(lowOdds.member)} \u00b7 ${escapeHtml(lowOdds.name)}` : ''),
  ].join('');

  return `<div class="tile-group-label">Wins &amp; losses</div><div class="tile-row">${winsLosses}</div>
<div class="tile-group-label">Money &amp; people</div><div class="tile-row">${moneyPeople}</div>
<div class="tile-group-label">Odds</div><div class="tile-row">${odds}</div>`;
}

// Generic sortable mini-table, matching the same click-to-sort behavior as
// the main table() function elsewhere. columns: [{ key, label, numeric,
// sortable (default true), render(row) => '<td>...</td>' }]. Sorting
// operates on the raw column value (col.key on each row), not the
// rendered HTML, so numeric columns sort numerically even when the cell
// itself shows formatted text.
// Renders a table grouped by team (Team One's members, then Team Two's,
// etc.) when no sort is active - the useful default for a syndicate built
// around 4 teams of 3. The moment any column header is clicked, this
// falls back entirely to the normal flat sortableMiniTable, producing a
// genuine ranking across all 12 members with no team distinctions - the
// same behaviour every other sortable table in the Hub already has, not
// a sort-within-teams. Column headers stay clickable in the grouped view
// too, so clicking one from there is what triggers that switch.
function teamGroupedMiniTable(tableId, rows, columns) {
  const sort = state.sort[tableId] || {};
  if (sort.key) return sortableMiniTable(tableId, rows, columns);

  const rowsByMember = {};
  rows.forEach(r => { rowsByMember[r.member] = r; });
  const teamOrder = ['Team One', 'Team Two', 'Team Three', 'Team Four'];
  const teams = teamOrder.map(team => ({
    team,
    members: Object.keys(TEAM_MAP).filter(m => TEAM_MAP[m] === team).sort(),
  }));

  const head = columns.map(col => {
    const numClass = col.numeric ? ' class="num"' : '';
    if (col.sortable === false) return `<th${numClass}>${escapeHtml(col.label)}</th>`;
    return `<th${numClass} data-mini-table="${tableId}" data-key="${col.key}">${escapeHtml(col.label)}</th>`;
  }).join('');
  const body = teams.map(t => {
    const header = `<tr class="mini-table-team-header"><td colspan="${columns.length}">${escapeHtml(t.team)}</td></tr>`;
    const memberRows = t.members.map(code => {
      const row = rowsByMember[code];
      return row ? `<tr class="${row.rowClass || ''}">${columns.map(col => col.render(row)).join('')}</tr>` : '';
    }).join('');
    return header + memberRows;
  }).join('');
  setTimeout(() => {
    document.querySelectorAll(`th[data-mini-table="${tableId}"]`).forEach(th => {
      th.onclick = () => {
        const key = th.dataset.key;
        const current = state.sort[tableId] || {};
        state.sort[tableId] = { key, dir: current.key === key ? -current.dir : -1 };
        render();
      };
    });
  }, 0);
  return `<table class="mini-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function sortableMiniTable(tableId, rows, columns) {
  const sort = state.sort[tableId] || {};
  const sortedRows = sort.key ? rows.slice().sort((a, b) => {
    const av = a[sort.key], bv = b[sort.key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * sort.dir;
    return String(av).localeCompare(String(bv)) * sort.dir;
  }) : rows;
  const head = columns.map(col => {
    const numClass = col.numeric ? ' class="num"' : '';
    if (col.sortable === false) return `<th${numClass}>${escapeHtml(col.label)}</th>`;
    const marker = sort.key === col.key ? (sort.dir === -1 ? ' \u2193' : ' \u2191') : '';
    return `<th${numClass} data-mini-table="${tableId}" data-key="${col.key}">${escapeHtml(col.label)}${marker}</th>`;
  }).join('');
  const body = sortedRows.map(row => `<tr class="${row.rowClass || ''}">${columns.map(col => col.render(row)).join('')}</tr>`).join('');
  setTimeout(() => {
    document.querySelectorAll(`th[data-mini-table="${tableId}"]`).forEach(th => {
      th.onclick = () => {
        const key = th.dataset.key;
        const current = state.sort[tableId] || {};
        state.sort[tableId] = { key, dir: current.key === key ? -current.dir : -1 };
        render();
      };
    });
  }, 0);
  return `<table class="mini-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function presidentialTeamsSection(currentSeasonRows) {
  // Team column (Nov 2026): attached here rather than inside
  // presidentialRace() so the scoring function stays untouched. Reads
  // TEAM_MAP, so it follows the AGM reshuffle with no extra upkeep.
  const presidentialRows = presidentialRace(currentSeasonRows).map(r => ({ ...r, team: TEAM_MAP[r.name] || '' }));
  const presTable = sortableMiniTable('presRace', presidentialRows, [
    { key: 'rank', label: 'Rank', render: r => `<td>${r.rank}</td>` },
    { key: 'name', label: 'Member', render: r => `<td>${escapeHtml(r.name)}${r.title ? ` <span class="muted small">(${escapeHtml(r.title)})</span>` : ''}${r.needsCoinFlip ? ' <span class="muted small" title="Tied on every tiebreaker - needs a coin flip / wheel spin to resolve">\u00b9</span>' : ''}</td>` },
    { key: 'team', label: 'Team', render: r => `<td>${escapeHtml(r.team || '\u2013')}</td>` },
    { key: 'points', label: 'Pts', numeric: true, render: r => `<td class="num">${r.points.toFixed(1)}</td>` },
  ]);

  const teams = teamStats(currentSeasonRows);
  const teamTable = sortableMiniTable('teamsCompetition', teams, [
    { key: 'name', label: 'Team', render: t => `<td>${escapeHtml(t.name)}</td>` },
    { key: 'membersLabel', label: 'Members', sortable: false, render: t => `<td>${t.members.map((m, i) => i === 0 ? `${escapeHtml(m)}*` : escapeHtml(m)).join(', ')}</td>` },
    { key: 'mmWon', label: 'MM Wins', numeric: true, render: t => `<td class="num">${t.mmWon}</td>` },
    { key: 'winnings', label: 'Win $', numeric: true, render: t => `<td class="num">${fmtMoney(t.winnings)}</td>` },
    { key: 'successRate', label: 'Succ.%', numeric: true, render: t => `<td class="num">${t.successRate === null ? '\u2013' : pct(t.successRate)}</td>` },
  ]);

  return `<section class="two standings-row">
    <div class="panel standings-panel"><h3>Presidential race <span class="info-toggle" onclick="this.closest('h3').parentElement.querySelector('.info-detail').classList.toggle('expanded')" title="Scoring formula">&#9432;</span></h3><p class="muted small info-detail">Current season only. 0.5/win, -1/loss, +1.5 for a successful 3-pick MM, +/-3 for a $2+ win or loss.</p>${celebrationMirrorHtml(MIRROR.odds, true)}<div class="mini-table-wrap">${presTable}</div>${presidentialRows.some(r => r.needsCoinFlip) ? '<p class="muted small">\u00b9 Tied on every tiebreaker - needs a coin flip / wheel spin to resolve.</p>' : ''}</div>
    <div class="standings-col">
      <div class="panel standings-panel"><h3>Teams competition</h3>${celebrationMirrorHtml(MIRROR.teams, true)}<div class="mini-table-wrap">${teamTable}</div><p class="muted small">* captain</p></div>
      ${teamQuarterFormPanel()}
    </div>
  </section>`;
}

function teamQuarterFormPanel() {
  const teams = teamQuarterForm();
  const withData = teams.filter(t => t.mmDropped > 0);
  const ranked = withData.slice().sort((a, b) => b.winnings - a.winnings);
  const bestName = ranked[0]?.name;
  const worstName = ranked.length > 1 ? ranked[ranked.length - 1]?.name : null;
  const rowsWithClass = teams.map(t => ({
    ...t,
    rowClass: withData.length > 1 && t.name === bestName ? 'row-best' : withData.length > 1 && t.name === worstName ? 'row-worst' : '',
  }));
  const table = sortableMiniTable('teamFormQuarter', rowsWithClass, [
    { key: 'name', label: 'Team', render: t => `<td>${escapeHtml(t.name)}</td>` },
    { key: 'mmWon', label: 'MM Wins', numeric: true, render: t => `<td class="num">${t.mmWon}</td>` },
    { key: 'winnings', label: 'Win $', numeric: true, render: t => `<td class="num">${fmtMoney(t.winnings)}</td>` },
    { key: 'successRate', label: 'Succ.%', numeric: true, render: t => `<td class="num">${t.successRate === null ? '\u2013' : pct(t.successRate)}</td>` },
  ]);
  return `<div class="panel standings-panel form-panel"><h3>Team form this quarter</h3><p class="muted small">${escapeHtml(currentQuarterLabel())} \u00b7 all four teams compared over the same window</p><div class="mini-table-wrap">${table}</div>${bestName && worstName ? `<p class="muted small">Best \u00b7 <span class="good">${escapeHtml(bestName)}</span>&nbsp;&nbsp;Worst \u00b7 <span class="bad">${escapeHtml(worstName)}</span></p>` : ''}</div>`;
}

// ---------- "Insights this year" strip (top sport / bet option / pick
// option, weighted by a minimum-picks confidence floor) ----------

function yearInsightStrip(currentSeasonRows) {
  const MIN_PICKS = 5;
  // Ranked by Wilson lower bound, not raw success rate - "weighted towards
  // more picks" per the brief, so a 1-from-1 record doesn't outrank a
  // 9-from-10 record just because its raw percentage happens to be higher.
  const topThreeBy = key => {
    const rows = aggregate(currentSeasonRows, key).filter(x => x.picks >= MIN_PICKS);
    return rows
      .slice()
      .sort((a, b) => wilsonLowerBound(b.wins, b.picks) - wilsonLowerBound(a.wins, a.picks))
      .slice(0, 3);
  };
  const topPicks = topThreeBy('name');
  const topBetTypes = topThreeBy('betTypeGroup');
  const topSports = topThreeBy('group');

  const flipTile = (colorClass, label, ranked) => {
    if (!ranked.length) {
      return `<div class="flip-tile"><div class="flip-inner"><div class="flip-face flip-front ${colorClass}"><p class="tile-label">${escapeHtml(label)}</p><p class="tile-hint">Not enough data yet (min ${MIN_PICKS} picks)</p></div></div></div>`;
    }
    const top = ranked[0];
    const backList = ranked.map((item, i) => `<div class="flip-option"><p class="flip-option-header"><span>${i + 1}. ${escapeHtml(item.name)}</span><span class="flip-rating">${pct(item.success)}</span></p><p class="flip-rationale">${item.wins} from ${item.picks}</p></div>`).join('');
    return `<div class="flip-tile">
      <div class="flip-inner">
        <div class="flip-face flip-front ${colorClass}">
          <p class="tile-label">${escapeHtml(label)}</p>
          <p class="tile-value">${escapeHtml(top.name)}</p>
          <p class="tile-hint">${top.wins} from ${top.picks}</p>
        </div>
        <div class="flip-face flip-back ${colorClass}">
          <div class="flip-options-list">${backList}</div>
        </div>
      </div>
    </div>`;
  };

  setTimeout(bindFlipTiles, 0);

  return `<div class="panel"><h3>Insights this year</h3><div class="flip-tile-grid" style="grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));">
    ${flipTile('sport-football', 'Top pick option', topPicks)}
    ${flipTile('sport-league', 'Top bet option', topBetTypes)}
    ${flipTile('sport-union', 'Top sport', topSports)}
  </div></div>`;
}

function render() {
  const page = state.page;
  const app = $('app');
  const data = page === 'search' ? filtered() : state.raw;
  if (page === 'dashboard') app.innerHTML = dashboard(data);
  if (page === 'stats') app.innerHTML = statsPage(data);
  if (page === 'records') app.innerHTML = records(data);
  if (page === 'search') app.innerHTML = search(data);
  if (page === 'pickassistant') app.innerHTML = pickAssistant(data);
  if (page === 'droppick') app.innerHTML = dropAPickPage(data);
  if (page === 'results') app.innerHTML = resultsPage();
  if (page === 'fineack') app.innerHTML = fineAckPage();
  if (page === 'agmreport') app.innerHTML = agmReportPage();
  setTimeout(applyPhoneLayout, 0);
}

function dashboard(data) {
  const cy = currentYear(state.raw);
  const { current: currentSeasonRows, previous: previousSeasonToDateRows, roundCount } = seasonToDateComparison(cy);
  // President is a fixed role held for the whole syndicate year, decided
  // separately from (and unrelated to) Presidential Race standing - it is
  // NOT "whoever's leading the race right now". Reuses the same static
  // PRESIDENTS_DIAL_DATA already hardcoded for the Records page dial, so
  // there is only one place to update once a year, not two.
  const currentTermInfo = PRESIDENTS_DIAL_DATA.find(d => d.term === cy);
  const currentPresident = currentTermInfo && currentTermInfo.president !== 'N/A' ? currentTermInfo.president : '';
  const seasonHeading = `<p class="dashboard-season-heading">${escapeHtml(cy || 'Current season')}${currentPresident ? ` | President: ${escapeHtml(currentPresident)}` : ''}</p>`;
  const pageHeader = `<div class="page-header"><h1>Dashboard</h1></div>`;
  const recent = data.slice().sort(comparePickOrder).slice(-12).reverse().map((r, i) => ({
    rank: i + 1, name: r.member, bet: r.name, betType: r.betType, sport: r.sport, odds: r.odds, result: r.result, year: r.year
  }));
  setTimeout(() => { const b = document.getElementById('agmBanner'); if (b) b.onclick = openAgmReport; }, 0);
  return `${pageHeader}${agmBannerHtml()}${celebrationsHtml(state.raw)}${seasonHeading}
${dashboardTiles(currentSeasonRows, previousSeasonToDateRows, roundCount)}
${presidentialTeamsSection(currentSeasonRows)}
${streaksAndFactsSection(state.raw)}
${yearInsightStrip(currentSeasonRows)}
${financialTilesStrip(data, previousSeasonToDateRows)}
<div class="panel"><h2>Recent picks</h2>${table(recent, 'recentPicks', [
    { key: 'rank', label: '#', type: 'num' },
    { key: 'name', label: 'Member', primary: true },
    { key: 'bet', label: 'Bet' },
    { key: 'betType', label: 'Bet type' },
    { key: 'sport', label: 'Sport' },
    { key: 'odds', label: 'Odds', type: 'odds' },
    { key: 'result', label: 'Result' },
  ])}</div>`;
}

function statsBallSelector() {
  return `<div class="page-header"><h1>Stats</h1></div>
  <div class="stats-ball-page">
    <p class="stats-ball-prompt">What are you interested in?</p>
    <svg id="statsBall" viewBox="0 0 300 180" class="stats-ball-svg">
      <path data-stats-tab="members" d="M150,90 L150,15 A145,75 0 0 1 295,90 Z" fill="#8a5a34"></path>
      <path data-stats-tab="sports" d="M150,90 L295,90 A145,75 0 0 1 150,165 Z" fill="#7c4f2c"></path>
      <path data-stats-tab="bettypes" d="M150,90 L150,165 A145,75 0 0 1 5,90 Z" fill="#8a5a34"></path>
      <path data-stats-tab="odds" d="M150,90 L5,90 A145,75 0 0 1 150,15 Z" fill="#7c4f2c"></path>
      <path d="M150,15 Q170,90 150,165" fill="none" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></path>
      <path d="M5,90 Q150,72 295,90" fill="none" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></path>
      <path d="M5,90 Q150,108 295,90" fill="none" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></path>
      <line x1="146" y1="55" x2="154" y2="53" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></line>
      <line x1="146" y1="65" x2="154" y2="63" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></line>
      <line x1="146" y1="75" x2="154" y2="73" stroke="#f4ede0" stroke-width="2" style="pointer-events:none;"></line>
      <line x1="147" y1="60" x2="147" y2="68" stroke="#f4ede0" stroke-width="1.5" style="pointer-events:none;"></line>
      <path d="M150,78 L152.4,85.2 L160,85.2 L153.8,89.8 L156.2,97 L150,92.4 L143.8,97 L146.2,89.8 L140,85.2 L147.6,85.2 Z" fill="#f4ede0" style="pointer-events:none;"></path>
      <text x="215" y="50" text-anchor="middle" class="stats-ball-label">Members</text>
      <text x="215" y="130" text-anchor="middle" class="stats-ball-label">Sports</text>
      <text x="85" y="130" text-anchor="middle" class="stats-ball-label">Bet types</text>
      <text x="85" y="50" text-anchor="middle" class="stats-ball-label">Odds</text>
    </svg>
    <button type="button" class="stats-ball-extra" data-stats-tab="trends">Trends - how we're tracking</button>
  </div>`;
}

function statsPage(data) {
  const tabs = [
    { key: 'members', label: 'Members' },
    { key: 'sports', label: 'Sports' },
    { key: 'bettypes', label: 'Bet types' },
    { key: 'odds', label: 'Odds' },
    { key: 'trends', label: 'Trends' },
    { key: 'reference', label: 'Reference' },
  ];
  if (!state.statsTab) {
    setTimeout(() => {
      document.querySelectorAll('#statsBall path[data-stats-tab], .stats-ball-extra[data-stats-tab]').forEach(p => {
        p.onclick = () => {
          state.statsTab = p.dataset.statsTab;
          render();
        };
      });
    }, 0);
    return statsBallSelector();
  }
  const active = state.statsTab;
  const nav = tabs.map(t =>
    `<button class="stats-tab${t.key === active ? ' active' : ''}" data-stats-tab="${t.key}">${t.label}</button>`
  ).join('');
  const content = active === 'members' ? members(data)
    : active === 'sports' ? sports(data)
    : active === 'bettypes' ? betTypes(data)
    : active === 'odds' ? odds(data)
    : active === 'trends' ? trendsPage(data)
    : statsReference();
  setTimeout(() => {
    document.querySelectorAll('.stats-tab').forEach(btn => {
      btn.onclick = () => {
        state.statsTab = btn.dataset.statsTab;
        render();
      };
    });
  }, 0);
  return `<div class="page-header"><h1>Stats</h1></div><div class="stats-subnav">${nav}</div>${content}`;
}

// Reference tab - a plain "how to read this page" explanation for things
// that are otherwise invisible logic: sport groupings (Super Rugby/Rugby
// Union split, Rugby League folding in NRL/Super League), the confidence
// tiers, that every percentage on Stats only counts resulted picks, and
// what "season" vs "career" figures actually mean. Nothing here is
// computed from data - it's static explanatory text, kept as its own
// function purely so statsPage's tab-routing ternary stays readable.
function statsReference() {
  const entries = [
    {
      label: 'Sport groupings',
      body: 'Some competitions are grouped together for display purposes on this page - the underlying pick data is never changed, only how it\u2019s summarised here. Super Rugby covers every historical format (the original name, Aotearoa, Australia, South Africa, Transtasman, and the current Pacific competition), shown separately from the broader Rugby Union group, which still includes NPC and Six Nations. Rugby League similarly folds in NRL and Super League.',
    },
    {
      label: 'Confidence',
      body: 'Every stat carries a confidence label based on how many picks it\u2019s built from: High (50+ picks), Moderate (20+), or Low (fewer than 20). A small sample can look impressive or poor purely by chance - treat Low-confidence figures as early signal, not a settled trend.',
    },
    {
      label: 'Resulted picks only',
      body: 'Every percentage and win/loss count here only includes picks that have actually resulted (won or lost). A pending pick doesn\u2019t count toward or against anyone until it\u2019s settled.',
    },
    {
      label: 'Season vs. career',
      body: 'Figures labelled with a specific season (e.g. "2026/27") cover just that season\u2019s picks. "Career" or "all-time" figures span a member\u2019s full history with the syndicate.',
    },
  ];
  const rows = entries.map(e => `
    <p class="stats-reference-label">${escapeHtml(e.label)}</p>
    <p class="stats-reference-body">${escapeHtml(e.body)}</p>
  `).join('');
  return `<div class="panel">${rows}</div>`;
}

function members(data) {
  const selected = state.selectedMember;
  if (selected) return memberIntelligence(selected, data);
  bindMemberPicker();
  const rows = rank(sortRows(enrichMembers(aggregate(data, 'member'), data).filter(x => x.picks >= 1), 'membersPage'));
  return `${memberPickerHtml()}<div class="panel"><h2>All members</h2>${celebrationMirrorHtml(MIRROR.members)}${table(rows, 'membersPage', memberCols())}</div>`;
}


// Per-member best/worst YEAR for MM Killers (fewest/most times named as
// the MM Killer in a single season) - distinct from the Records page's
// syndicate-wide leaderboard versions (memberFieldLeaderboard etc.),
// which find who leads across ALL members; this is scoped to one
// member's own season-by-season history. "Best" means fewest, since
// being named MM Killer isn't something to rack up. Every season the
// member was actually active counts, even a clean 0-kill season, so
// this isn't just picking the biggest number among seasons where a kill
// happened to occur.
function memberMMKillYearRecord(allData, member, wantBest) {
  const activeSeasons = new Set();
  allData.forEach(r => { if (r.member === member) activeSeasons.add(normalisedSeason(r.year)); });
  if (!activeSeasons.size) return null;
  const counts = {};
  activeSeasons.forEach(s => { counts[s] = 0; });
  allData.forEach(r => {
    if (r.mmKiller === member) {
      const s = normalisedSeason(r.year);
      if (Object.prototype.hasOwnProperty.call(counts, s)) counts[s] += 1;
    }
  });
  const entries = Object.entries(counts);
  const target = wantBest ? Math.min(...entries.map(([, c]) => c)) : Math.max(...entries.map(([, c]) => c));
  const tied = entries.filter(([, c]) => c === target).sort((a, b) => seasonStart(b[0]) - seasonStart(a[0]));
  return { season: tied[0][0], count: target };
}

// Balanced, plain-language 4-part summary: longevity, risk appetite,
// betting aptitude, overall contribution. Deliberately built from
// season/career-level figures rather than day-to-day numbers, so it
// naturally reads like a monthly snapshot without needing any actual
// snapshot/caching mechanism - it's computed fresh every visit, but the
// underlying inputs just don't move week to week. Tone is genuinely
// balanced, not positively spun: a quieter patch is stated plainly
// alongside the long-term number, never dressed up with a forced silver
// lining - the member's real numbers sit right next to this panel
// anyway, so overselling would just look hollow.
function memberNarrativeSnapshot(member, allMemberRows, careerAll, currentSeason, active, allData) {
  const seasons = uniq(allMemberRows.map(r => normalisedSeason(r.year))).filter(Boolean).sort((a, b) => seasonStart(a) - seasonStart(b));
  const firstSeason = seasons[0];
  const earliestSyndicateSeason = uniq(allData.map(r => normalisedSeason(r.year))).filter(Boolean).sort((a, b) => seasonStart(a) - seasonStart(b))[0];

  let longevity;
  if (!firstSeason) {
    longevity = `No resulted picks recorded yet.`;
  } else if (firstSeason === earliestSyndicateSeason) {
    longevity = `A founding-era member of the syndicate, involved since the very first season (${firstSeason}).`;
  } else if (seasons.length >= 5) {
    longevity = `One of the syndicate's longest-standing members, active since ${firstSeason}.`;
  } else if (seasons.length >= 2) {
    longevity = `An established member, active since ${firstSeason}.`;
  } else {
    longevity = `Joined the syndicate this season and still building a pick history.`;
  }

  // Compared against the whole syndicate's own average odds (all
  // resulted picks, every member), not just described in isolation -
  // "averaging 1.64" means very little on its own without knowing
  // whether that's cautious or bold relative to everyone else.
  const oddsRowsAll = allData.filter(r => Number.isFinite(r.odds) && (r.win || r.loss));
  const syndicateAvgOdds = oddsRowsAll.length ? oddsRowsAll.reduce((sum, r) => sum + r.odds, 0) / oddsRowsAll.length : null;
  const oddsComparison = syndicateAvgOdds ? ` (syndicate average: ${oddsFmt(syndicateAvgOdds)})` : '';

  let risk;
  if (!careerAll.picks) {
    risk = `Too early to characterise a clear betting style yet.`;
  } else if (careerAll.avgOdds < 1.4) {
    risk = `Favours safer, shorter-odds picks over bigger swings, averaging ${oddsFmt(careerAll.avgOdds)}${oddsComparison}.`;
  } else if (careerAll.avgOdds < 1.9) {
    risk = `Takes a balanced approach to odds, averaging ${oddsFmt(careerAll.avgOdds)}${oddsComparison}.`;
  } else {
    risk = `Comfortable taking on longer odds when the value looks right, averaging ${oddsFmt(careerAll.avgOdds)}${oddsComparison}.`;
  }

  // Most successful specific pick+bet-type combo (comboCandidates, the
  // same matching logic Pick Assistant uses) was dropped from here on
  // trimming this back to 5 sentences - it overlapped conceptually with
  // the best-sport/bet-type/odds sentence below (a specific instance of
  // the same "what you're good at" idea), which was the more natural of
  // the two to keep since it was explicitly asked for.

  let aptitude;
  if (!careerAll.picks) {
    aptitude = `No resulted picks yet, so career figures aren't meaningful either way.`;
  } else {
    const tier = confidence(careerAll.picks);
    if (tier === 'Low') {
      aptitude = `Career figures are still taking shape, with ${careerAll.wins} wins from ${careerAll.picks} resulted picks so far.`;
    } else {
      const allResulted = allData.filter(r => r.win || r.loss);
      const syndicateAvg = allResulted.length ? allResulted.filter(r => r.win).length / allResulted.length : 0;
      const diff = careerAll.success - syndicateAvg;
      const comparison = Math.abs(diff) < 0.03
        ? 'close to the syndicate average'
        : diff > 0 ? 'above the syndicate average' : 'below the syndicate average';
      aptitude = `Career success sits at ${pct(careerAll.success)} across a ${tier.toLowerCase()}-confidence sample of ${careerAll.picks.toLocaleString()} picks - ${comparison}.`;
    }
  }

  // Best sport, best bet type, and best odds band - same underlying
  // logic and thresholds Smart Insights used to show as three separate
  // cards on this page (now removed entirely) - combined into ONE
  // sentence rather than two/three separate ones, to keep the whole
  // narrative to 5 sentences total. Resulted picks only (r.win ||
  // r.loss) - aggregate() itself counts every row toward the denominator
  // regardless of whether it's resulted yet, which would otherwise
  // understate the success rate exactly the way recentRecord() used to
  // before that was fixed; filtered out here so this specific
  // calculation doesn't repeat that mistake, even though aggregate()'s
  // other callers elsewhere on Stats still have it. Each of the three
  // clauses is only included if it actually clears its own minimum
  // sample size, so a member with too little data for one or more of
  // them still gets a shorter, honest sentence rather than a forced claim.
  const resultedMemberRows = allMemberRows.filter(r => r.win || r.loss);
  const sportRowsHC = aggregate(resultedMemberRows, 'group').filter(x => x.picks >= 50).sort((a, b) => b.success - a.success || b.picks - a.picks);
  const betTypeRowsHC = aggregate(resultedMemberRows, 'betTypeGroup').filter(x => x.picks >= 50).sort((a, b) => b.success - a.success || b.picks - a.picks);
  const bestSportHC = sportRowsHC[0];
  const bestBetTypeHC = betTypeRowsHC[0];

  const oddsBands = [];
  for (let start = 1.01; start < 2.00; start += 0.10) {
    const lower = Number(start.toFixed(2));
    const upper = Number(Math.min(2.00, start + 0.09).toFixed(2));
    const bandPicks = resultedMemberRows.filter(r => r.odds >= lower && r.odds <= upper);
    if (bandPicks.length >= 10) {
      const success = bandPicks.filter(r => r.win).length / bandPicks.length;
      const implied = bandPicks.reduce((sum, r) => sum + (1 / r.odds), 0) / bandPicks.length;
      oddsBands.push({ label: `${lower.toFixed(2)}-${upper.toFixed(2)}`, picks: bandPicks.length, success, implied, difference: success - implied });
    }
  }
  const twoPlusRows = resultedMemberRows.filter(r => r.odds >= 2);
  if (twoPlusRows.length >= 10) {
    const success = twoPlusRows.filter(r => r.win).length / twoPlusRows.length;
    const implied = twoPlusRows.reduce((sum, r) => sum + (1 / r.odds), 0) / twoPlusRows.length;
    oddsBands.push({ label: '2.00+', picks: twoPlusRows.length, success, implied, difference: success - implied });
  }
  const topOddsBand = oddsBands.sort((a, b) => b.difference - a.difference || b.picks - a.picks)[0];

  const strengthParts = [];
  if (bestSportHC) strengthParts.push(`your best sport is ${bestSportHC.name} (${pct(bestSportHC.success)} from ${bestSportHC.picks.toLocaleString()} picks)`);
  if (bestBetTypeHC) strengthParts.push(`your best bet type is ${bestBetTypeHC.name} (${pct(bestBetTypeHC.success)} from ${bestBetTypeHC.picks.toLocaleString()} picks)`);
  if (topOddsBand) {
    const points = (topOddsBand.difference * 100).toFixed(1);
    strengthParts.push(`your strongest odds band is ${topOddsBand.label} (${points >= 0 ? '+' : ''}${points} points above the market across ${topOddsBand.picks} picks)`);
  }
  let strengths = null;
  if (strengthParts.length) {
    const joined = strengthParts.length > 1
      ? `${strengthParts.slice(0, -1).join(', ')}, and ${strengthParts[strengthParts.length - 1]}`
      : strengthParts[0];
    strengths = `${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
  }

  const team = teamOf(member);
  const currentTermInfo = PRESIDENTS_DIAL_DATA.find(d => d.term === currentSeason);
  const isCurrentPresident = Boolean(currentTermInfo && currentTermInfo.president === fullName(member));
  const pastPresidencies = presidentTermCount(member) - (isCurrentPresident ? 1 : 0);
  let contribution;
  if (isCurrentPresident) {
    contribution = `Currently serving as syndicate President this term.`;
  } else if (pastPresidencies > 0) {
    contribution = `Has previously held the Presidency (${pastPresidencies} term${pastPresidencies === 1 ? '' : 's'})${team ? `, currently part of ${team}'s lineup` : ''}.`;
  } else if (active.count >= 3) {
    contribution = `Currently on a ${active.count}${active.type === 'Win' ? '-win' : '-loss'} run${team ? ` for ${team}` : ''} this season.`;
  } else if (team) {
    contribution = `A contributing member of ${team}'s lineup this season.`;
  } else {
    contribution = `Not currently attached to an active team.`;
  }

  // Exactly 5 sentences when every dimension has enough data - longevity,
  // risk, strengths, aptitude, contribution - fewer when a dimension
  // genuinely doesn't qualify yet (never padded back up to 5 with a weak
  // claim).
  return [longevity, risk, strengths, aptitude, contribution].filter(Boolean);
}

function memberIntelligence(member, data) {
  const allMemberRows = state.raw.filter(r => r.member === member).sort(comparePickOrder);
  const currentSeason = currentYear(state.raw);
  const currentRows = allMemberRows.filter(r => seasonEqual(r.year, currentSeason));
  const filteredRows = data.filter(r => r.member === member).sort(comparePickOrder);
  const profileData = filteredRows.length ? filteredRows : allMemberRows;
  const career = summary(profileData);
  const careerAll = summary(allMemberRows);
  const season = summary(currentRows);
  const active = activeStreak(allMemberRows);
  const last10 = recentRecord(allMemberRows, 10);
  const last20 = recentRecord(allMemberRows, 20);
  const bestWin = longestStreak(allMemberRows, 'Win');
  const bestLoss = longestStreak(allMemberRows, 'Loss');
  const highWin = allMemberRows.filter(r => r.win && Number.isFinite(r.odds)).sort((a, b) => b.odds - a.odds)[0];
  const latest = allMemberRows.slice(-12).reverse().map((r, i) => ({
    rank: i + 1,
    name: r.member,
    bet: r.name,
    betType: r.betType,
    sport: r.sport,
    odds: r.odds,
    result: r.result,
    year: r.year,
  }));
  const bestSports = rank(sortRows(aggregate(profileData, 'group').filter(x => x.picks >= 5), `memberSports-${member}`, 'success').slice(0, 8));
  const betRows = rank(sortRows(aggregate(profileData, 'betTypeGroup').filter(x => x.picks >= 5), `memberBetTypes-${member}`, 'success').slice(0, 8));
  const oddsRows = rank(sortRows(memberOddsBands(profileData), `memberOdds-${member}`, 'success'));
  const worstSports = rank(sortRows(aggregate(profileData, 'group').filter(x => x.picks >= 5), `memberWorstSports-${member}`, 'success').reverse().slice(0, 5));

  // New KPI row data (replaces the old Filtered/Career/Current season/
  // Current streak 4-tile grid - Filtered and Career success were
  // functionally the same figure whenever Search filters weren't active,
  // and Current streak duplicated the Best W/Worst L hint already shown
  // in Member records below).
  const careerWinnings = allMemberRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
  // "Career winnings" previously gave no sense of what span of time it
  // covered or whether it was a big or small number for this syndicate -
  // both addressed here: the earliest season actually included, and
  // where this member ranks against everyone else's career total.
  const memberSeasonsForWinnings = uniq(allMemberRows.map(r => normalisedSeason(r.year))).filter(Boolean).sort((a, b) => seasonStart(a) - seasonStart(b));
  const careerWinningsSince = memberSeasonsForWinnings[0] || null;
  const allMembersCareerWinnings = Object.keys(TEAM_MAP).map(code => ({
    member: code,
    amount: state.raw.filter(r => r.member === code).reduce((sum, r) => sum + (r.mmReturn || 0), 0),
  })).sort((a, b) => b.amount - a.amount);
  const careerWinningsRank = allMembersCareerWinnings.findIndex(r => r.member === member) + 1;
  const mmKillBest = memberMMKillYearRecord(state.raw, member, true);
  const mmKillWorst = memberMMKillYearRecord(state.raw, member, false);
  // Regular-season and Post Season finish tiles were combined into one
  // "Your best/worst season finish" tile - two near-identical flip tiles
  // side by side read as redundant, and Post Season (after the Finals
  // Series) is the more meaningful of the two since it's the actual
  // final placing that counts. FINISH_ORDER_REGULAR is kept defined
  // (just unused here) in case a regular-season-specific view is wanted
  // again later - the data took real effort to transcribe and there's
  // no reason to throw it away along with the tile.
  const finishPost = FINISH_ORDER_POST_SEASON[member] || null;
  const narrative = memberNarrativeSnapshot(member, allMemberRows, careerAll, currentSeason, active, state.raw);

  setTimeout(() => {
    const changeLink = document.querySelector('.change-member-link');
    if (changeLink) {
      changeLink.onclick = (e) => {
        e.preventDefault();
        state.selectedMember = null;
        render();
      };
    }
  }, 0);
  // Flip tiles (MM Killers/finish-order best-vs-worst) need this to
  // actually respond to a tap - every other flip-tile page on the Hub
  // already calls this, this page just never did.
  setTimeout(bindFlipTiles, 0);
  setTimeout(bindMemberTableToggle, 0);

  return `<section class="member-profile">
    <div class="panel profile-hero">
      <div class="profile-hero-left">
        <h2>${escapeHtml(member)}${MEMBER_NICKNAMES[member] ? ` <span class="muted">"${escapeHtml(MEMBER_NICKNAMES[member])}"</span>` : ''}</h2>
        <p class="muted">Full career analysis. <a href="#" class="change-member-link">Not you?</a></p>
      </div>
      <div class="profile-hero-narrative">
        <p class="eyebrow">About You</p>
        ${narrative.map(sentence => `<p>${escapeHtml(sentence)}</p>`).join('')}
      </div>
    </div>

    <section class="member-kpi-row">
      <div class="member-kpi-shield-border"><div class="member-kpi-shield">
        <p class="member-kpi-label">Your ${escapeHtml(currentSeason || 'current season')} win percentage</p>
        <p class="member-kpi-value">${season.picks ? pct(season.success) : '-'}</p>
        <p class="member-kpi-hint">All-time: ${pct(careerAll.success)}</p>
      </div></div>
      <div class="member-kpi-shield-border"><div class="member-kpi-shield">
        <p class="member-kpi-label">Your longest winning streak</p>
        <p class="member-kpi-value">${bestWin}</p>
        <p class="member-kpi-hint">Career-best run</p>
      </div></div>
      <div class="member-kpi-shield-border"><div class="member-kpi-shield">
        <p class="member-kpi-label">Your career winnings</p>
        <p class="member-kpi-value">${fmtMoney(careerWinnings)}</p>
        <p class="member-kpi-hint">${careerWinningsSince ? `Since ${escapeHtml(careerWinningsSince)}` : ''} \u00b7 ${ordinal(careerWinningsRank)} of ${allMembersCareerWinnings.length}</p>
      </div></div>
      <div class="flip-tile member-kpi-flip">
        <div class="flip-inner">
          <div class="flip-face flip-front"><div class="member-kpi-shield-border"><div class="member-kpi-shield">
            <p class="member-kpi-label">Your best year for MM Killers</p>
            <p class="member-kpi-value">${mmKillBest ? mmKillBest.count : '-'}</p>
            <p class="member-kpi-hint">${mmKillBest ? escapeHtml(mmKillBest.season) : ''}</p>
          </div></div></div>
          <div class="flip-face flip-back"><div class="member-kpi-shield-border"><div class="member-kpi-shield">
            <p class="member-kpi-label">Your worst year for MM Killers</p>
            <p class="member-kpi-value">${mmKillWorst ? mmKillWorst.count : '-'}</p>
            <p class="member-kpi-hint">${mmKillWorst ? escapeHtml(mmKillWorst.season) : ''}</p>
          </div></div></div>
        </div>
      </div>
      <div class="flip-tile member-kpi-flip">
        <div class="flip-inner">
          <div class="flip-face flip-front"><div class="member-kpi-shield-border"><div class="member-kpi-shield">
            <span class="member-kpi-info" title="Calculated using placings after the finals series">&#9432;</span>
            <p class="member-kpi-label">Your best season finish</p>
            <p class="member-kpi-value">${finishPost ? ordinal(finishPost.best.position) : '-'}</p>
            <p class="member-kpi-hint">${finishPost ? escapeHtml(finishPost.best.season) : ''}</p>
          </div></div></div>
          <div class="flip-face flip-back"><div class="member-kpi-shield-border"><div class="member-kpi-shield">
            <span class="member-kpi-info" title="Calculated using placings after the finals series">&#9432;</span>
            <p class="member-kpi-label">Your worst season finish</p>
            <p class="member-kpi-value">${finishPost ? ordinal(finishPost.worst.position) : '-'}</p>
            <p class="member-kpi-hint">${finishPost ? escapeHtml(finishPost.worst.season) : ''}</p>
          </div></div></div>
        </div>
      </div>
    </section>

    <section class="two">
      <div class="panel"><h2>Form guide</h2><div class="form-grid">
        ${formCard('Last 5', recentRecord(allMemberRows, 5))}
        ${formCard('Last 10', last10)}
        ${formCard('Last 20', last20)}
      </div></div>
      <div class="panel"><h2>Member records</h2><div class="record-list">
        <div><span>Longest winning streak</span><strong>${bestWin}</strong></div>
        <div><span>Longest losing streak</span><strong>${bestLoss}</strong></div>
        <div><span>Average odds</span><strong>${oddsFmt(career.avgOdds)}</strong></div>
        <div><span>Confidence</span><strong>${confidence(career.picks)}</strong></div>
      </div></div>
    </section>

    <div class="panel">
      <h2>Performance breakdown</h2>
      <div class="member-table-toggle-group">
        <div class="member-table-subnav">
          <button class="member-table-tab active" data-member-table="sports">Best sports</button>
          <button class="member-table-tab" data-member-table="bettypes">Best bet types</button>
          <button class="member-table-tab" data-member-table="odds">Best odds bands</button>
          <button class="member-table-tab" data-member-table="watch">Areas to watch</button>
        </div>
        <div data-member-table-panel="sports">${table(bestSports, `memberSports-${member}`, sportCols('Sport group'))}</div>
        <div data-member-table-panel="bettypes" style="display:none;">${table(betRows, `memberBetTypes-${member}`, sportCols('Bet type group'))}</div>
        <div data-member-table-panel="odds" style="display:none;">${table(oddsRows, `memberOdds-${member}`, sportCols('Odds band'))}</div>
        <div data-member-table-panel="watch" style="display:none;"><p class="muted">Lower success areas with at least five picks in the current view.</p>${table(worstSports, `memberWorstSports-${member}`, sportCols('Sport group'))}</div>
      </div>
    </div>

    <div class="panel"><h2>Latest picks</h2>${table(latest, `memberLatest-${member}`, [
      { key: 'rank', label: '#', type: 'num' },
      { key: 'bet', label: 'Bet', primary: true },
      { key: 'betType', label: 'Bet type' },
      { key: 'sport', label: 'Sport' },
      { key: 'odds', label: 'Odds', type: 'odds' },
      { key: 'result', label: 'Result' },
      { key: 'year', label: 'Year' },
    ])}</div>
  </section>`;
}

function summary(rows) {
  const wins = rows.filter(r => r.win).length;
  const losses = rows.filter(r => r.loss).length;
  const picks = rows.length;
  const oddsRows = rows.filter(r => Number.isFinite(r.odds));
  return {
    picks,
    wins,
    losses,
    success: picks ? wins / picks : 0,
    avgOdds: oddsRows.length ? oddsRows.reduce((sum, r) => sum + r.odds, 0) / oddsRows.length : 0,
  };
}

function recentRecord(rows, n) {
  // Only resulted picks count - a pending pick previously still filled a
  // slot in "last N" (pushing an actually-resulted pick out of the
  // window) and, having no win/loss yet, was silently counted as a LOSS
  // by the "losses: recent.length - wins" line below, dragging the rate
  // down for something that hasn't even happened yet. Same bug class
  // already fixed elsewhere (patternCandidatePool, recencyPattern) but
  // missed here - "Last N" now means the last N RESULTED picks, not the
  // last N picks chronologically regardless of whether they've resolved.
  const recent = rows.filter(r => r.win || r.loss).slice().sort(comparePickOrder).slice(-n);
  const wins = recent.filter(r => r.win).length;
  return {
    picks: recent.length,
    wins,
    losses: recent.length - wins,
    rate: recent.length ? wins / recent.length : 0,
    text: recent.length ? `${wins}/${recent.length}` : '-',
    detail: recent.length ? `${pct(recent.length ? wins / recent.length : 0)} success` : 'No recent picks',
  };
}

function formCard(label, record) {
  return `<div class="form-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(record.text)}</strong><em>${escapeHtml(record.detail || '')}</em></div>`;
}

function longestStreak(rows, type) {
  const target = type === 'Win' ? 'win' : 'loss';
  let best = 0;
  let current = 0;
  rows.slice().sort(comparePickOrder).forEach(row => {
    const hit = target === 'win' ? row.win : row.loss;
    if (hit) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }
  });
  return best;
}

function memberOddsBands(data) {
  return ODDS.map(band => {
    const rows = data.filter(r => r.odds >= band[2] && r.odds <= band[3]);
    const wins = rows.filter(r => r.win).length;
    const oddsRows = rows.filter(r => Number.isFinite(r.odds));
    return {
      name: band[1],
      picks: rows.length,
      wins,
      losses: rows.length - wins,
      success: rows.length ? wins / rows.length : 0,
      avgOdds: oddsRows.length ? oddsRows.reduce((sum, r) => sum + r.odds, 0) / oddsRows.length : 0,
      confidence: confidence(rows.length),
    };
  }).filter(x => x.picks > 0);
}

function sports(data) {
  const min = 10;
  const realPicks = data.filter(isRealPick);
  const groupedRows = rank(sortRows(aggregate(realPicks, 'group').filter(x => x.picks >= min), 'sportsPage'));
  const competitionRows = rank(sortRows(aggregate(realPicks, 'sport').filter(x => x.picks >= min), 'competitionsPage'));
  return `<div class="panel"><h2>Sports</h2><p class="muted">Sports are grouped by default. Use Search to narrow to a specific sport or competition.</p>${table(groupedRows, 'sportsPage', sportCols('Sport group'))}</div><div class="panel"><h2>Competitions</h2>${table(competitionRows, 'competitionsPage', sportCols('Competition'), { foldAt: 20 })}</div>`;
}

function betTypes(data) {
  const min = 10;
  const realPicks = data.filter(isRealPick);
  const groupedRows = rank(sortRows(aggregate(realPicks, 'betTypeGroup').filter(x => x.picks >= min), 'betTypesGrouped'));
  const specificRows = rank(sortRows(aggregate(realPicks, 'betType').filter(x => x.picks >= min), 'betTypesSpecific'));
  return `<div class="panel"><h2>Bet types</h2><p class="muted">Bet types are grouped by default. Use Search to narrow to a specific market.</p>${table(groupedRows, 'betTypesGrouped', sportCols('Bet type group'))}</div><div class="panel"><h2>Specific bet types</h2>${table(specificRows, 'betTypesSpecific', sportCols('Bet type'), { foldAt: 20 })}</div>`;
}

function odds(data) {
  const realPicks = data.filter(isRealPick);
  const rows = ODDS.map(band => {
    const bandRows = realPicks.filter(r => r.odds >= band[2] && r.odds <= band[3]);
    const wins = bandRows.filter(r => r.win).length;
    const losses = bandRows.filter(r => r.loss).length;
    const avgOdds = bandRows.reduce((sum, r) => sum + r.odds, 0) / (bandRows.length || 1);
    return {
      name: band[1],
      picks: bandRows.length,
      wins,
      losses,
      success: bandRows.length ? wins / bandRows.length : 0,
      avgOdds,
      confidence: confidence(bandRows.length),
    };
  });

  // Top 5 by exact odds value (e.g. 1.20, 1.25), not band - naturally smaller
  // sample sizes per value than a whole band, so fewer may clear "High".
  const byExactOdds = new Map();
  realPicks.forEach(r => {
    if (!Number.isFinite(r.odds)) return;
    const key = r.odds.toFixed(2);
    if (!byExactOdds.has(key)) byExactOdds.set(key, []);
    byExactOdds.get(key).push(r);
  });
  const exactOddsRows = [...byExactOdds.entries()].map(([key, oddsRows]) => {
    const wins = oddsRows.filter(r => r.win).length;
    return {
      name: oddsFmt(Number(key)),
      picks: oddsRows.length,
      success: oddsRows.length ? wins / oddsRows.length : 0,
      confidence: confidence(oddsRows.length),
    };
  });
  const topFive = exactOddsRows
    .filter(r => r.confidence === 'High')
    .sort((a, b) => b.success - a.success)
    .slice(0, 5)
    .map((r, i) => ({ ...r, rank: i + 1 }));
  const topFiveTable = sortableMiniTable('topFiveOdds', topFive, [
    { key: 'rank', label: 'Rank', numeric: true, render: r => `<td class="num">${r.rank}</td>` },
    { key: 'name', label: 'Odds', render: r => `<td>${escapeHtml(r.name)}</td>` },
    { key: 'success', label: 'Success', numeric: true, render: r => `<td class="num">${pct(r.success)}</td>` },
    { key: 'picks', label: 'Picks', numeric: true, render: r => `<td class="num">${r.picks.toLocaleString()}</td>` },
  ]);
  const topFivePanel = topFive.length
    ? `<div class="panel standings-panel"><h3>Top 5 most successful (high confidence)</h3><p class="muted small">Specific odds values, not bands. High confidence = 50+ picks at that exact price.</p><div class="mini-table-wrap">${topFiveTable}</div></div>`
    : `<div class="panel standings-panel"><h3>Top 5 most successful (high confidence)</h3><p class="muted small">No individual odds value has 50+ picks yet - try again once more data's in, or ask to lower the confidence bar.</p></div>`;

  return `<div class="panel"><h2>Odds bands</h2>${table(rank(sortRows(rows, 'odds', 'success')), 'odds', sportCols('Odds band'))}</div>${topFivePanel}`;
}
function recordsPool(forceCurrentSeason) {
  let data = [...state.raw].filter(isRealPick);
  if (forceCurrentSeason) {
    const cy = currentYear(state.raw);
    data = data.filter(r => seasonEqual(r.year, cy));
  }
  return data;
}

function extremeOddsRecord(data, wantWin, direction) {
  const rows = data.filter(r => Number.isFinite(r.odds) && (wantWin ? r.win : r.loss));
  if (!rows.length) return null;
  const target = direction === 'max' ? Math.max(...rows.map(r => r.odds)) : Math.min(...rows.map(r => r.odds));
  return { odds: target, matches: rows.filter(r => r.odds === target) };
}

function formatOddsRecord(rec) {
  if (!rec) return 'Not enough data yet.';
  const counts = {};
  rec.matches.forEach(r => { counts[r.member] = (counts[r.member] || 0) + 1; });
  const names = Object.entries(counts).map(([m, c]) => c > 1 ? `${m} (x${c})` : m).join(', ');
  const single = rec.matches.length === 1 ? rec.matches[0] : null;
  const detail = single ? ` - ${single.name}, ${single.date}` : '';
  return `${oddsFmt(rec.odds)} - ${names}${detail}`;
}

function currentTrailingStreakRecord(allData, wantWin) {
  // The member's live streak as of their most recent pick, computed over
  // their FULL history - a season boundary shouldn't silently truncate a
  // streak that's still running when the new season starts.
  const grouped = groupBy(allData, 'member');
  let best = 0;
  const perMember = {};
  Object.entries(grouped).forEach(([member, picks]) => {
    picks.sort(comparePickOrder);
    let current = 0;
    let startDate = null, endDate = null;
    for (let i = picks.length - 1; i >= 0; i--) {
      const hit = wantWin ? picks[i].win : picks[i].loss;
      const breaks = wantWin ? picks[i].loss : picks[i].win;
      if (hit) {
        current += 1;
        const d = parseDMY(picks[i].date);
        if (!endDate) endDate = d;
        startDate = d;
      }
      else if (breaks) break;
      // else: skip N/A rows (e.g. immunity-protected results) without
      // breaking the streak.
    }
    perMember[member] = { top: current, startDate, endDate };
  });
  Object.values(perMember).forEach(v => { if (v.top > best) best = v.top; });
  const tied = Object.entries(perMember).filter(([, v]) => v.top === best && best > 0);
  const members = tied.map(([m]) => m);
  const ranges = tied.map(([m, v]) => `${m} (${streakDateRangeLabel(v.startDate, v.endDate)})`);
  return { streak: best, members, ranges };
}

function longestStreakRecord(data, wantWin) {
  const grouped = groupBy(data, 'member');
  let best = 0;
  const perMember = {};
  Object.entries(grouped).forEach(([member, picks]) => {
    picks.sort(comparePickOrder);
    let current = 0, top = 0;
    let currentStart = null, topStart = null, topEnd = null;
    picks.forEach(p => {
      const hit = wantWin ? p.win : p.loss;
      const breaks = wantWin ? p.loss : p.win;
      const d = parseDMY(p.date);
      if (hit) {
        if (current === 0) currentStart = d;
        current += 1;
        if (current > top) { top = current; topStart = currentStart; topEnd = d; }
      } else if (breaks) {
        current = 0;
        currentStart = null;
      }
      // else: neither a hit nor a genuine break (e.g. an immunity-protected
      // N/A result) - skip it, don't reset the streak.
    });
    perMember[member] = { top, startDate: topStart, endDate: topEnd };
  });
  Object.values(perMember).forEach(v => { if (v.top > best) best = v.top; });
  const tied = Object.entries(perMember).filter(([, v]) => v.top === best && best > 0);
  const members = tied.map(([m]) => m);
  const ranges = tied.map(([m, v]) => `${m} (${streakDateRangeLabel(v.startDate, v.endDate)})`);
  return { streak: best, members, ranges };
}

function bestWinPercentRecord(data, minPicks) {
  const rows = aggregate(data, 'member').filter(x => x.picks >= minPicks);
  if (!rows.length) return null;
  const maxSuccess = Math.max(...rows.map(x => x.success));
  const tied = rows.filter(x => Math.abs(x.success - maxSuccess) < 1e-9);
  const sameSample = tied.every(x => x.wins === tied[0].wins && x.picks === tied[0].picks);
  return { names: tied.map(x => x.name), success: maxSuccess, wins: tied[0].wins, picks: tied[0].picks, sameSample, tied };
}

function mostWinsRecord(data) {
  const rows = aggregate(data, 'member');
  if (!rows.length) return null;
  const maxWins = Math.max(...rows.map(x => x.wins));
  const tied = rows.filter(x => x.wins === maxWins);
  return { names: tied.map(x => x.name), wins: maxWins };
}

function losingSeasonRecord(data, minPicks) {
  const rows = aggregate(data, 'member').filter(x => x.picks >= minPicks);
  const losing = rows.filter(x => x.losses > x.wins);
  if (!losing.length) return '';
  return losing.map(x => `${x.name} (${x.wins}-${x.losses})`).join(', ');
}
function memberFieldLeaderboard(data, field) {
  const counts = {};
  data.forEach(r => { if (r[field]) counts[r[field]] = (counts[r[field]] || 0) + 1; });
  const entries = Object.entries(counts);
  if (!entries.length) return { count: 0, members: [] };
  const best = Math.max(...entries.map(([, c]) => c));
  return { count: best, members: entries.filter(([, c]) => c === best).map(([m]) => m) };
}

// Same {count, members} shape as memberFieldLeaderboard, but for a plain
// per-row flag (Tier Killer) rather than a field whose VALUE is a member
// code (MM Killer, Lonesome Loser) - tallies r.member on every row where
// the flag is set, since the flag is marked on each affected member's own
// row rather than naming a single "who" elsewhere.
function memberFlagLeaderboard(data, field) {
  const counts = {};
  data.forEach(r => { if (r[field]) counts[r.member] = (counts[r.member] || 0) + 1; });
  const entries = Object.entries(counts);
  if (!entries.length) return { count: 0, members: [] };
  const best = Math.max(...entries.map(([, c]) => c));
  return { count: best, members: entries.filter(([, c]) => c === best).map(([m]) => m) };
}

function fieldEventTotal(data, field) {
  const counts = {};
  data.forEach(r => { if (r[field]) counts[r[field]] = (counts[r[field]] || 0) + 1; });
  const total = Object.values(counts).reduce((s, c) => s + c, 0);
  const codes = Object.keys(counts);
  const names = codes.map(m => counts[m] > 1 ? `${m} (x${counts[m]})` : m);
  return { total, names, codes, counts };
}

// ---------- Season outlook (v9.3, Dec 2026) ----------
// One compact row on the Dashboard: projected MM wins, projected MM
// earnings, MM strike rate and Tier Crashers. Everything is worked out
// fresh from the live data on every load, so it moves every round.
//  - MM wins = rows with an MM Return (returns are entered on one row per
//    team, the captain's), earnings = sum of MM Return. Same rule for
//    every season so the records compare like with like.
//  - Projection = this season's pace per resulted round x the usual
//    season length (median rounds of the last five finished seasons,
//    48 when written). Once the season passes that length the projection
//    is simply the actual total.
//  - Strike rate = successful team MMs / resulted team MMs (TEAM_MAP for
//    this season, TEAM_ROSTERS_BY_SEASON for last season's comparison).
function seasonOutlookStats(seasonData, allTimeData) {
  const cy = currentYear(allTimeData);
  const bySeason = {};
  allTimeData.forEach(r => {
    const s = normalisedSeason(r.year);
    if (!s) return;
    const b = bySeason[s] = bySeason[s] || { wins: 0, earn: 0, rounds: new Set() };
    if ((r.mmReturn || 0) > 0) { b.wins += 1; b.earn += r.mmReturn; }
    if (r.win || r.loss) {
      const d = parseDMY(r.date);
      if (d) b.rounds.add(d.getTime());
    }
  });
  const pastSeasons = Object.keys(bySeason).filter(s => !seasonEqual(s, cy)).sort((a, b) => seasonStart(a) - seasonStart(b));
  const lastFive = pastSeasons.slice(-5).map(s => bySeason[s].rounds.size).sort((a, b) => a - b);
  const usualRounds = lastFive.length ? lastFive[Math.floor(lastFive.length / 2)] : 48;
  const cur = bySeason[normalisedSeason(cy)] || { wins: 0, earn: 0, rounds: new Set() };
  const played = cur.rounds.size;
  const scale = played ? Math.max(usualRounds, played) / played : 0;
  const best = key => Object.entries(bySeason).reduce((top, [s, b]) => (b[key] > (top ? top.value : -1) ? { season: s, value: b[key] } : top), null);

  const strike = (rows, roster) => {
    if (!roster) return null;
    const entries = [...computeTeamMMForRoster(rows, roster).values()].filter(e => e.memberRows.every(r => r.win || r.loss));
    if (!entries.length) return null;
    const won = entries.filter(e => e.successful).length;
    return { won, total: entries.length, rate: (100 * won) / entries.length };
  };
  const prevSeason = pastSeasons[pastSeasons.length - 1];
  return {
    played, usualRounds,
    winsNow: cur.wins, winsProj: Math.round(cur.wins * scale),
    earnNow: cur.earn, earnProj: cur.earn * scale,
    winsRecord: best('wins'), earnRecord: best('earn'),
    strikeNow: strike(seasonData, TEAM_MAP_AS_ROSTER()),
    strikePrev: prevSeason ? strike(allTimeData.filter(r => seasonEqual(r.year, prevSeason)), TEAM_ROSTERS_BY_SEASON[prevSeason]) : null,
    prevSeason,
    tierNow: tierCrasherCount(seasonData), tierAll: tierCrasherCount(allTimeData),
  };
}
function seasonOutlookPanel(seasonData, allTimeData) {
  const st = seasonOutlookStats(seasonData, allTimeData);
  const dollars = n => '$' + Math.round(n || 0).toLocaleString('en-NZ');
  const face = (label, value, detail) => `<p class="record-tile-label">${escapeHtml(label)}</p><p class="record-plaque-value">${escapeHtml(value)}</p><p class="record-plaque-detail">${escapeHtml(detail)}</p>`;
  const tile = (front, back) => `<div class="flip-tile record-plaque-tile so-tile"><div class="flip-inner">
      <div class="flip-face flip-front record-plaque-front">${front}</div>
      <div class="flip-face flip-back record-plaque-back">${back}</div>
    </div></div>`;
  const proj = st.played ? '~' : '';
  const tiles = [
    tile(face('MM wins', `${proj}${st.winsProj}`, `${st.winsNow} now`),
         face('Record', String(st.winsRecord ? st.winsRecord.value : 0), st.winsRecord ? st.winsRecord.season : '-')),
    tile(face('Earnings', `${proj}${dollars(st.earnProj)}`, `${dollars(st.earnNow)} now`),
         face('Record', dollars(st.earnRecord ? st.earnRecord.value : 0), st.earnRecord ? st.earnRecord.season : '-')),
    tile(face('Strike rate', st.strikeNow ? `${st.strikeNow.rate.toFixed(1)}%` : '-', st.strikeNow ? `${st.strikeNow.won} of ${st.strikeNow.total}` : 'no MMs yet'),
         face('Last year', st.strikePrev ? `${st.strikePrev.rate.toFixed(1)}%` : '-', st.prevSeason || '-')),
    tile(face('Tier Crashers', String(st.tierNow), 'this season'),
         face('All-time', String(st.tierAll), 'Tier Crashers')),
  ];
  return `<div class="panel"><h3>Season outlook</h3><div class="so-row">${tiles.join('')}</div>
    <p class="so-note">~ = projected for the season: this season's pace per round &times; ~${st.usualRounds} rounds (the usual season length). Updates every round. Tap a tile to flip.</p></div>`;
}

function tierCrasherCount(data) {
  const dates = new Set(data.filter(r => r.tierKiller).map(r => r.date));
  return dates.size;
}

function perfectRoundCount(data) {
  // Active roster has grown over time (from ~6 members to 12) - derive it
  // per season from who actually picked that season, rather than hardcoding
  // the current 12, so early-season Perfect Rounds aren't wrongly excluded.
  const rosterBySeason = {};
  data.forEach(r => {
    const season = normalisedSeason(r.year);
    if (!rosterBySeason[season]) rosterBySeason[season] = new Set();
    rosterBySeason[season].add(r.member);
  });
  const byDate = groupBy(data, 'date');
  let count = 0;
  Object.values(byDate).forEach(picks => {
    const resulted = picks.filter(p => p.win || p.loss);
    if (!resulted.length) return;
    const season = normalisedSeason(resulted[0].year);
    const roster = rosterBySeason[season] || new Set();
    const membersWithResult = uniq(resulted.map(p => p.member));
    const allRosterPlayed = [...roster].every(m => membersWithResult.includes(m));
    if (allRosterPlayed && resulted.every(p => p.win)) count += 1;
  });
  return count;
}

// Same Perfect Round test as perfectRoundCount, tallied per syndicate year
// and returning the best year(s) - backs the Records page "any season"
// face (Oct 2026), replacing the old "most involved" member line.
function perfectRoundBestSeason(data) {
  const rosterBySeason = {};
  data.forEach(r => {
    const season = normalisedSeason(r.year);
    if (!rosterBySeason[season]) rosterBySeason[season] = new Set();
    rosterBySeason[season].add(r.member);
  });
  const bySeason = {};
  Object.values(groupBy(data, 'date')).forEach(picks => {
    const resulted = picks.filter(p => p.win || p.loss);
    if (!resulted.length) return;
    const season = normalisedSeason(resulted[0].year);
    const roster = rosterBySeason[season] || new Set();
    const membersWithResult = uniq(resulted.map(p => p.member));
    const allRosterPlayed = [...roster].every(m => membersWithResult.includes(m));
    if (allRosterPlayed && resulted.every(p => p.win)) bySeason[season] = (bySeason[season] || 0) + 1;
  });
  const entries = Object.entries(bySeason);
  if (!entries.length) return { count: 0, seasons: [] };
  const best = Math.max(...entries.map(([, n]) => n));
  const seasons = entries.filter(([, n]) => n === best).map(([s]) => s)
    .sort((a, b) => seasonStart(a) - seasonStart(b));
  return { count: best, seasons };
}

// Every Perfect Round, by definition, includes the entire active roster
// that day - so within a single season everyone's tied and a breakdown
// says nothing new. But the roster has grown from ~6 to 12 over time, so a
// member's TOTAL across their whole tenure genuinely differs from someone
// who joined more recently - this tallies that cumulative count and
// returns the leader(s), same {count, members} shape as
// memberFieldLeaderboard for consistent formatting.
function perfectRoundMemberLeaderboard(data) {
  const rosterBySeason = {};
  data.forEach(r => {
    const season = normalisedSeason(r.year);
    if (!rosterBySeason[season]) rosterBySeason[season] = new Set();
    rosterBySeason[season].add(r.member);
  });
  const byDate = groupBy(data, 'date');
  const counts = {};
  Object.values(byDate).forEach(picks => {
    const resulted = picks.filter(p => p.win || p.loss);
    if (!resulted.length) return;
    const season = normalisedSeason(resulted[0].year);
    const roster = rosterBySeason[season] || new Set();
    const membersWithResult = uniq(resulted.map(p => p.member));
    const allRosterPlayed = [...roster].every(m => membersWithResult.includes(m));
    if (allRosterPlayed && resulted.every(p => p.win)) {
      roster.forEach(m => { counts[m] = (counts[m] || 0) + 1; });
    }
  });
  const entries = Object.entries(counts);
  if (!entries.length) return { count: 0, members: [] };
  const best = Math.max(...entries.map(([, c]) => c));
  return { count: best, members: entries.filter(([, c]) => c === best).map(([m]) => m) };
}
// A "crash" is an individual's own pick losing - the same definition the
// escalating fine system uses (see currentSeasonFines), and a genuinely
// different thing from the separate team-level MM-failure concept
// tracked elsewhere on the Hub (Tier Killers, successful/unsuccessful MM
// detection) - those are about a whole team's 3-person parlay failing
// together, not one person's own pick. Was previously built on
// computeTeamMM (team crashes), which meant a member could show
// "crashes" from a teammate's loss even when their own pick won - fixed
// to count purely personal losses instead, matching how fines actually
// work.
function memberCrashesBySeasonRecord(data) {
  const groups = {};
  data.forEach(r => {
    if (!r.loss) return;
    const season = normalisedSeason(r.year);
    const key = `${r.member}||${season}`;
    if (!groups[key]) groups[key] = { member: r.member, season, crashes: 0 };
    groups[key].crashes += 1;
  });
  const rows = Object.values(groups);
  if (!rows.length) return null;
  const maxCrashes = Math.max(...rows.map(r => r.crashes));
  const tied = rows.filter(r => r.crashes === maxCrashes);
  // .member/.season/.crashes kept as the top tied entry so the two
  // existing single-holder callers (recordsColumnHtml's "this year"/
  // "annual best" lines) keep working unchanged; .members carries every
  // tied member's code for the Records award tile, which shows them all.
  return { ...tied[0], members: tied.map(t => t.member) };
}

function mostWinsInSeasonRecord(data) {
  const groups = {};
  data.forEach(r => {
    if (!r.member) return;
    const season = normalisedSeason(r.year);
    const key = `${r.member}||${season}`;
    if (!groups[key]) groups[key] = { member: r.member, season, wins: 0 };
    if (r.win) groups[key].wins += 1;
  });
  const rows = Object.values(groups).sort((a, b) => b.wins - a.wins);
  return rows[0] || null;
}

function bestAnnualWinPercentRecord(data, minPicks) {
  const groups = {};
  data.forEach(r => {
    if (!r.member) return;
    const season = normalisedSeason(r.year);
    const key = `${r.member}||${season}`;
    if (!groups[key]) groups[key] = { member: r.member, season, wins: 0, picks: 0 };
    groups[key].picks += 1;
    if (r.win) groups[key].wins += 1;
  });
  const rows = Object.values(groups)
    .filter(g => g.picks >= minPicks)
    .map(g => ({ ...g, success: g.wins / g.picks }))
    .sort((a, b) => b.success - a.success || b.picks - a.picks);
  return rows[0] || null;
}
// Each MM's actual winnings belong to the team as a whole, not any one
// member individually - this divides each successful MM's total payout
// evenly among the members who contributed to it, and tallies each
// member's running share across every MM they've been part of. Sums
// mmReturn across the MM's own contributing rows for the total (proven
// reliable at the team level already, via teamStats), rather than trusting
// any single row's value alone - robust regardless of how that figure
// happens to be distributed across the 3 rows internally.
// Method 1: equal split - each successful MM's total payout divided evenly
// among the members who contributed to it. Treats all three legs as
// equally responsible for the win, regardless of how likely each was.
// Estimated flat cost per MM, split evenly 3 ways - the Sheet doesn't
// track the exact stake per MM, so this is an approximation of the
// typical cost, applied to every MM a member was part of regardless of
// whether it won or lost (the stake is paid either way).
const MM_COST = 25;

// Method 2: odds-weighted split - each successful MM's total payout split
// proportionally to each leg's own odds, so the member who took the
// riskier/less-certain leg gets more credit for the parlay landing than
// the member on the near-certain leg. Simple proportional split (not
// log-weighted) so the numbers stay eyeball-verifiable against the Sheet.
// Shows GROSS WINNINGS (payout only) - not profit. Stake is still tracked
// separately (t.staked) so the bracketed "return per $1 staked" figure
// keeps working, but it's no longer subtracted from the headline amount -
// a member with zero winning MMs this season now shows $0.00, not a
// negative figure, since gross winnings can never go below zero.
function memberWinningsTallyOddsWeighted(rows) {
  const teamMM = computeTeamMM(rows);
  const totals = new Map(Object.keys(TEAM_MAP).map(m => [m, { amount: 0, staked: 0 }]));
  teamMM.forEach(entry => {
    const costShare = entry.memberRows.length ? MM_COST / entry.memberRows.length : 0;
    let payoutTotal = 0, oddsSum = 0;
    if (entry.successful) {
      payoutTotal = entry.memberRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
      oddsSum = entry.memberRows.reduce((sum, r) => sum + (Number.isFinite(r.odds) ? r.odds : 0), 0);
    }
    entry.memberRows.forEach(r => {
      const t = totals.get(r.member);
      if (!t) return;
      const payoutWeight = (entry.successful && oddsSum && Number.isFinite(r.odds)) ? r.odds / oddsSum : 0;
      t.amount += payoutTotal * payoutWeight;
      t.staked += costShare;
    });
  });
  return [...totals.entries()]
    .map(([member, t]) => ({ member, amount: t.amount, staked: t.staked, roi: t.staked ? (t.amount / t.staked) * 100 : null }))
    .sort((a, b) => (b.roi ?? -Infinity) - (a.roi ?? -Infinity));
}

// Method 3: $10 flat bet - strips away the team/MM structure entirely and
// asks a different question: how good is this member at picking on their
// own? Every resulted pick is treated as an independent $10 bet, win or
// lose, regardless of what teammates did that week.
function memberFlatBetTally(rows) {
  const totals = new Map(Object.keys(TEAM_MAP).map(m => [m, { amount: 0, staked: 0 }]));
  rows.filter(isRealPick).forEach(r => {
    const t = totals.get(r.member);
    if (!t) return;
    if (r.win && Number.isFinite(r.odds)) {
      t.amount += 10 * (r.odds - 1);
      t.staked += 10;
    } else if (r.loss) {
      t.amount -= 10;
      t.staked += 10;
    }
  });
  return [...totals.entries()]
    .map(([member, t]) => ({ member, amount: t.amount, staked: t.staked, roi: t.staked ? (t.amount / t.staked) * 100 : null }))
    .sort((a, b) => (b.roi ?? -Infinity) - (a.roi ?? -Infinity));
}

// Same net-of-cost / ROI concept as the member tallies, but rolled up to
// team level - full $25 stake per MM (not divided by 3), against the
// team's total payout from every MM it won.
function teamWinningsTally(rows) {
  const teamMM = computeTeamMM(rows);
  const totals = new Map(TEAM_ORDER.map(t => [t, { payout: 0, staked: 0 }]));
  teamMM.forEach(entry => {
    const t = totals.get(entry.team);
    if (!t) return;
    t.staked += MM_COST;
    if (entry.successful) {
      t.payout += entry.memberRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
    }
  });
  return [...totals.entries()]
    .map(([team, t]) => {
      const amount = t.payout - t.staked;
      return { team, amount, payout: t.payout, staked: t.staked, roi: t.staked ? (amount / t.staked) * 100 : null };
    })
    .sort((a, b) => (b.roi ?? -Infinity) - (a.roi ?? -Infinity));
}

// One flip-tile per record type shared by both scopes: front is this
// season (green, matching the Hub's existing record-gold-current colour),
// back is all-time (gold, matching record-gold-alltime) - tap to flip.
// Reuses the global bindFlipTiles() binder already used everywhere else in
// the Hub, so no new interaction code is needed.
// Shared SVG gradient definitions for the medal/seal icons below - injected
// once per Records page render (not once per tile) since gradients are
// referenced by id via url(#...).
function recordMedalDefs() {
  return `<svg width="0" height="0" style="position:absolute;" aria-hidden="true"><defs>
    <radialGradient id="gLaurelGood" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#8bf0ad"/><stop offset="55%" stop-color="#2f9e5c"/><stop offset="100%" stop-color="#155c34"/></radialGradient>
    <radialGradient id="gLaurelBad" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#ffb3a8"/><stop offset="55%" stop-color="#d8503f"/><stop offset="100%" stop-color="#7a2318"/></radialGradient>
    <radialGradient id="gPlaqueSeal" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#cdeeff"/><stop offset="60%" stop-color="#4aa8d8"/><stop offset="100%" stop-color="#1c5a80"/></radialGradient>
  </defs></svg>`;
}

const RECORD_TROPHY_PATH = 'M7,3 L17,3 L17,6 C17,9 15,11 12.5,11.5 L12.5,15 L15,15 L15,17 L9,17 L9,15 L11.5,15 L11.5,11.5 C9,11 7,9 7,6 Z M5,4 L7,4 L7,7.2 C6,6.6 5,5.5 5,4 Z M17,4 L19,4 C19,5.5 18,6.6 17,7.2 Z';

// Blue seal - used for whole-syndicate events (Tier Killers, Perfect
// Rounds - relocated to Dashboard, below Financial position, since as
// raw counts that are frequently 0 they read more naturally alongside
// the Hub's other "how's the season going" figures than as two mostly-
// empty tiles competing for attention on the Records page).
function svgPlaqueSeal() {
  return `<svg width="32" height="32" viewBox="0 0 34 34" class="record-icon" aria-hidden="true">
    <circle cx="17" cy="17" r="15.5" fill="url(#gPlaqueSeal)" stroke="#dff3ff" stroke-width="1"/>
    <path d="M17,10 L18.6,15 L24,15.4 L19.9,18.7 L21.3,23.8 L17,20.7 L12.7,23.8 L14.1,18.7 L10,15.4 L15.4,15 Z" fill="#eaf8ff"/>
  </svg>`;
}

function recordPlaqueTile(label, seasonValue, allTimeValue, opts) {
  opts = opts || {};
  const backSuffixText = opts.backLabelSuffix || ' - all-time';
  const face = (value, detail, backSuffix) => `
    ${svgPlaqueSeal()}
    <p class="record-tile-label">${escapeHtml(label)}${backSuffix}</p>
    <p class="record-plaque-value">${escapeHtml(value)}</p>
    ${detail ? `<p class="record-plaque-detail">${escapeHtml(detail)}</p>` : ''}
  `;
  return `<div class="flip-tile record-plaque-tile">
    <div class="flip-inner">
      <div class="flip-face flip-front record-plaque-front">${face(seasonValue, opts.seasonDetail, '')}</div>
      <div class="flip-face flip-back record-plaque-back">${face(allTimeValue, opts.allTimeDetail, backSuffixText)}</div>
    </div>
  </div>`;
}

// Formats a {count, members} leaderboard result (memberFieldLeaderboard,
// memberFlagLeaderboard, perfectRoundMemberLeaderboard) as a small "who's
// involved most" detail line - null when count is 0, so a tile with no
// occurrences yet shows no detail line at all rather than a stray "(0)".
function leaderDetail(r) {
  return r.count ? `Most involved: ${namesOrInitials(r.members)} (${r.count})` : null;
}

// Ribbon shield - used for every HONOUR record now (odds, streaks, win%,
// most wins, top team, IM Winnings), all green, all the same shape - a
// deliberate simplification from the earlier mixed shield/medal/plaque
// layout, which read as visually disorganised once the page grew to
// cover this many records. Front is scoped to the current season (cy);
// back is "any season" - the best single season on record, NOT a career
// cumulative total. "All-time" is reserved exclusively for the Career
// records row further down, so it's never ambiguous which kind of figure
// a tile is showing.
function recordRibbonTile(tone, label, seasonParts, allTimeParts, staticTile, cy) {
  const toneClass = tone === 'gold' ? 'record-ribbon-gold' : 'record-ribbon-good';
  const face = (parts, suffix) => `<div class="record-ribbon-shape">
    <svg width="21" height="21" viewBox="0 0 24 24" class="record-icon" aria-hidden="true"><path d="${RECORD_TROPHY_PATH}" fill="currentColor"/></svg>
    <p class="record-tile-label">${escapeHtml(label + suffix)}</p>
    <p class="record-ribbon-main">${escapeHtml(parts.main)}</p>
    <p class="record-ribbon-detail">${parts.detail ? escapeHtml(parts.detail) : ''}</p>
  </div>`;
  if (staticTile) {
    return `<div class="record-ribbon-tile ${toneClass}"><div class="record-ribbon-front" style="width:100%;">${face(seasonParts, '')}</div></div>`;
  }
  return `<div class="flip-tile record-ribbon-tile ${toneClass}">
    <div class="flip-inner">
      <div class="flip-face flip-front record-ribbon-front">${face(seasonParts, cy ? ` - ${cy}` : '')}</div>
      <div class="flip-face flip-back record-ribbon-back">${face(allTimeParts, ' - any season')}</div>
    </div>
  </div>`;
}

// Plain tile - used for every SHAME record, all red, all the same
// rounded shape (no shield notch) so Honour and Shame read as two
// visually distinct groups at a glance. Same front/back season-scoping
// convention as the ribbon tile above (this season / any season); tone
// stays red on both faces - unlike the old convention, flipping to
// "any season" does NOT turn a record gold, since gold is reserved for
// the static IM Winnings tile and isn't a meaningful colour for a record
// nobody's proud of holding.
function recordShameTile(label, seasonParts, allTimeParts, cy) {
  const face = (parts, suffix) => `
    <p class="record-tile-label">${escapeHtml(label + suffix)}</p>
    <p class="record-shame-main">${escapeHtml(parts.main)}</p>
    <p class="record-shame-detail">${parts.detail ? escapeHtml(parts.detail) : ''}</p>
  `;
  return `<div class="flip-tile record-shame-tile">
    <div class="flip-inner">
      <div class="flip-face flip-front record-shame-front">${face(seasonParts, cy ? ` - ${cy}` : '')}</div>
      <div class="flip-face flip-back record-shame-back">${face(allTimeParts, ' - any season')}</div>
    </div>
  </div>`;
}

// Medal-and-ribbon icon for the Career records row - visually distinct
// from the ribbon/tile shapes above, so a genuine career total reads as
// a bigger deal than a single-season figure. tone drives the ribbon and
// medal colouring; reuses the same gLaurelGood/gLaurelBad radial
// gradients already defined in recordMedalDefs() for the medal disc.
function svgCareerMedal(tone) {
  const good = tone !== 'bad';
  const ribbonMain = good ? '#2c8a4f' : '#c0392b';
  const ribbonDark = good ? '#1c5c34' : '#8e2419';
  const gradId = good ? 'gLaurelGood' : 'gLaurelBad';
  const ring = good ? '#bfffd4' : '#f0aa9f';
  const leaf = good ? '#155c34' : '#7a2318';
  const star = good ? '#eaffef' : '#fff1ee';
  return `<svg width="42" height="62" viewBox="0 0 46 70" class="record-icon" aria-hidden="true">
    <path d="M14,0 L14,26 L23,20 L32,26 L32,0 Z" fill="${ribbonMain}"/>
    <path d="M14,0 L4,0 L14,26 Z" fill="${ribbonDark}"/>
    <path d="M32,0 L42,0 L32,26 Z" fill="${ribbonDark}"/>
    <circle cx="23" cy="46" r="19" fill="url(#${gradId})" stroke="${ring}" stroke-width="1.2"/>
    <path d="M13,42 Q9,38 8,32 Q12,34 14,38 Z M13,50 Q8,51 5,47 Q10,45 14,46 Z" fill="${leaf}"/>
    <path d="M33,42 Q37,38 38,32 Q34,34 32,38 Z M33,50 Q38,51 41,47 Q36,45 32,46 Z" fill="${leaf}"/>
    <path d="M23,37 L24.6,42 L30,42.3 L25.7,45.6 L27.2,50.6 L23,47.6 L18.8,50.6 L20.3,45.6 L16,42.3 L21.4,42 Z" fill="${star}"/>
  </svg>`;
}

// Career records: front is always the GOOD/green half of the pair (lead
// with what's worth celebrating), back is the matching career-total
// SHAME/red half. Unlike the ribbon/shame tiles above, these never carry
// a season - "all-time" here means a genuine cumulative career total,
// which is exactly why that word is reserved for this row alone.
function recordCareerTile(goodLabel, goodValue, badLabel, badValue, caveat) {
  const face = (tone, label, value) => `
    ${svgCareerMedal(tone)}
    <p class="record-tile-label">${escapeHtml(label)} - all-time</p>
    <p class="record-career-value">${escapeHtml(value)}</p>
  `;
  // Same info-toggle/.info-detail click-to-expand pattern already used
  // elsewhere (Presidential race's scoring formula, Financial position's
  // captions) - sits OUTSIDE the .flip-tile itself, so tapping it never
  // also triggers the tile's own flip, and no stopPropagation is needed.
  const caveatHtml = caveat
    ? `<p class="muted small record-career-caveat-row"><span class="info-toggle" onclick="this.closest('.record-career-pair').querySelector('.info-detail').classList.toggle('expanded')" title="More detail">&#9432;</span> Eligibility</p><p class="muted small record-career-caveat info-detail">${escapeHtml(caveat)}</p>`
    : '';
  return `<div class="record-career-pair">
    <div class="flip-tile record-career-tile">
      <div class="flip-inner">
        <div class="flip-face flip-front record-career-front">${face('good', goodLabel, goodValue)}</div>
        <div class="flip-face flip-back record-career-back">${face('bad', badLabel, badValue)}</div>
      </div>
    </div>
    ${caveatHtml}
  </div>`;
}

// ---------- Career-record data helpers (true cumulative totals) ----------

// Cumulative career crash count per member - same individual-loss
// definition as memberCrashesBySeasonRecord above (not the team-level MM
// concept), just without the season grouping: a true whole-career total
// rather than a best/worst single season.
function careerCrashCounts(data) {
  const counts = {};
  data.forEach(r => { if (r.loss) counts[r.member] = (counts[r.member] || 0) + 1; });
  const entries = Object.entries(counts);
  if (!entries.length) return { count: 0, members: [] };
  const max = Math.max(...entries.map(([, c]) => c));
  return { count: max, members: entries.filter(([, c]) => c === max).map(([m]) => m) };
}

// Same {count, members} shape as memberFieldLeaderboard, but for the
// LOWEST count among a known set of members (allMembers) rather than the
// highest - a member with zero occurrences still needs to appear in this
// calculation (as a 0), which a simple leaderboard built only from rows
// that have the field set would silently miss entirely.
function memberFieldMinLeaderboard(data, field, allMembers) {
  const counts = {};
  allMembers.forEach(m => { counts[m] = 0; });
  data.forEach(r => { if (r[field] && Object.prototype.hasOwnProperty.call(counts, r[field])) counts[r[field]] += 1; });
  const entries = Object.entries(counts);
  const min = Math.min(...entries.map(([, c]) => c));
  return { count: min, members: entries.filter(([, c]) => c === min).map(([m]) => m) };
}

// Most MM Killers / Most Lonesome Loser IN A SEASON (the Shame row's
// "any season" back face) - the single best/worst SEASON a member has
// had, not a career cumulative total (that distinction lives in the
// Career records row instead, via the plain memberFieldLeaderboard/
// fieldEventTotal calls there, which are correctly cumulative already).
function mmKillersBySeasonRecord(data) {
  const groups = {};
  data.forEach(r => {
    if (!r.mmKiller) return;
    const season = normalisedSeason(r.year);
    const key = `${r.mmKiller}||${season}`;
    if (!groups[key]) groups[key] = { member: r.mmKiller, season, count: 0 };
    groups[key].count += 1;
  });
  const rows = Object.values(groups);
  if (!rows.length) return null;
  const maxCount = Math.max(...rows.map(r => r.count));
  const tied = rows.filter(r => r.count === maxCount);
  return { ...tied[0], members: tied.map(t => t.member) };
}

function lonesomeLoserBySeasonRecord(data) {
  const groups = {};
  data.forEach(r => {
    if (!r.lonesomeLoser) return;
    const season = normalisedSeason(r.year);
    const key = `${r.lonesomeLoser}||${season}`;
    if (!groups[key]) groups[key] = { member: r.lonesomeLoser, season, count: 0 };
    groups[key].count += 1;
  });
  const rows = Object.values(groups);
  if (!rows.length) return null;
  const maxCount = Math.max(...rows.map(r => r.count));
  const tied = rows.filter(r => r.count === maxCount);
  return { ...tied[0], members: tied.map(t => t.member) };
}

// Worst performing team - mirrors bestTeamSeasonGrossEarnings exactly
// (single worst team-in-a-season by gross MM earnings since 2021/22,
// TEAM_ROSTERS_BY_SEASON's earliest covered season, current in-progress
// season excluded), just picking the minimum instead of the maximum.
function worstTeamSeasonGrossEarnings(allTimeData) {
  const seasons = { ...TEAM_ROSTERS_BY_SEASON };
  let worst = null;
  Object.entries(seasons).forEach(([season, roster]) => {
    if (!season || !roster) return;
    const seasonRows = allTimeData.filter(r => seasonEqual(r.year, season));
    if (!seasonRows.length) return;
    const ranked = teamGrossEarningsForRoster(seasonRows, roster);
    const bottom = ranked[ranked.length - 1];
    if (bottom && (!worst || bottom.amount < worst.amount)) {
      worst = { team: bottom.team, season, amount: bottom.amount, members: roster[bottom.team] };
    }
  });
  return worst;
}

// Average finish position, all-time - NOT tracked in the Sheet (finish
// order depends on the Presidential Race scoring model, which has
// changed several times over the syndicate's history and only exists as
// AGM-ratified records, not raw pick data). Hardcoded from the
// syndicate's own "Syndicate Finish Order" spreadsheet, same maintenance
// convention as PRESIDENTS_DIAL_DATA - update by hand once a season
// closes and the finish order is finalised. Scoped to each member's own
// years of actual membership (not the syndicate's full history), so a
// newer member isn't compared against seasons before they'd even joined.
// MT (a single-season member, average 2.00) is deliberately excluded -
// not one of the Hub's 12 current members (no TEAM_MAP/MEMBER_FULL_NAMES
// entry), and a "best average finish" resting on exactly one season is
// exactly the kind of small-sample result the rest of the Hub is careful
// to guard against elsewhere (Wilson-adjusted ratings, minimum-picks
// confidence tiers). Every member listed here already has 2+ seasons.
const AVERAGE_FINISH_DATA = {
  AF: 6.50, LS: 5.93, MA: 4.50, SB: 4.29, TF: 3.64, TP: 4.57,
  MV: 6.91, JF: 7.60, AT: 6.22, PN: 5.50, SF: 8.38, AA: 6.17,
};
function averageFinishRecord(wantBest) {
  const entries = Object.entries(AVERAGE_FINISH_DATA);
  if (!entries.length) return null;
  const target = wantBest ? Math.min(...entries.map(([, v]) => v)) : Math.max(...entries.map(([, v]) => v));
  const tied = entries.filter(([, v]) => v === target);
  return { members: tied.map(([m]) => m), value: target };
}

function recordFlipTilesHtml(seasonData, allTimeData, cy) {
  const winPctText = (r) => {
    if (!r) return { main: 'Not enough data yet.', detail: null };
    const tiedText = r.tied.length > 2
      ? r.tied.map(x => `${x.name} ${x.wins}/${x.picks}`).join(', ')
      : r.tied.map(x => `${fullName(x.name)} ${x.wins}/${x.picks}`).join(', ');
    return {
      main: `${namesOrInitials(r.names)} - ${pct(r.success)}`,
      detail: r.sameSample ? `${r.wins} wins from ${r.picks.toLocaleString()} picks` : tiedText,
    };
  };
  const bestSeasonWinPctText = (r) => r
    ? { main: `${fullName(r.member)} - ${pct(r.success)}`, detail: `${r.wins} of ${r.picks} - ${r.season}` }
    : { main: 'Not enough data yet.', detail: null };
  const mostWinsText = (r) => r
    ? { main: `${namesOrInitials(r.names)} - ${r.wins.toLocaleString()}`, detail: null }
    : { main: 'Not enough data yet.', detail: null };
  const mostWinsSeasonText = (r) => r
    ? { main: `${fullName(r.member)} - ${r.wins.toLocaleString()}`, detail: r.season }
    : { main: 'Not enough data yet.', detail: null };
  const teamText = (t, roster) => t
    ? { main: `${t.team} - ${fmtMoney(t.amount)}`, detail: roster && roster[t.team] ? namesOrInitials(roster[t.team]) : null }
    : { main: 'Not enough data yet.', detail: null };
  const teamSeasonText = (t) => t
    ? { main: `${t.team} - ${fmtMoney(t.amount)}`, detail: `${t.season} - ${namesOrInitials(t.members)}` }
    : { main: 'Not enough data yet.', detail: null };
  const mmKillersSeasonText = (r) => r
    ? { main: `${namesOrInitials(r.members)} - ${r.count}`, detail: r.members.length === 1 ? r.season : null }
    : { main: 'Not enough data yet.', detail: null };
  const lonesomeSeasonText = (r) => r
    ? { main: `${namesOrInitials(r.members)} - ${r.count}`, detail: r.members.length === 1 ? r.season : null }
    : { main: 'Not enough data yet.', detail: null };
  const crashesSeasonText = (r) => r
    ? { main: `${namesOrInitials(r.members)} - ${r.crashes}`, detail: r.members.length === 1 ? r.season : null }
    : { main: 'Not enough data yet.', detail: null };

  // { main, detail } rather than one combined string, so tiles can show
  // the headline figure bold and the supporting context (bet option and
  // date for odds; date range for streaks) smaller underneath. detail is
  // only ever populated when there is exactly one record-holder to point
  // to - a tie across several members has no single option/date/range
  // that applies to all of them, so the detail line is simply omitted.
  const oddsParts = (rec) => {
    if (!rec) return { main: 'Not enough data yet.', detail: null };
    const counts = {};
    rec.matches.forEach(r => { counts[r.member] = (counts[r.member] || 0) + 1; });
    const codes = Object.keys(counts);
    const useInitials = codes.length > 2;
    const names = codes.map(m => {
      const label = useInitials ? m : fullName(m);
      return counts[m] > 1 ? `${label} (x${counts[m]})` : label;
    }).join(', ');
    const single = rec.matches.length === 1 ? rec.matches[0] : null;
    return {
      main: `${oddsFmt(rec.odds)} - ${names}`,
      detail: single ? `${single.name}, ${single.date}` : null,
    };
  };
  const streakParts = (r) => {
    if (!r.streak) return { main: 'Not enough data yet.', detail: null };
    let detail = null;
    if (r.members.length === 1) {
      const match = r.ranges[0].match(/\(([^)]+)\)/);
      detail = match ? match[1] : null;
    }
    return {
      main: `${r.streak} - ${namesOrInitials(r.members)}`,
      detail,
    };
  };

  // ---------- Honour: every tile green, same shield shape, IM Winnings last ----------
  const currentRoster = TEAM_MAP_AS_ROSTER();
  const currentTeamRanked = teamGrossEarningsForRoster(seasonData, currentRoster);
  const topTeamSeason = currentTeamRanked[0];
  const worstTeamSeason = currentTeamRanked[currentTeamRanked.length - 1];
  const bestTeamEver = bestTeamSeasonGrossEarnings(allTimeData);
  const worstTeamEver = worstTeamSeasonGrossEarnings(allTimeData);

  const honourRow = [
    recordRibbonTile('good', 'Highest successful odds', oddsParts(extremeOddsRecord(seasonData, true, 'max')), oddsParts(extremeOddsRecord(allTimeData, true, 'max')), false, cy),
    recordRibbonTile('good', 'Longest winning streak', streakParts(longestStreakRecord(seasonData, true)), streakParts(longestStreakRecord(allTimeData, true)), false, cy),
    recordRibbonTile('good', 'Highest winning percentage', winPctText(bestWinPercentRecord(seasonData, 1)), bestSeasonWinPctText(bestAnnualWinPercentRecord(allTimeData, 10)), false, cy),
    recordRibbonTile('good', 'Most wins', mostWinsText(mostWinsRecord(seasonData)), mostWinsSeasonText(mostWinsInSeasonRecord(allTimeData)), false, cy),
    recordRibbonTile('good', 'Highest earning team', teamText(topTeamSeason, currentRoster), teamSeasonText(bestTeamEver), false, cy),
    // Moved here from Dashboard (Oct 2026). Front = this season's count,
    // back = the syndicate year with the most Perfect Rounds.
    recordRibbonTile('good', 'Perfect Rounds', perfectRoundSeasonParts(perfectRoundCount(seasonData)), perfectRoundBestParts(perfectRoundBestSeason(allTimeData)), false, cy),
    // Sole Survivor (v9.0) - all-time on both faces, see soleSurvivorTile().
    soleSurvivorTile(allTimeData),
    // Static - IMs aren't tracked in the Sheet, so this is a manually
    // maintained figure rather than something computed from the data, and
    // it's inherently a one-off (there's no "this season's IM Winnings"
    // version of it) - gold from the start, no flip, no season suffix,
    // and deliberately placed last so it doesn't visually interrupt the
    // run of genuinely season-scoped records before it.
    recordRibbonTile('gold', 'Highest IM Winnings', { main: expandMemberCodes('TP - $2,595'), detail: null }, null, true),
  ].join('');

  // ---------- Shame: every tile red, same plain shape ----------
  const shameRow = [
    recordShameTile('Lowest unsuccessful odds', oddsParts(extremeOddsRecord(seasonData, false, 'min')), oddsParts(extremeOddsRecord(allTimeData, false, 'min')), cy),
    recordShameTile('Longest losing streak', streakParts(longestStreakRecord(seasonData, false)), streakParts(longestStreakRecord(allTimeData, false)), cy),
    recordShameTile('Most crashes in a season', crashesSeasonText(memberCrashesBySeasonRecord(seasonData)), crashesSeasonText(memberCrashesBySeasonRecord(allTimeData)), cy),
    recordShameTile('Most MM Killers in a season', mmKillersSeasonText(mmKillersBySeasonRecord(seasonData)), mmKillersSeasonText(mmKillersBySeasonRecord(allTimeData)), cy),
    recordShameTile('Most Lonesome Loser in a season', lonesomeSeasonText(lonesomeLoserBySeasonRecord(seasonData)), lonesomeSeasonText(lonesomeLoserBySeasonRecord(allTimeData)), cy),
    recordShameTile('Worst performing team', teamText(worstTeamSeason, currentRoster), teamSeasonText(worstTeamEver), cy),
  ].join('');

  // ---------- Career records: true cumulative career totals - "all-time"
  // is reserved for this row alone; see recordCareerTile's own comment. ----------
  const careerWins = mostWinsRecord(allTimeData);
  const careerCrashes = careerCrashCounts(allTimeData);
  const careerMostMMKills = memberFieldLeaderboard(allTimeData, 'mmKiller');
  const careerFewestMMKills = memberFieldMinLeaderboard(allTimeData, 'mmKiller', Object.keys(TEAM_MAP));
  const bestFinish = averageFinishRecord(true);
  const worstFinish = averageFinishRecord(false);

  const careerRow = [
    recordCareerTile(
      'Most wins', careerWins ? `${namesOrInitials(careerWins.names)} - ${careerWins.wins.toLocaleString()}` : 'Not enough data yet.',
      'Most crashes', careerCrashes.count ? `${namesOrInitials(careerCrashes.members)} - ${careerCrashes.count}` : 'Not enough data yet.'
    ),
    recordCareerTile(
      'Fewest MM Kills', `${namesOrInitials(careerFewestMMKills.members)} - ${careerFewestMMKills.count}`,
      'Most MM Kills', careerMostMMKills.count ? `${namesOrInitials(careerMostMMKills.members)} - ${careerMostMMKills.count}` : 'Not enough data yet.'
    ),
    recordCareerTile(
      'Best average finish', bestFinish ? `${namesOrInitials(bestFinish.members)} - ${bestFinish.value.toFixed(2)}` : 'Not enough data yet.',
      'Worst average finish', worstFinish ? `${namesOrInitials(worstFinish.members)} - ${worstFinish.value.toFixed(2)}` : 'Not enough data yet.',
      'Only members with two or more years of syndicate membership are eligible for this record.'
    ),
  ].join('');

  // Losing season doesn't have a natural "other scope" counterpart (a
  // season isn't compared against its own best-ever single season), so it
  // stays as a plain, unflipped entry rather than being forced into an
  // ill-fitting front/back pairing.
  const losingSeasonText = losingSeasonRecord(seasonData, 1);
  const extras = losingSeasonText
    ? `<div class="record-list" style="margin-top:16px;"><div class="record-shield record-gold-current"><span>Member with a losing season</span><strong>${escapeHtml(expandMemberCodes(losingSeasonText))}</strong></div></div>`
    : '';

  setTimeout(bindFlipTiles, 0);

  return `<div class="panel"><p class="muted small">Tap a tile to flip between this season and any season.</p>${recordMedalDefs()}<div class="record-rows">
    <p class="record-section-label record-section-good">Honour</p>
    <div class="record-row">${honourRow}</div>
    <p class="record-section-label record-section-bad">Shame</p>
    <div class="record-row">${shameRow}</div>
    <p class="record-section-label record-section-career">Career records</p>
    <div class="record-row record-career-row">${careerRow}</div>
  </div>${extras}</div>`;
}
function recordsColumnHtml(title, data, opts, scope) {
  const minPicks = opts.minPicks || 10;
  const highWin = extremeOddsRecord(data, true, 'max');
  const lowLoss = extremeOddsRecord(data, false, 'min');
  // A live streak shouldn't be truncated just because a new season started -
  // use the full-history trailing streak when this column has one supplied.
  const winStreak = opts.trailingStreakData
    ? currentTrailingStreakRecord(opts.trailingStreakData, true)
    : longestStreakRecord(data, true);
  const items = [];
  items.push(['Highest successful odds', formatOddsRecord(highWin)]);
  items.push(['Lowest unsuccessful odds', formatOddsRecord(lowLoss)]);
items.push(['Longest winning streak', winStreak.streak ? `${winStreak.streak} - ${winStreak.ranges.join(', ')}` : 'Not enough data yet.']);
  if (opts.includeLosingStreak) {
    const loseStreak = longestStreakRecord(data, false);
    items.push(['Longest losing streak', loseStreak.streak ? `${loseStreak.streak} - ${loseStreak.ranges.join(', ')}` : 'Not enough data yet.']);
  }
  if (opts.includeWinPercent) {
    if (opts.perMemberBestSeason) {
      const bestSeason = bestAnnualWinPercentRecord(data, 1);
      if (bestSeason) items.push(['Highest winning percentage', `${pct(bestSeason.success)} (${bestSeason.wins} of ${bestSeason.picks}) - ${bestSeason.season}`]);
      const mostWinsSeason = mostWinsInSeasonRecord(data);
      if (mostWinsSeason) items.push(['Most wins', `${mostWinsSeason.wins.toLocaleString()} - ${mostWinsSeason.season}`]);
    } else {
      const best = bestWinPercentRecord(data, minPicks);
      if (best) {
        const detail = best.sameSample
          ? `${best.wins} wins from ${best.picks.toLocaleString()} picks`
          : best.tied.map(x => `${x.name} ${x.wins}/${x.picks}`).join(', ');
        items.push(['Highest winning percentage', `${best.names.join(', ')} - ${pct(best.success)} (${detail})`]);
      }
      const mostWins = mostWinsRecord(data);
      if (mostWins) items.push(['Most wins', `${mostWins.names.join(', ')} - ${mostWins.wins.toLocaleString()}`]);
    }
  }
  if (opts.includeLosingSeason) {
    const losingSeason = losingSeasonRecord(data, minPicks);
    if (losingSeason) items.push(['Member with a losing season', losingSeason]);
  }
  if (opts.includeCrashesThisYear && isPastSeasonHalfway(data)) {
    const crashesThisYear = memberCrashesBySeasonRecord(data);
    if (crashesThisYear) items.push(['Most crashes this year', `${crashesThisYear.member} - ${crashesThisYear.crashes}`]);
  }
  if (opts.includeSyndicateEvents) {
    const mmKillers = memberFieldLeaderboard(data, 'mmKiller');
    if (mmKillers.count) items.push(['Most MM Killers', `${mmKillers.count} - ${mmKillers.members.join(', ')}`]);
    const lonesome = fieldEventTotal(data, 'lonesomeLoser');
    if (lonesome.total) items.push(['Lonesome Loser(s)', `${lonesome.total} - ${lonesome.names.join(', ')}`]);
    const tierCrashers = tierCrasherCount(data);
    if (tierCrashers) items.push(['Tier Crashers (all members crash)', `${tierCrashers}`]);
    const perfectRounds = perfectRoundCount(data);
    if (perfectRounds) items.push(['Perfect Rounds (all members successful)', `${perfectRounds}`]);
  }
  if (opts.includeAnnualBest) {
    const bestAnnual = bestAnnualWinPercentRecord(data, minPicks);
    if (bestAnnual) items.push(['Highest annual winning percentage', `${bestAnnual.member} - ${pct(bestAnnual.success)} (${bestAnnual.wins} of ${bestAnnual.picks}) - ${bestAnnual.season}`]);
    // Static - IMs aren't tracked in the Sheet, so this is a manually
    // maintained figure rather than something computed from the data.
    items.push(['Highest IM Winnings', 'TP - $2,595']);
    const worstCrashes = memberCrashesBySeasonRecord(data);
    if (worstCrashes) items.push(['Most crashes in a syndicate year', `${worstCrashes.member} - ${worstCrashes.crashes} - ${worstCrashes.season}`]);
  }
  const scopeClass = scope === 'current' ? 'record-gold-current' : 'record-gold-alltime';
  return `<div class="panel"><h2>${escapeHtml(title)}</h2><div class="record-list">${items.map(([label, value]) => `<div class="record-shield ${scopeClass}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div></div>`;
}
// ---------- Sole Survivor (v9.0, Dec 2026) ----------
// A round where exactly ONE member's pick won and every other resulted pick
// lost. Rounds are keyed on the parsed date (not the raw string) so
// "7/11/2014" and "07/11/2014" land in the same round, and a round only
// counts once every real pick in it has a result - a live round with one
// early Yes and the rest still pending is never flagged. Minimum field of
// 3 picks so a tiny early-days round can't qualify by accident.
function soleSurvivorRounds(data) {
  const byDay = {};
  data.forEach(r => {
    const d = parseDMY(r.date);
    if (!d) return;
    const k = d.getTime();
    (byDay[k] = byDay[k] || []).push(r);
  });
  const out = [];
  Object.entries(byDay).forEach(([k, picks]) => {
    if (picks.length < 3 || !picks.every(p => p.win || p.loss)) return;
    const wins = picks.filter(p => p.win);
    if (wins.length !== 1) return;
    out.push({ member: wins[0].member, date: new Date(Number(k)), field: picks.length });
  });
  return out.sort((a, b) => b.date - a.date); // newest first
}
function soleSurvivorDate(d, shortYear) {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = shortYear ? String(d.getUTCFullYear()).slice(-2) : d.getUTCFullYear();
  return `${dd}/${mm}/${yy}`;
}
// Front = the Sole Survivor from the biggest field (earliest wins a tie, as
// the first to set it); back = every Sole Survivor with initials and date.
// All-time on both faces - there isn't a meaningful "this season" version
// of something that last happened in 2019. One tight column on the back so
// all entries fit the phone-size tile (172px tall, half-width).
function soleSurvivorTile(data) {
  const list = soleSurvivorRounds(data);
  const icon = `<svg width="21" height="21" viewBox="0 0 24 24" class="record-icon" aria-hidden="true"><path d="${RECORD_TROPHY_PATH}" fill="currentColor"/></svg>`;
  let main = 'None yet';
  let detail = 'Only winner in a round';
  if (list.length) {
    const top = list.reduce((best, r) => (r.field > best.field || (r.field === best.field && r.date < best.date)) ? r : best);
    main = `${top.member} - sole survivor from ${top.field} member MM`;
    detail = soleSurvivorDate(top.date, false);
  }
  const front = `<div class="record-ribbon-shape">${icon}
    <p class="record-tile-label">Sole Survivor</p>
    <p class="record-ribbon-main">${escapeHtml(main)}</p>
    <p class="record-ribbon-detail">${escapeHtml(detail)}</p>
  </div>`;
  const rows = list.length
    ? list.map(r => `<div class="ss-row"><span>${escapeHtml(r.member)}</span><span>${soleSurvivorDate(r.date, true)}</span></div>`).join('')
    : '<p class="record-ribbon-detail">None yet</p>';
  const back = `<div class="record-ribbon-shape ss-face">
    <p class="record-tile-label">Sole Survivors (${list.length})</p>
    <div class="ss-list">${rows}</div>
  </div>`;
  return `<div class="flip-tile record-ribbon-tile record-ribbon-good">
    <div class="flip-inner">
      <div class="flip-face flip-front record-ribbon-front">${front}</div>
      <div class="flip-face flip-back record-ribbon-back">${back}</div>
    </div>
  </div>`;
}
function perfectRoundSeasonParts(count) {
  return count
    ? { main: `${count} Perfect Round${count === 1 ? '' : 's'}`, detail: 'Every member successful' }
    : { main: 'None yet', detail: 'Every member successful in one round' };
}
function perfectRoundBestParts(best) {
  return best.count
    ? { main: `${best.count} Perfect Round${best.count === 1 ? '' : 's'}`, detail: best.seasons.join(', ') }
    : { main: 'None yet', detail: null };
}

function records(data) {
  const cy = currentYear(state.raw);
  const seasonData = recordsPool(true);
  const allTimeData = recordsPool(false);
  const member = state.selectedMember;
  const memberSection = member
    ? recordsColumnHtml(`${member} records`, allTimeData.filter(r => r.member === member), { minPicks: 1, includeWinPercent: true, includeLosingStreak: true, perMemberBestSeason: true }, 'alltime')
    : '';
  const officialRecords = `${recordFlipTilesHtml(seasonData, allTimeData, cy)}${memberSection}`;

  const streakMiniTable = (rows) => sortableMiniTable('bestStreaks', rows.slice(0, 6), [
    { key: 'rank', label: 'Rank', numeric: true, render: r => `<td class="num">${r.rank}</td>` },
    { key: 'name', label: 'Member', render: r => `<td>${escapeHtml(r.name)}</td>` },
    { key: 'endDate', label: 'Period', render: r => `<td>${escapeHtml(streakDateRangeLabel(r.startDate, r.endDate))}</td>` },
    { key: 'streak', label: 'Best streak', numeric: true, render: r => `<td class="num">${r.streak}</td>` },
  ]);
  const highOddsTop6 = (rows) => rows
    .filter(r => r.win && Number.isFinite(r.odds))
    .sort((a, b) => b.odds - a.odds)
    .slice(0, 6)
    .map((r, i) => ({ rank: i + 1, name: r.member, bet: r.name, odds: r.odds, year: r.year }));
  const oddsMiniTable = (rows) => sortableMiniTable('highOdds', rows, [
    { key: 'rank', label: 'Rank', numeric: true, render: r => `<td class="num">${r.rank}</td>` },
    { key: 'name', label: 'Member', render: r => `<td>${escapeHtml(r.name)}</td>` },
    { key: 'bet', label: 'Bet', render: r => `<td>${escapeHtml(r.bet)}</td>` },
    { key: 'odds', label: 'Odds', numeric: true, render: r => `<td class="num">${oddsFmt(r.odds)}</td>` },
    { key: 'year', label: 'Year', numeric: true, render: r => `<td class="num">${escapeHtml(r.year)}</td>` },
  ]);

  // Generic reusable scope toggle: pass tabs as [{ key, label }] and panels
  // as { key: htmlString }. Self-contained per instance (via closest()), so
  // any number of these can sit on one page without interfering.
  const scopeToggle = (tabs, panels) => {
    const nav = tabs.map((t, i) =>
      `<button class="scope-toggle-btn${i === 0 ? ' active' : ''}" data-scope="${t.key}">${escapeHtml(t.label)}</button>`
    ).join('');
    const panelHtml = tabs.map((t, i) =>
      `<div class="mini-table-wrap" data-scope-panel="${t.key}"${i === 0 ? '' : ' style="display:none;"'}>${panels[t.key]}</div>`
    ).join('');
    return `<div class="scope-toggle-group"><div class="scope-toggle">${nav}</div>${panelHtml}</div>`;
  };

  const streaksSection = `<div class="panel standings-panel">
    <h3>Best winning streaks</h3>
    ${celebrationMirrorHtml(MIRROR.winStreaks)}
    ${scopeToggle(
      [{ key: 'alltime', label: 'All-time' }, { key: 'current', label: cy || 'Current season' }],
      { alltime: streakMiniTable(bestStreaks(allTimeData)), current: streakMiniTable(bestStreaks(seasonData)) }
    )}
  </div>`;
  const oddsSection = `<div class="panel standings-panel">
    <h3>Highest winning odds</h3>
    ${celebrationMirrorHtml(MIRROR.recordOdds)}
    ${scopeToggle(
      [{ key: 'alltime', label: 'All-time' }, { key: 'current', label: cy || 'Current season' }],
      { alltime: oddsMiniTable(highOddsTop6(allTimeData)), current: oddsMiniTable(highOddsTop6(seasonData)) }
    )}
  </div>`;

  setTimeout(() => {
    document.querySelectorAll('.scope-toggle-btn').forEach(btn => {
      btn.onclick = () => {
        const group = btn.closest('.scope-toggle-group');
        if (!group) return;
        group.querySelectorAll('.scope-toggle-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const scope = btn.dataset.scope;
        group.querySelectorAll('[data-scope-panel]').forEach(panel => {
          panel.style.display = panel.dataset.scopePanel === scope ? '' : 'none';
        });
      };
    });
  }, 0);

  // Current season only - all-time data has known consistency issues, and
  // ROI-style comparisons are most meaningful measured over a single,
  // complete, comparable season anyway.
  const weightedTally = new Map(memberWinningsTallyOddsWeighted(seasonData).map(r => [r.member, r]));
  const flatTally = new Map(memberFlatBetTally(seasonData).map(r => [r.member, r]));
  const emptyItem = { amount: 0, roi: null };
  const amountCellHtml = (item) => {
    const cls = item.amount > 0 ? 'good' : item.amount < 0 ? 'bad' : '';
    const returnPerDollar = item.roi === null ? null : 1 + item.roi / 100;
    const ratioText = returnPerDollar === null ? '' : ` (${fmtMoney(returnPerDollar)})`;
    return `<td class="num ${cls}">${fmtMoney(item.amount)}${ratioText}</td>`;
  };
  const winningsRows = Object.keys(TEAM_MAP).sort().map(m => {
    const weighted = weightedTally.get(m) || emptyItem;
    const flat = flatTally.get(m) || emptyItem;
    return { member: m, weightedAmount: weighted.amount, weightedItem: weighted, flatAmount: flat.amount, flatItem: flat };
  });
  const winningsTable = teamGroupedMiniTable('memberWinnings', winningsRows, [
    { key: 'member', label: 'Member', render: r => `<td>${escapeHtml(r.member)}</td>` },
    { key: 'weightedAmount', label: 'Odds-weighted (winnings)', numeric: true, render: r => amountCellHtml(r.weightedItem) },
    { key: 'flatAmount', label: '\$10 flat (profit only)', numeric: true, render: r => amountCellHtml(r.flatItem) },
  ]);
  const winningsSection = `<div class="panel standings-panel">
    <h3>Member winnings tally - ${escapeHtml(cy || 'this season')} <span class="info-toggle" onclick="this.closest('h3').parentElement.querySelector('.info-detail').classList.toggle('expanded')" title="More detail">&#9432;</span></h3>
    <p class="muted small">How you've done this season, by two different methods - <strong>Odds-weighted</strong> is gross winnings, <strong>\$10 flat</strong> is profit.</p>
    <p class="muted small info-detail">Odds-weighted: your share of team MM winnings (riskier leg earns more credit) - this is gross winnings, not profit; your 1/3 of the ~\$25 stake per MM isn't subtracted, so it can never go below \$0. \$10 flat (profit only): what you'd have made betting solo at \$10 a pick, ignoring your team entirely - profit only, your stake isn't being returned to you here. The bracketed figure is how much came back for every \$1 involved.</p>
    <div class="mini-table-wrap">${winningsTable}</div>
  </div>`;

  const teamTallyRows = teamWinningsTally(seasonData);
  const teamTable = sortableMiniTable('teamWinnings', teamTallyRows, [
    { key: 'team', label: 'Team', render: t => `<td>${escapeHtml(t.team)}</td>` },
    { key: 'payout', label: 'YTD Winnings', numeric: true, render: t => `<td class="num ${t.payout > 0 ? 'good' : ''}">${fmtMoney(t.payout)}</td>` },
    { key: 'amount', label: 'Net', numeric: true, render: t => amountCellHtml(t) },
  ]);
  const teamRoiSection = `<div class="panel standings-panel">
    <h3>Team winnings tally - ${escapeHtml(cy || 'this season')} <span class="info-toggle" onclick="this.closest('h3').parentElement.querySelector('.info-detail').classList.toggle('expanded')" title="More detail">&#9432;</span></h3>
    <p class="muted small">YTD Winnings is gross payout; Net is profit after stake.</p>
    <p class="muted small info-detail">If the season ended today, this is how much each team has won or lost. YTD Winnings: total MM payout so far this season, gross - stake not subtracted, so it can never go below \$0. Net: that same payout minus the full \$25 stake for every MM dropped (win or lose). The bracketed figure on Net is how much came back for every \$1 staked.</p>
    <div class="mini-table-wrap">${teamTable}</div>
  </div>`;

  setTimeout(bindPresidentDial, 0);

  return `<div class="page-header"><h1>Records of Honour and Shame</h1></div>${officialRecords}${presidentDialHtml()}<section class="two standings-row">${oddsSection}${streaksSection}</section>${twoPlusClubSectionHtml(seasonData, allTimeData, cy)}<section class="two standings-row">${winningsSection}${teamRoiSection}</section>`;
}

function monthYearLabel(date) {
  if (!date) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function streakDateRangeLabel(startDate, endDate) {
  if (!startDate || !endDate) return '';
  const start = monthYearLabel(startDate);
  const end = monthYearLabel(endDate);
  return start === end ? start : `${start} - ${end}`;
}

function bestStreaks(data) {
  const grouped = groupBy(data, 'member');
  const rows = Object.entries(grouped).map(([member, picks]) => {
    picks.sort(comparePickOrder);
    let best = 0;
    let current = 0;
    let currentStart = null, bestStart = null, bestEnd = null;
    picks.forEach(pick => {
      const d = parseDMY(pick.date);
      if (pick.win) {
        if (current === 0) currentStart = d;
        current += 1;
        if (current > best) {
          best = current;
          bestStart = currentStart;
          bestEnd = d;
        }
      } else if (pick.loss) {
        current = 0;
        currentStart = null;
      }
      // else: N/A result (e.g. immunity-protected) - skip, don't break the streak.
    });
    return { name: member, streak: best, startDate: bestStart, endDate: bestEnd };
  }).sort((a, b) => b.streak - a.streak || a.name.localeCompare(b.name));
  return rank(rows);
}

function search(data) {
  const f = state.filters;
  const memberOptions = uniq(state.raw.map(r => r.member));
  const groupOptions = uniq(state.raw.map(r => r.group));
  const betTypeOptions = uniq(state.raw.map(r => r.betTypeGroup));
  const yearOptions = uniq(state.raw.map(r => r.year));

  const selectHtml = (key, label, options, current) =>
    `<label>${escapeHtml(label)}<select data-filter-key="${key}"><option value="">All</option>${options.map(o => `<option value="${escapeHtml(o)}"${o === current ? ' selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select></label>`;

  const oddsSelectHtml = () =>
    `<label>Odds<select data-filter-key="odds"><option value="">All</option>${ODDS.map(o => `<option value="${o[0]}"${o[0] === f.odds ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></label>`;

  const resultSelectHtml = () =>
    `<label>Result<select data-filter-key="result"><option value="">All</option><option${f.result === 'Win' ? ' selected' : ''}>Win</option><option${f.result === 'Loss' ? ' selected' : ''}>Loss</option></select></label>`;

  const filtersHtml = `<div class="page-header"><h1>Search</h1></div><div class="panel search-filters">
    <div class="search-filters-grid">
      ${selectHtml('member', 'Member', memberOptions, f.member)}
      ${selectHtml('group', 'Sport group', groupOptions, f.group)}
      ${selectHtml('betType', 'Bet type', betTypeOptions, f.betType)}
      ${selectHtml('year', 'Year', yearOptions, f.year)}
      ${oddsSelectHtml()}
      ${resultSelectHtml()}
      <label class="search-text-label">Search text<input data-filter-key="query" type="text" value="${escapeHtml(f.query)}" placeholder="Warriors, Bunnings, McCaw..."></label>
    </div>
    <div class="search-filters-actions">
      <span class="muted" id="searchActiveCount"></span>
      <button type="button" id="searchResetBtn">Reset</button>
    </div>
  </div>`;

  setTimeout(() => {
    updateSearchResults(data);
    document.querySelectorAll('[data-filter-key]').forEach(el => {
      if (el.dataset.bound) return;
      el.dataset.bound = '1';
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        state.filters[el.dataset.filterKey] = el.value;
        // Deliberately NOT calling the global render() here - that would
        // replace this input's own DOM node on every keystroke, which
        // knocks a text input out of focus after every single character
        // typed (the exact bug this was built to avoid). Only the results
        // table and the active-filter count update; every filter control
        // itself stays untouched in the DOM for the life of this page.
        updateSearchResults(filtered());
      });
    });
    const resetBtn = document.getElementById('searchResetBtn');
    if (resetBtn && !resetBtn.dataset.bound) {
      resetBtn.dataset.bound = '1';
      resetBtn.onclick = () => {
        state.filters = { member: '', group: '', betType: '', year: '', odds: '', result: '', query: '' };
        render();
      };
    }
  }, 0);

  return `${filtersHtml}<div id="searchResultsContainer"></div>`;
}

function updateSearchResults(data) {
  const f = state.filters;
  const activeCount = ['member', 'group', 'betType', 'year', 'odds', 'result', 'query'].filter(k => f[k]).length;
  const countEl = document.getElementById('searchActiveCount');
  if (countEl) countEl.textContent = activeCount ? `${activeCount} filter${activeCount === 1 ? '' : 's'} active` : 'No filters active - showing everything, all-time';

  const rows = data.slice(0, 500).map((r, i) => ({
    rank: i + 1,
    name: r.member,
    bet: r.name,
    betType: r.betType,
    sport: r.sport,
    odds: r.odds,
    result: r.result,
    year: r.year,
  }));

  const container = document.getElementById('searchResultsContainer');
  if (!container) return;
  container.innerHTML = `<div class="panel"><h2>Results</h2><p class="muted">${data.length.toLocaleString()} matching pick${data.length === 1 ? '' : 's'}${data.length > 500 ? ' (showing first 500)' : ''}.</p>${table(rows, 'search', [
    { key: 'rank', label: '#', type: 'num' },
    { key: 'name', label: 'Member', primary: true },
    { key: 'bet', label: 'Bet' },
    { key: 'betType', label: 'Bet type' },
    { key: 'sport', label: 'Sport' },
    { key: 'odds', label: 'Odds', type: 'odds' },
    { key: 'result', label: 'Result' },
    { key: 'year', label: 'Year' },
  ])}</div>`;
}

// ----------------------------------------------------------------------
// Financials - current-season fine tracking, plus a historical summary
// sourced directly from Raw_History (already-finalised, never
// recalculated). The escalating fine rule only applies to the current
// season, since past seasons' Fines/Date MM / Fine Paid columns are
// settled historical fact:
//   - A loss increments a per-member consecutive-loss streak; that
//     week's fine is streak x $10.
//   - Any win resets the streak to 0 for that member.
//   - Paying an outstanding fine does NOT reset the streak - only a win
//     does. Summing all unpaid per-week fines together naturally
//     produces the correct cumulative total for an ongoing bad run.
// ----------------------------------------------------------------------

// Current-season fine tracking - a hybrid, resolving the tension between
// two things that are both true:
//   1. Paid fines can legitimately exceed the standard escalation - e.g.
//      an extra $10 for dropping an MM late, or a flat $25 for something
//      else entirely, added on top of (or instead of) the normal crash
//      fine. LS's real $35 on 11/09/2026 is exactly this - not a
//      multiple of $10, so no formula could ever predict it; only the
//      Sheet's own recorded amount, once actually paid, is trustworthy.
//   2. A fine that HASN'T been paid yet often hasn't been entered into
//      the Fines column either (see JF's crash a few weeks back, which
//      sat invisible for exactly this reason) - waiting on that column
//      to be filled in before showing anything means genuinely-owed
//      fines can silently vanish from Outstanding fines indefinitely.
// So: for a PAID fine, the amount shown is whatever the Sheet actually
// recorded (respects real-world extras/adjustments like LS's $35). For
// an UNPAID one, the amount is always the standard escalating formula -
// $10 per consecutive personal loss, capped at $40 on the 4th straight
// loss (at which point the member forfeits a week and the streak resets
// to zero) - computed live regardless of whether column M has anything
// in it yet, so an unpaid fine always shows a predicted amount rather
// than disappearing. The moment "Date MM / Fine Paid" gets filled in,
// that fine drops out of Outstanding entirely and its real recorded
// amount (not the earlier prediction) counts toward fines collected.
function currentSeasonFines(data) {
  const season = currentYear(data);
  const seasonRows = data.filter(r => seasonEqual(r.year, season) && r.result);
  const byMember = new Map();
  seasonRows.forEach(r => {
    if (!byMember.has(r.member)) byMember.set(r.member, []);
    byMember.get(r.member).push(r);
  });

  const results = [];
  byMember.forEach((rows, member) => {
    const sorted = [...rows].sort((a, b) => (parseDMY(a.date) || 0) - (parseDMY(b.date) || 0));
    let streak = 0;
    const fines = [];
    sorted.forEach(r => {
      if (r.win) { streak = 0; return; }
      if (!r.loss) return; // no result yet, or a Stand Down - skip without resetting the streak
      streak += 1;
      const cappedStreak = Math.min(streak, 4);
      // The Syndicate's own rule (confirmed Oct 2026): a fine's amount goes
      // into the Fines column once it's PAID - that's what Crash &
      // Financials totals - and the paid date is optional. So a fine counts
      // as paid when either the amount or a paid date is there. A loss with
      // neither is still owed, shown at the escalation rule's amount.
      const recordedAmount = fineAmountOf(r.row?.Fines);
      const paid = recordedAmount > 0 || Boolean(clean(r.row['Date MM / Fine Paid']));
      const amount = recordedAmount > 0 ? recordedAmount : cappedStreak * 10;
      // paidOn + rowRef are for Acknowledge payment (Oct 2026): paidOn to
      // show when a fine was paid, rowRef so a successful acknowledgement
      // or undo can update this exact row in state.raw straight away,
      // without re-fetching the whole Sheet feed.
      // predicted: no amount in the Sheet yet, so the Hub is showing the
      // escalation rule's amount - flagged so nobody mistakes it for a typo.
      fines.push({ date: r.date, amount, paid, paidOn: clean(r.row['Date MM / Fine Paid']), rowRef: r, predicted: !paid && !(recordedAmount > 0) });
      // Forfeit-and-reset: the 4th consecutive loss is the last one that
      // escalates - the member sits out the following week, and whatever
      // pick they resume with afterward starts a fresh streak rather
      // than continuing to climb past $40.
      if (streak >= 4) streak = 0;
    });
    if (fines.length) {
      const outstanding = fines.filter(f => !f.paid).reduce((sum, f) => sum + f.amount, 0);
      const totalFined = fines.reduce((sum, f) => sum + f.amount, 0);
      results.push({ member, fines, outstanding, totalFined });
    }
  });
  return { season, members: results };
}

// Number of teams sharing the $25/team/week MM cost - assumed 4, matching
// the syndicate's rotating four-team structure. Flagged clearly here since
// it's an assumption, not something confirmed from the data itself.
const MM_COST_TEAM_COUNT = 4;
const MM_COST_PER_TEAM_PER_WEEK = 25;

// Financial summary strip for the Dashboard - three flip-tiles (gross
// revenue, outstanding fines, YTD position), reusing currentSeasonFines()
// (built and validated for the earlier standalone Financials tab, now
// relocated here instead) rather than a separate calculation.
function financialTilesStrip(data, previousSeasonRows) {
  const { season, members } = currentSeasonFines(data);
  const seasonRows = data.filter(r => seasonEqual(r.year, season));

  const mmWinnings = seasonRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
  const allFines = members.flatMap(m => m.fines.map(f => ({ member: m.member, ...f })));
  const finesCollected = allFines.filter(f => f.paid).reduce((sum, f) => sum + f.amount, 0);
  const outstandingFines = allFines.filter(f => !f.paid);
  const totalOutstanding = outstandingFines.reduce((sum, f) => sum + f.amount, 0);
  const grossRevenue = mmWinnings + finesCollected;

  const roundsSoFar = uniq(seasonRows.filter(r => r.result).map(r => r.date)).length;
  const mmCosts = roundsSoFar * MM_COST_TEAM_COUNT * MM_COST_PER_TEAM_PER_WEEK;
  const netPosition = grossRevenue - mmCosts;

  // Same-time-last-year comparison for YTD position, reusing the same
  // round-count-matched previous-season rows already computed for the
  // Wins & losses / Money & people / Odds tiles above (seasonToDateComparison),
  // not a fresh season lookup - keeps "same time last year" consistent with
  // what those other tiles mean by it. Last year's fines/costs use the same
  // $25/team/week methodology as this year, for a like-for-like comparison,
  // not an attempt at exact historical accuracy (which needs real AGM figures).
  let lastYearHint = '';
  if (previousSeasonRows && previousSeasonRows.length) {
    const prevMmWinnings = previousSeasonRows.reduce((sum, r) => sum + (r.mmReturn || 0), 0);
    const prevFinesCollected = previousSeasonRows
      .filter(r => fineAmountOf(r.row?.Fines) > 0)
      .reduce((sum, r) => sum + fineAmountOf(r.row.Fines), 0);
    const prevRounds = uniq(previousSeasonRows.filter(r => r.result).map(r => r.date)).length;
    const prevMmCosts = prevRounds * MM_COST_TEAM_COUNT * MM_COST_PER_TEAM_PER_WEEK;
    const prevNet = prevMmWinnings + prevFinesCollected - prevMmCosts;
    lastYearHint = `vs ${fmtMoney(prevNet)} same time last year`;
  }

  const tile = (colorClass, label, value, hint, backHtml) => `<div class="flip-tile">
    <div class="flip-inner">
      <div class="flip-face flip-front ${colorClass}">
        <p class="tile-label">${escapeHtml(label)}</p>
        <p class="tile-value">${value}</p>
        <p class="tile-hint">${hint}</p>
      </div>
      <div class="flip-face flip-back ${colorClass}">${backHtml}</div>
    </div>
  </div>`;

  const grossBack = `<p class="flip-rationale">MM winnings (${fmtMoney(mmWinnings)}) plus fines collected (${fmtMoney(finesCollected)}) = ${fmtMoney(grossRevenue)}.</p>`;

  const outstandingBack = (outstandingFines.length
    ? `<div class="flip-options-list">${outstandingFines
        .sort((a, b) => (parseDMY(b.date) || 0) - (parseDMY(a.date) || 0))
        .map(f => `<div class="flip-option"><p class="flip-option-header"><span>${escapeHtml(f.member)}</span><span class="flip-rating">${fmtMoney(f.amount)}</span></p><p class="flip-rationale">${escapeHtml(f.date)}</p></div>`)
        .join('')}</div>`
    : `<p class="flip-rationale">No outstanding fines this season - everyone's square.</p>`)
    // Always shown, even when nothing's owing, so a mistaken
    // acknowledgement can still be reached and undone.
    + `<button type="button" class="fine-ack-btn" id="fineAckOpen">Acknowledge payment</button>`;

  const positionCls = netPosition >= 0 ? 'sport-league' : 'sport-nfl';
  const positionBack = `<p class="flip-rationale">MM winnings (${fmtMoney(mmWinnings)}) + fines collected (${fmtMoney(finesCollected)}) - MM costs (${fmtMoney(mmCosts)}, ${MM_COST_TEAM_COUNT} teams &times; ${roundsSoFar} rounds &times; $${MM_COST_PER_TEAM_PER_WEEK}) = ${fmtMoney(netPosition)}.</p>`;

  // Tier Killers / Perfect Rounds - relocated here from the Records page
  // (Aug 2026): both are whole-syndicate events whose raw counts are
  // frequently 0, and they read far more naturally alongside the Hub's
  // other "how's the season going" figures on Dashboard than as two
  // mostly-empty tiles competing for attention on Records. Same
  // recordPlaqueTile/recordMedalDefs machinery Records still uses for
  // its own tiles - unchanged design, just a new home. Scoped the same
  // way Records always scoped these (recordsPool's isRealPick filter),
  // not the raw `data` this function otherwise works from.
  const tkSeasonData = recordsPool(true);
  const tkAllTimeData = recordsPool(false);
  // v9.3 (Dec 2026): Tier Crashers now sits as the last of four compact
  // tiles in the Season outlook row (seasonOutlookPanel), always shown -
  // replaces the old stand-alone plaque that only appeared once a crash
  // had happened this season.
  const tierKillersPanel = seasonOutlookPanel(tkSeasonData, tkAllTimeData);

  setTimeout(bindFlipTiles, 0);
  setTimeout(bindFineAckOpen, 0);

  return `<div class="panel"><h3>Financial position</h3><div class="flip-tile-grid" style="grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));">
    ${tile('sport-football', 'Gross revenue', fmtMoney(grossRevenue), `${fmtMoney(mmWinnings)} winnings + ${fmtMoney(finesCollected)} fines`, grossBack)}
    ${tile('sport-afl', 'Outstanding fines', fmtMoney(totalOutstanding), `${outstandingFines.length} fine${outstandingFines.length === 1 ? '' : 's'} owing`, outstandingBack)}
    ${tile(positionCls, 'YTD position', (netPosition >= 0 ? '+' : '') + fmtMoney(netPosition), lastYearHint, positionBack)}
  </div></div>
  ${tierKillersPanel}`;
}

function pickAssistant(data) {
  const member = state.selectedMember;
  if (!member) {
    bindMemberPicker();
    return `
      <div class="pa-page">
        <div class="page-header">
          <h1>Pick Assistant</h1>
        </div>

        ${memberPickerHtml()}
      </div>
    `;
  }

  const memberRows = data.filter(r => r.member === member);
  const allMemberRows = state.raw
    .filter(r => r.member === member)
    .sort(comparePickOrder);

  const yourPool = patternCandidatePool(memberRows);
  const otherMembersRows = state.raw.filter(r => r.member !== member);
  const syndicatePool = patternCandidatePool(otherMembersRows);
  const yourPatterns = buildYourPatterns(yourPool, allMemberRows);
  const syndicatePatterns = buildSyndicatePatterns(syndicatePool);
  const blendedPatterns = worthWatchingFocusList(yourPatterns, syndicatePatterns);

  const nameOptions = uniq(state.raw.map(r => r.name)).filter(Boolean);
  const betTypeOptions = uniq(state.raw.map(r => r.betType)).filter(Boolean);
  const sportOptions = uniq(state.raw.map(r => competitionFamily(r.sport, r.name))).filter(Boolean);
  const nameToTopSport = mostCommonSportByName(state.raw);

  setTimeout(() => {
    bindFlipTiles();
    bindWorthWatchingRemove();
    const changeLink = document.querySelector('.change-member-link');
    if (changeLink) {
      changeLink.onclick = (e) => {
        e.preventDefault();
        state.selectedMember = null;
        render();
      };
    }
    bindAutocomplete('rateAPickName', 'rateAPickNameList', nameOptions, (value) => {
      const sportInput = document.getElementById('rateAPickSport');
      if (!sportInput || sportInput.value.trim()) return;
      const suggestion = nameToTopSport.get(value);
      if (suggestion) sportInput.value = suggestion;
    });
    bindAutocomplete('rateAPickBetType', 'rateAPickBetTypeList', betTypeOptions);
    bindAutocomplete('rateAPickSport', 'rateAPickSportList', sportOptions);
    const rateBtn = document.getElementById('rateAPickBtn');
    if (rateBtn) {
      rateBtn.onclick = () => {
        const name = clean($('rateAPickName').value) || null;
        const betType = clean($('rateAPickBetType').value) || null;
        const sport = clean($('rateAPickSport').value) || null;
        const oddsRaw = $('rateAPickOdds').value;
        const odds = oddsRaw !== '' && Number.isFinite(Number(oddsRaw)) && Number(oddsRaw) > 1 ? Number(oddsRaw) : null;
        const resultsEl = document.getElementById('rateAPickResults');
        if (!sport || (!odds && !(name && betType))) {
          resultsEl.innerHTML = '<p class="muted small">Fill in at least a sport plus either (odds) or (selection + bet type) to get a rating - the more you fill in, the sharper the rating.</p>';
          return;
        }
        const result = ratePotentialPick(name, betType, sport, odds);
        resultsEl.innerHTML = `
          <div class="pa-rating-signals">
            ${result.signals.map(s => `<p class="pa-rating-signal">${escapeHtml(s.text)}</p>`).join('')}
          </div>
          ${ratingBadgeHtml(result.rating)}
          ${result.lowConfidence ? '<p class="muted small">Small sample size - treat this rating as indicative, not certain.</p>' : ''}
        `;
      };
    }
  }, 0);

  return `
    <div class="pa-page">

      <div class="page-header">
        <h1>Pick Assistant - ${escapeHtml(member)}${MEMBER_NICKNAMES[member] ? ` <span class="muted">"${escapeHtml(MEMBER_NICKNAMES[member])}"</span>` : ''}</h1>
        <p><a href="#" class="change-member-link">Not you?</a></p>
      </div>

      <div class="pa-card">

        <div class="pa-title">THIS WEEK - WORTH WATCHING</div>
        <div class="pa-label">Your picks, syndicate picks, and real-world data, blended and ranked by confidence. Tap a tile for the full story.</div>

        <div class="flip-tile-grid">
          ${blendedPatterns.length ? blendedPatterns.map(item => flipTileHtml(item)).join('') : '<div class="pa-watch">Not enough data yet to identify a strong pattern.</div>'}
        </div>
        ${weekSportsSummaryHtml()}

      </div>

      <div class="pa-card pa-rate-card">
        <div class="pa-title pa-rate-title">RATE YOUR PICK</div>
        <p class="muted small">Type in a pick you're considering and see how it's checked out historically. Nothing here is saved or shared - it's just a lookup.</p>
        <div class="pa-rate-form">
          <label>Selection<span class="pa-autocomplete"><input autocomplete="off" id="rateAPickName" placeholder="Please type e.g. NZ Warriors"><div class="pa-autocomplete-list" id="rateAPickNameList"></div></span></label>
          <label>Bet type<span class="pa-autocomplete"><input autocomplete="off" id="rateAPickBetType" placeholder="Please type e.g. H2H"><div class="pa-autocomplete-list" id="rateAPickBetTypeList"></div></span></label>
          <label>Sport<span class="pa-autocomplete"><input autocomplete="off" id="rateAPickSport" placeholder="Please type e.g. Rugby League (NRL)"><div class="pa-autocomplete-list" id="rateAPickSportList"></div></span></label>
          <label>Odds<input type="number" step="0.01" min="1.01" id="rateAPickOdds" placeholder="Please type e.g. 1.35"></label>
          <button type="button" id="rateAPickBtn">Rate this pick</button>
        </div>
        <div id="rateAPickResults" class="pa-rating-results"></div>
      </div>

`;
}
function insights(data) {
  const scope = insightScopeLabel();
  const cards = smartInsightCards(data);
  return `<div class="panel smart-insights"><h2>Smart insights</h2><p class="muted">${escapeHtml(scope)}</p><div class="insight-list">
${cards.map(card => `<div class="insight ${card.kind || ''}"><span>${escapeHtml(card.label)}</span>${card.valueHtml ? card.valueHtml : `<strong>${escapeHtml(card.value)}</strong>`}${card.detailHtml ? card.detailHtml : `<em>${escapeHtml(card.detail)}</em>`}</div>`).join('')}</div></div>`;
}function smartInsightCards(data) {
  const cards = [];

  if (!data.length) {
    return [
      { label: 'No data', value: '0 picks', detail: 'Adjust or clear filters to generate insights.' }
    ];
  }

  cards.push(memberPerformanceCard(data));
  cards.push(currentFormCard(data));
  cards.push(highConfidenceCard(data));
  cards.push(oddsPerformanceCard(data));

  return cards.filter(Boolean);
}function memberPerformanceCard(data) {
  const rows = aggregate(data, 'member')
    .filter(x => x.picks >= 10)
    .sort((a, b) => b.success - a.success || b.picks - a.picks);

  const career = rows[0];

  const sorted = data.slice().sort(comparePickOrder);
  const last500 = sorted.slice(-500);
  const last1000 = sorted.slice(-1000);

  const recent = rows.map(row => {
    const member500 = last500.filter(r => r.member === row.name);
    const member1000 = last1000.filter(r => r.member === row.name);

    const wins500 = member500.filter(r => r.win).length;
    const wins1000 = member1000.filter(r => r.win).length;

    return {
      name: row.name,
      last500: member500.length ? wins500 / member500.length : 0,
      last1000: member1000.length ? wins1000 / member1000.length : 0,
      picks500: member500.length,
      picks1000: member1000.length
    };
  });

  const best500 = recent
    .filter(x => x.picks500 >= 10)
    .sort((a, b) => b.last500 - a.last500 || b.picks500 - a.picks500)[0];

  const best1000 = recent
    .filter(x => x.picks1000 >= 10)
    .sort((a, b) => b.last1000 - a.last1000 || b.picks1000 - a.picks1000)[0];

  return {
    label: 'Member performance',
    value: '',
      valueHtml:
      '<span class="metric-line"><span class="member-metric"><b>' + (career ? career.name : '-') + '</b> Career: ' + (career ? pct(career.success) : '-') + '</span> | ' +
      '<span class="member-metric"><b>' + (best500 ? best500.name : '-') + '</b> Last 500: ' + (best500 ? pct(best500.last500) : '-') + '</span> | ' +
      '<span class="member-metric"><b>' + (best1000 ? best1000.name : '-') + '</b> Last 1,000: ' + (best1000 ? pct(best1000.last1000) : '-') + '</span></span>',
    detail: ''
  };
}
function currentFormCard(data) {
    const rows = groupBy(data, 'member');

  const members = Object.entries(rows).map(([member, picks]) => {
    const recent = picks.slice().sort(comparePickOrder).slice(-12);
    const wins = recent.filter(r => r.win).length;

    return {
      member,
      picks: recent.length,
      wins,
      success: recent.length ? wins / recent.length : 0
    };
  })
  .filter(x => x.picks >= 5)
  .sort((a, b) => b.success - a.success || b.wins - a.wins);

  const top = members[0];

  if (!top) {
    return {
      label: 'Current form',
      value: '-',
      detail: 'Not enough recent picks.'
    };
  }

  return {
    label: 'Current form',
    value: top.member,
    detail: `${top.wins}/${top.picks} wins in last ${top.picks} picks (${pct(top.success)})`
    };
}
    function highConfidenceCard(data) {
  // Threshold now matches confidence()'s own "High" tier (50+ picks)
  // rather than an arbitrary 100 - previously this card demanded double
  // the sample size that everywhere else on the Hub already calls "High
  // confidence" (Stats' tables, member records), so a sport could be
  // labelled High confidence on Stats while not even qualifying to be
  // featured here.
  const sportRows = aggregate(data, 'group')
    .filter(x => x.picks >= 50)
    .sort((a, b) => b.success - a.success || b.picks - a.picks);

  const betTypeRows = aggregate(data, 'betTypeGroup')
    .filter(x => x.picks >= 50)
    .sort((a, b) => b.success - a.success || b.picks - a.picks);

  const sport = sportRows[0];
  const betType = betTypeRows[0];

  return {
    label: 'Best Sports and Bet Type (high confidence)',
    value: '',
    valueHtml: `
      <span class="metric-line"><strong>Sport</strong>: ${sport ? `${sport.name} ${pct(sport.success)} from ${sport.picks.toLocaleString()} picks` : 'No high-confidence sport'} | <strong>Bet type</strong>: ${betType ? `${betType.name} ${pct(betType.success)} from ${betType.picks.toLocaleString()} picks` : 'No high-confidence bet type'}</span>
    `,
    detail: ''
  };
}
function oddsPerformanceCard(data) {
  const bands = [];

  for (let start = 1.01; start < 2.00; start += 0.10) {
    const lower = Number(start.toFixed(2));
    const upper = Number(Math.min(2.00, start + 0.09).toFixed(2));
    const picks = data.filter(r => r.odds >= lower && r.odds <= upper);
    const wins = picks.filter(r => r.win).length;

    if (picks.length >= 10) {
      const success = wins / picks.length;
      const implied = picks.reduce((sum, r) => sum + (1 / r.odds), 0) / picks.length;

      bands.push({
        label: `${lower.toFixed(2)}-${upper.toFixed(2)}`,
        picks: picks.length,
        success,
        implied,
        difference: success - implied
      });
    }
  }

  const twoPlus = data.filter(r => r.odds >= 2);
  const twoPlusWins = twoPlus.filter(r => r.win).length;

  if (twoPlus.length >= 10) {
    const success = twoPlusWins / twoPlus.length;
    const implied = twoPlus.reduce((sum, r) => sum + (1 / r.odds), 0) / twoPlus.length;

    bands.push({
      label: '2.00+',
      picks: twoPlus.length,
      success,
      implied,
      difference: success - implied
    });
  }

  const top = bands.sort((a, b) =>
    b.difference - a.difference || b.picks - a.picks
  )[0];

  if (!top) {
    return {
      label: 'Odds performance',
      value: '-',
      detail: 'Not enough picks within the odds ranges.'
    };
  }

  const points = (top.difference * 100).toFixed(1);

  return {
    label: 'Odds performance',
    value: top.label,
    detail: `${pct(top.success)} actual | ${pct(top.implied)} implied | ${points >= 0 ? '+' : ''}${points} pts | ${top.picks} picks`
  };
}
function highestWinCard(data, label) {
  const top = data.filter(r => r.win && Number.isFinite(r.odds)).sort((a, b) => b.odds - a.odds)[0];
  if (!top) return { label, value: '-', detail: 'No winning pick in this filter.' };
  return { label, value: oddsFmt(top.odds), detail: `${top.member} - ${top.name || top.sport || 'Unknown pick'} (${top.year || '-'})` };
}

// ----------------------------------------------------------------------
// Pattern detection helpers (used by "Worth Watching" on Pick Assistant)
// ----------------------------------------------------------------------

// Pulls a numeric line/handicap value out of a bet type string, e.g.
// "12.5 point start" -> 12.5. Returns null when no number is present.
// A negative point start (favourite, must win by more than the number) and
// a positive one (underdog, gets that cushion) are opposite situations on
// the signed number line - going MORE negative is a HEAVIER favourite
// requirement (harder), while going MORE positive is a MORE generous
// cushion (easier). So "at least as tough as this line" means >= for a
// positive threshold (bigger cushion or more) but <= for a negative one
// (bigger favourite ask or more) - not the same direction for both.
function pointStartQualifies(value, threshold) {
  return threshold >= 0 ? value >= threshold : value <= threshold;
}
function pointStartDirectionWord(threshold) {
  return threshold >= 0 ? 'higher' : 'lower';
}

function parsePointValue(betType) {
  // Anchored to the start, since every real bet-type string has the point
  // value leading (e.g. "-6.5 point start", "12.5 point start and Total
  // Combined points under 37.5") - a leading minus sign was previously
  // being dropped entirely, silently merging "-6.5 point start" (favourite,
  // must win by more than 6.5) with "6.5 point start" (underdog, gets a
  // 6.5 cushion) as if they were the same bet. They aren't: one is much
  // harder to hit than the other. Everywhere downstream that compares
  // these values (thresholdsFromPool, Rate Your Pick) already works
  // correctly on a signed number line once it actually receives one - the
  // bug was contained entirely to this one regex not capturing the sign.
  const match = String(betType || '').match(/^(-?\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

// Wilson lower-bound score: a statistically sound way to rank success
// rates without an arbitrary minimum-picks cutoff. A small sample gets
// pulled back toward 50% (so a lucky 1-from-1 can't outrank a proven
// 45-from-50), while a large reliable sample scores close to its raw
// success rate. Nothing is excluded - everything is just ranked fairly.
function wilsonLowerBound(wins, picks, z = 1.96) {
  if (!picks) return 0;
  const phat = wins / picks;
  const denominator = 1 + (z * z) / picks;
  const numerator = phat + (z * z) / (2 * picks) - z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * picks)) / picks);
  return numerator / denominator;
}

function byBestStory(a, b) {
  return wilsonLowerBound(b.wins, b.picks) - wilsonLowerBound(a.wins, a.picks);
}

// A rotation seed that changes on every page load, not once a week - a
// tied pattern used to only take its turn once every 7 days (via an ISO
// week number), which read as stale between refreshes even when there
// genuinely was something else to show. Date.now() is called once per
// render, so it's stable for the duration of a single page view but
// different on every actual refresh. This only ever affects candidates
// that are GENUINELY tied on rating - a clear leader with nothing else
// sharing its rating still never rotates, refresh or not, since there's
// nothing to take turns with.
function rotationSeed() {
  return Date.now();
}

// Takes a list already sorted best-first, groups consecutive entries that
// share the same rounded rating (ratingFn) into tiers, and rotates the
// order within each tier using the rotation seed - so near-equally-rated
// patterns take turns filling a slot refresh to refresh instead of the
// single highest-rated one permanently crowding out the rest. A clear
// leader with no other candidate sharing its rating is never displaced,
// and which candidate fills a given round only ever changes among genuine
// ties.
function applyWeeklyRotation(sortedList, ratingFn, weekSeed) {
  const result = [];
  let i = 0;
  while (i < sortedList.length) {
    let j = i + 1;
    while (j < sortedList.length && ratingFn(sortedList[j]) === ratingFn(sortedList[i])) j++;
    const tier = sortedList.slice(i, j);
    if (tier.length > 1) {
      const offset = weekSeed % tier.length;
      result.push(...tier.slice(offset), ...tier.slice(0, offset));
    } else {
      result.push(tier[0]);
    }
    i = j;
  }
  return result;
}

// Groups rows by an arbitrary composite key and returns picks/wins/success
// per group, alongside a human-readable label for each group. Also tracks
// the most recent pick date and average odds per group, so callers can
// filter stale patterns and show value context.
function aggregateComposite(rows, keyFn, labelFn) {
  const map = new Map();
  rows.forEach(row => {
    const key = keyFn(row);
    if (!key) return;
    if (!map.has(key)) map.set(key, { key, label: labelFn(row), picks: 0, wins: 0, oddsSum: 0, lastDate: null, firstDate: null, group: row.group || null, betTypeGroup: row.betTypeGroup || null });
    const item = map.get(key);
    item.picks += 1;
    if (row.win) item.wins += 1;
    if (Number.isFinite(row.odds)) item.oddsSum += row.odds;
    const d = parseDMY(row.date);
    if (d && (!item.lastDate || d > item.lastDate)) item.lastDate = d;
    if (d && (!item.firstDate || d < item.firstDate)) item.firstDate = d;
  });
  return [...map.values()].map(item => ({
    ...item,
    success: item.picks ? item.wins / item.picks : 0,
    avgOdds: item.picks ? item.oddsSum / item.picks : 0,
  }));
}

// A pattern is only shown if it's active within the current season or the
// one immediately before it - anchored to real season boundaries (not an
// arbitrary day count), so we're not leaning on a pattern that's gone
// completely quiet for a full season or more.
function recencyCutoffDate() {
  const cy = currentYear(state.raw);
  const prevSeason = previousSeasonOf(cy);
  const cutoffSeason = prevSeason || cy;
  const cutoffYear = seasonStart(cutoffSeason);
  if (!Number.isFinite(cutoffYear) || cutoffYear < 0) return null;
  return new Date(Date.UTC(cutoffYear, 0, 1));
}

function isPatternRecentEnough(lastDate, cutoffDate) {
  if (!lastDate) return false;
  if (!cutoffDate) return true;
  return lastDate.getTime() >= cutoffDate.getTime();
}

// Team + exact bet type combos, e.g. "Gold Coast Titans (12.5 point start)".
// Scoped by sport group too, not just name - the same name can exist across
// different sports (e.g. "Ireland" in rugby vs football), and without this
// their results would silently blend into one misleading number.
function comboCandidates(rows) {
  return aggregateComposite(
    rows,
    r => (r.name && r.betType && r.group) ? `${r.name}||${r.group}||${r.betType}` : null,
    r => `${r.name} (${r.group}) - ${r.betType}`
  ).map(c => ({
    ...c,
    team: c.label.split(' (')[0],
    family: c.betTypeGroup === 'Point Starts' ? `points||${c.label.split(' (')[0]}||${c.group}` : c.key,
  }));
}

// "X point start or higher" thresholds, optionally scoped to one team (and,
// when scoped to a team, its sport group too - see comboCandidates for why).
function thresholdsFromPool(pool, teamName, sportGroupName) {
  if (!pool.length) return [];
  const thresholds = uniq(pool.map(r => parsePointValue(r.betType))).sort((a, b) => a - b);
  return thresholds.map(t => {
    const subset = pool.filter(r => pointStartQualifies(parsePointValue(r.betType), t));
    const wins = subset.filter(r => r.win).length;
    const dates = subset.map(r => parseDMY(r.date)).filter(Boolean);
    const lastDate = dates.length ? new Date(Math.max(...dates.map(d => d.getTime()))) : null;
    const firstDate = dates.length ? new Date(Math.min(...dates.map(d => d.getTime()))) : null;
    const avgOdds = subset.reduce((s, r) => s + (r.odds || 0), 0) / (subset.length || 1);
    const direction = pointStartDirectionWord(t);
    const label = teamName
      ? `${teamName} (${sportGroupName ? sportGroupName + ' - ' : ''}${t} point start or ${direction})`
      : sportGroupName
        ? `${t} point start or ${direction} (${sportGroupName})`
        : `${t} point start or ${direction}`;
    return {
      key: `points||${teamName || 'all'}||${sportGroupName || 'all'}||${t}`,
      // Every threshold for the same team+sport (or the same sport overall)
      // is really one underlying pattern viewed at different cutoffs, not
      // several independent ones - "6.5+", "9.5+" and "12.5+" overlap
      // heavily. Grouped under one family so only the best-scoring
      // threshold in each family survives deduplication.
      family: `points||${teamName || 'all'}||${sportGroupName || 'all'}`,
      label,
      team: teamName || null,
      group: sportGroupName || null,
      picks: subset.length,
      wins,
      success: subset.length ? wins / subset.length : 0,
      avgOdds,
      firstDate,
      lastDate,
    };
  });
}

// Convenience wrapper for callers with an already-small dataset (a recent
// picks window, a post-streak subset) where filtering from raw rows each
// call is cheap. patternCandidatePool below avoids this path for its
// per-team+sport loop, since that would mean re-scanning the full row set
// once per distinct team+sport combination.
function pointThresholdCandidates(rows, teamName, sportGroupName) {
  const pool = rows.filter(r =>
    r.betTypeGroup === 'Point Starts' &&
    parsePointValue(r.betType) !== null &&
    (!teamName || r.name === teamName) &&
    (!sportGroupName || r.group === sportGroupName)
  );
  return thresholdsFromPool(pool, teamName, sportGroupName);
}

// ----------------------------------------------------------------------
// Real-world pattern detection - streaks, home/away splits, and scoring
// rates mined from complete match history (state.realWorldGames), entirely
// independent of the syndicate's own pick history. This is what lets a
// pattern like "Man City have scored 2+ in 15 of their last 15 home games"
// surface even if nobody in the syndicate has ever picked Man City.
//
// Every pattern here is scored using the same wilsonLowerBound() already
// used for syndicate patterns above - "10 wins from 10" rates higher than
// "5 wins from 5" despite both being 100%, because the larger sample
// carries more genuine statistical weight. Ratings are always expressed on
// a 1-10 scale here (as opposed to the syndicate side's 1-5 fire rating),
// matching the confirmed Worth Watching design.
// ----------------------------------------------------------------------

// A team's chronological game log, from that team's own perspective (for,
// against, venue), built once per team from the sport's full game list.
function realWorldTeamLog(games, team) {
  const log = [];
  games.forEach(g => {
    if (!g.dateObj) return;
    if (g.home_team === team) {
      log.push({ date: g.dateObj, for: g.home_score, against: g.away_score, venue: 'home' });
    } else if (g.away_team === team) {
      log.push({ date: g.dateObj, for: g.away_score, against: g.home_score, venue: 'away' });
    }
  });
  log.sort((a, b) => a.date - b.date);
  return log;
}

// A team only counts as "currently active" if their most recent real-world
// game is within a season-appropriate window, not just however long ago
// they last played at all. Without this, a relocated/renamed franchise
// (e.g. San Diego Chargers, who stopped existing under that name after the
// 2016 season) can surface a years-stale "current" streak as if it were
// live and actionable - this was caught and fixed during prototyping.
const REAL_WORLD_STALENESS_DAYS = 400;
function isRealWorldTeamCurrent(log) {
  if (!log.length) return false;
  const daysSince = (Date.now() - log[log.length - 1].date.getTime()) / 86400000;
  return daysSince <= REAL_WORLD_STALENESS_DAYS;
}

// Maps a Wilson lower-bound score onto a 1-10 display rating, used
// consistently across all three Worth Watching sources (your picks,
// syndicate picks, real-world data) so a "7" always means the same thing
// regardless of which source it came from - previously syndicate patterns
// showed a raw success % while real-world patterns showed this 1-10 scale,
// which weren't directly comparable at a glance.
function wilsonRating(successes, total) {
  const wilson = wilsonLowerBound(successes, total);
  return Math.max(1, Math.min(10, Math.round(1 + wilson * 9)));
}

// Mirrors wilsonLowerBound's logic in reverse - the conservative UPPER
// estimate of a win rate, used to flag a red-flag pattern only when even
// the most generous realistic reading of the data still comes out poor.
// Equivalent to 1 - wilsonLowerBound(losses, picks), since the upper
// bound on wins is the mathematical complement of the lower bound on
// losses for the same sample.
function wilsonUpperBound(wins, picks, z = 1.96) {
  if (!picks) return 1;
  return 1 - wilsonLowerBound(picks - wins, picks, z);
}

// A pattern only qualifies as "red flag" if even its Wilson UPPER bound -
// the most generous realistic reading of a small sample - is still a
// poor win rate. This is the deliberate inverse of how good patterns are
// scored (their conservative LOWER bound still has to clear a bar);
// here the conservative bound runs the other way, so a red flag means
// "confidently bad", not just an unlucky short run that could easily
// turn around with one or two results.
const MAX_REDFLAG_UPPER_BOUND = 0.40;
const MIN_REDFLAG_PICKS = 12;
function redFlagCandidatePool(rows) {
  rows = rows.filter(isRealPick).filter(r => r.win || r.loss);
  const cutoffDate = recencyCutoffDate();
  return comboCandidates(rows)
    .filter(c => isPatternRecentEnough(c.lastDate, cutoffDate))
    .filter(c => c.picks >= MIN_REDFLAG_PICKS)
    .map(c => ({ ...c, upperBound: wilsonUpperBound(c.wins, c.picks) }))
    .filter(c => c.upperBound <= MAX_REDFLAG_UPPER_BOUND)
    .sort((a, b) => a.upperBound - b.upperBound);
}

// Worth Watching per-member tile dismissal - browser-only (localStorage),
// deliberately not written back to the Sheet (a real backend addition
// that was considered and set aside for now). Scoped to whichever member
// is currently selected, so one member dismissing a tile doesn't hide it
// for everyone else. Known, accepted limitations: this doesn't follow a
// member across devices/browsers; iOS Safari in particular can clear
// storage for a site nobody's opened in about a week, which happens to
// land close to the same week a dismissal would have expired anyway
// (mostly harmless); and a link opened inside a group-chat app's built-in
// browser (rather than the device's normal browser) often doesn't share
// storage with - or aggressively clears - the regular browser, so a
// dismissal may not persist at all in that case.
const DISMISS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
function dismissStorageKey(member) {
  return `iq2gq_dismissed_${member || 'anon'}`;
}
function readDismissedTiles(member) {
  try {
    const raw = localStorage.getItem(dismissStorageKey(member));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const pruned = {};
    Object.entries(parsed).forEach(([key, expiry]) => {
      if (typeof expiry === 'number' && expiry > now) pruned[key] = expiry;
    });
    return pruned;
  } catch (err) {
    return {};
  }
}
function isTileDismissed(dismissedMap, dismissKey) {
  return Object.prototype.hasOwnProperty.call(dismissedMap, dismissKey);
}
function dismissTile(member, dismissKey) {
  try {
    const current = readDismissedTiles(member);
    current[dismissKey] = Date.now() + DISMISS_WINDOW_MS;
    localStorage.setItem(dismissStorageKey(member), JSON.stringify(current));
  } catch (err) {
    // localStorage unavailable (private browsing, storage quota, etc.) -
    // fail silently rather than breaking the page; worst case, the tile
    // just doesn't stay hidden after a refresh.
  }
}

// The break-even price for a pattern, using the same conservative Wilson
// lower-bound estimate as the rating itself (not the raw observed rate,
// which would overstate confidence for a small sample). Betting at any
// odds above this represents positive expected value relative to what
// this pattern has actually demonstrated - "the ideal odds to maximise
// value while keeping the rating where it's at" is exactly this number:
// go lower and the edge the rating represents is given back to the price;
// go higher and there's genuine value beyond what the pattern requires.
function fairOddsFromWinRate(successes, total) {
  const wilson = wilsonLowerBound(successes, total);
  if (wilson <= 0) return null;
  return Math.round((1 / wilson) * 100) / 100;
}

function findStreakPatterns(games, sport, minLength = 5) {
  const teams = new Set();
  games.forEach(g => { if (g.home_team) teams.add(g.home_team); if (g.away_team) teams.add(g.away_team); });
  const patterns = [];
  teams.forEach(team => {
    const log = realWorldTeamLog(games, team);
    if (!isRealWorldTeamCurrent(log)) return;
    let lastResult = null, streak = 0;
    for (let i = log.length - 1; i >= 0; i--) {
      const g = log[i];
      if (g.for == null || g.against == null) continue;
      const result = g.for > g.against ? 'W' : g.for < g.against ? 'L' : 'D';
      if (lastResult === null) { lastResult = result; streak = 1; }
      else if (result === lastResult) { streak += 1; }
      else break;
    }
    // Only winning streaks are surfaced as a standalone pick. A losing
    // streak isn't actionable without knowing who the team plays next (see
    // the parked opponent-substitution feature) - showing it here would
    // read as "back this team", which is the opposite of what a losing
    // streak actually supports. Backing a team on a genuine cold run stays
    // out of Worth Watching until that opponent lookup exists.
    if (lastResult === 'W' && streak >= minLength) {
      patterns.push({
        sport, team, type: 'streak', pick: team, betOption: 'H2H',
        rationale: `${team} have won their last ${streak} in a row.`,
        rating: wilsonRating(streak, streak), fairOdds: fairOddsFromWinRate(streak, streak),
      });
    }
  });
  return patterns;
}

// Home/away, scoring and margin trends (rule set 2026-12-03): a trend
// starts at 5 of the last 6 games and grows for as long as the team keeps
// it up - the LONGEST recent run that still qualifies is the one reported
// ("15 of their last 17"). Up to 10 games it needs 5-in-6 form (83.3%+);
// above 10 games it must stay at 88% or better. The usual rating bar
// (WORTH_WATCHING_MIN_RATING) still applies on top, so a short 5-of-6 run
// only shows once its rating reaches 6 - checked against results since
// 2015 before choosing this, see the 2026-12-03 calibration notes.
const TREND_MIN_GAMES = 6;
const TREND_SHORT_RUN_MAX_GAMES = 10;
const TREND_SHORT_RUN_RATE = 5 / 6;
const TREND_LONG_RUN_RATE = 0.88;
// hits: oldest -> newest. Returns { hits, n } for the longest qualifying
// run ending at the most recent game, or null.
function longestQualifyingRun(hits) {
  let best = null;
  let count = 0;
  for (let n = 1; n <= hits.length; n++) {
    if (hits[hits.length - n]) count += 1;
    if (n < TREND_MIN_GAMES) continue;
    const need = n <= TREND_SHORT_RUN_MAX_GAMES ? TREND_SHORT_RUN_RATE : TREND_LONG_RUN_RATE;
    if (count / n >= need - 1e-9) best = { hits: count, n };
  }
  return best;
}

function findHomeAwayPatterns(games, sport) {
  const teams = new Set();
  games.forEach(g => { if (g.home_team) teams.add(g.home_team); if (g.away_team) teams.add(g.away_team); });
  const patterns = [];
  teams.forEach(team => {
    const log = realWorldTeamLog(games, team);
    if (!isRealWorldTeamCurrent(log)) return;
    [['home', 'at home'], ['away', 'away']].forEach(([venue, label]) => {
      const venueGames = log.filter(g => g.venue === venue && g.for != null && g.against != null);
      const run = longestQualifyingRun(venueGames.map(g => g.for > g.against));
      if (run) {
        patterns.push({
          sport, team, type: 'home_away', pick: team, betOption: `H2H (${label})`,
          rationale: `${team} have won ${run.hits} of their last ${run.n} ${label}.`,
          rating: wilsonRating(run.hits, run.n), fairOdds: fairOddsFromWinRate(run.hits, run.n),
        });
      }
    });
  });
  return patterns;
}

// "Notable score" isn't a fixed number - it's calculated per sport from the
// actual distribution of recent scores, so it self-calibrates (e.g. lands
// around 2 goals for football, 30+ points for NFL) without anyone having to
// hand-tune a threshold per sport, and without a single fixed number being
// meaningless for a high-scoring sport or unreachable for a low-scoring one.
function dynamicScoringThreshold(games, windowDays = 365, percentile = 75) {
  const cutoff = Date.now() - windowDays * 86400000;
  const scores = [];
  games.forEach(g => {
    if (!g.dateObj || g.dateObj.getTime() < cutoff) return;
    if (g.home_score != null) scores.push(g.home_score);
    if (g.away_score != null) scores.push(g.away_score);
  });
  if (scores.length < 20) return null;
  scores.sort((a, b) => a - b);
  return scores[Math.floor(scores.length * percentile / 100)];
}

// The syndicate already distinguishes "Total Points" (rugby union, rugby
// league, NRL) from "Total Goals" (football) as the bet-type label for this
// kind of market - matched here rather than inventing a new label.
function scoringBetTypeLabel(sport) {
  return ['EPL', 'La Liga', 'NHL'].includes(sport) ? 'Total Goals' : 'Total Points';
}

function findScoringPatterns(games, sport, threshold) {
  if (threshold == null) return [];
  const teams = new Set();
  games.forEach(g => { if (g.home_team) teams.add(g.home_team); if (g.away_team) teams.add(g.away_team); });
  const patterns = [];
  const betTypeLabel = scoringBetTypeLabel(sport);
  teams.forEach(team => {
    const log = realWorldTeamLog(games, team);
    if (!isRealWorldTeamCurrent(log)) return;
    const played = log.filter(g => g.for != null);
    const run = longestQualifyingRun(played.map(g => g.for >= threshold));
    if (run) {
      patterns.push({
        sport, team, type: 'scoring', pick: team, betOption: `${betTypeLabel} over ${threshold - 0.5}`,
        rationale: `${team} have scored ${threshold}+ in ${run.hits} of their last ${run.n} games.`,
        rating: wilsonRating(run.hits, run.n), fairOdds: fairOddsFromWinRate(run.hits, run.n),
      });
    }
  });
  return patterns;
}

// A team's own winning margin - not the same thing as a true "point start"
// (handicap) bet, which depends on a market-set line I don't have access to
// (the line reflects both teams' relative strength as judged by the market
// at the time, not just one team's own history). What IS honestly
// computable from match results alone is a team's actual margin of
// victory - "have they been winning by X+ consistently" - which the
// syndicate already tracks as a distinct "Winning Margins" bet-type
// category (see betTypeGroup), separate from Point Starts. That's what
// this computes; Point Starts itself isn't attempted here for that reason.
function dynamicMarginThreshold(games, windowDays = 365, percentile = 70) {
  const cutoff = Date.now() - windowDays * 86400000;
  const margins = [];
  games.forEach(g => {
    if (!g.dateObj || g.dateObj.getTime() < cutoff) return;
    if (g.home_score == null || g.away_score == null) return;
    const diff = Math.abs(g.home_score - g.away_score);
    if (diff > 0) margins.push(diff);
  });
  if (margins.length < 20) return null;
  margins.sort((a, b) => a - b);
  return margins[Math.floor(margins.length * percentile / 100)];
}

function findMarginPatterns(games, sport, threshold) {
  if (threshold == null) return [];
  const teams = new Set();
  games.forEach(g => { if (g.home_team) teams.add(g.home_team); if (g.away_team) teams.add(g.away_team); });
  const patterns = [];
  teams.forEach(team => {
    const log = realWorldTeamLog(games, team);
    if (!isRealWorldTeamCurrent(log)) return;
    const played = log.filter(g => g.for != null && g.against != null);
    const run = longestQualifyingRun(played.map(g => (g.for - g.against) >= threshold));
    if (run) {
      patterns.push({
        sport, team, type: 'margin', pick: team, betOption: `Winning Margin over ${threshold - 0.5}`,
        rationale: `${team} have won by ${threshold}+ points/goals in ${run.hits} of their last ${run.n} games.`,
        rating: wilsonRating(run.hits, run.n), fairOdds: fairOddsFromWinRate(run.hits, run.n),
      });
    }
  });
  return patterns;
}

// How recently (in days) the syndicate itself has picked each sport,
// computed from state.raw via REAL_WORLD_SPORT_GROUPS. Used only to make
// pattern *selection* activity-responsive - never to change what a rating
// number means, which stays a pure statistical measure throughout.
function computeActivityBySport() {
  const latestBySport = {};
  state.raw.forEach(r => {
    const group = REAL_WORLD_SPORT_GROUPS[r.sport];
    if (!group) return;
    const d = parseDMY(r.date);
    if (!d) return;
    if (!latestBySport[group] || d > latestBySport[group]) latestBySport[group] = d;
  });
  const activity = {};
  Object.keys(REAL_WORLD_SOURCES).forEach(sport => {
    const latest = latestBySport[sport];
    activity[sport] = latest ? Math.round((Date.now() - latest.getTime()) / 86400000) : Infinity;
  });
  return activity;
}

// Maps a Rate Your Pick "sport" field value (a competitionFamily() label, not
// a raw Sheet Sport tag) onto one of the six real-world data sources. Not
// the same mapping as REAL_WORLD_SPORT_GROUPS above (which keys off raw
// Sheet tags for the activity signal) - competitionFamily deliberately keeps
// old English football tags as an unmerged "mixed competitions" catch-all,
// which still needs to resolve to the EPL/Championship data here.
function realWorldSportForFamily(family) {
  if (!family) return null;
  if (family === 'Super Rugby') return 'Super Rugby';
  if (family === 'Rugby League (NRL)' || family === 'Rugby Union (NRL)') return 'NRL';
  if (family === 'American Football (NFL)') return 'NFL';
  // AFL/NPC: competitionFamily() has no special-case for either, so the
  // family value is just whatever the raw Sheet Sport tag is - "AFL" and
  // "NPC" respectively, per the current syndicate sport list.
  if (family === 'AFL') return 'AFL';
  // competitionFamily() passes these tags through unchanged, so the family
  // is the raw Sheet tag (checked against the full Sport list 2026-09-24).
  if (family === 'NPC' || family === 'Rugby Union (NPC)' || family === 'Rugby Union (Bunnings Warehouse Cup)') return 'NPC';
  if (family === 'Spanish La Liga') return 'La Liga';
  if (family === 'French Top 14') return 'Top 14';
  if (family === 'Rugby League (Super League)') return 'Super League';
  if (family === 'Ice Hockey (NHL)') return 'NHL';
  if (family === 'Basketball (NBA)') return 'NBA';
  if (family === 'Six Nations' || ['Rugby Union (International)', 'Rugby Union (Rugby Championship)', 'Rugby Union (Tri Nations)', 'Rugby Union (Nations Championship)', 'Rugby Union (Autumn Nations Cup)'].includes(family)) return 'Rugby International';
  if (family.startsWith('Football (England Domestic') || family === 'Football (EPL)' || family.includes('English Championship') || family.startsWith('Football (English Domestic')) return 'EPL';
  return null;
}

// Real-world signal(s) for one specific team, for Rate Your Pick. Unlike
// Worth Watching, this deliberately shows whatever's found for the entered
// team - no quality bar, no cap - consistent with Rate Your Pick's existing
// "show everything that's known" philosophy (see comment above
// ratePotentialPick). A boosted effective sample size is applied here (not
// to the rating itself) so that when both a real-world and a syndicate
// signal are present, real-world data pulls the overall 1-5 rating further
// toward itself - reflecting that it's typically the far larger, more
// reliable sample of the two.
const REAL_WORLD_SIGNAL_WEIGHT_MULTIPLIER = 2;
const REAL_WORLD_SIGNAL_WEIGHT_CAP = 100;
function realWorldSignalsForTeam(name, sportFamily, pointStartValue) {
  const sport = realWorldSportForFamily(sportFamily);
  if (!sport || !name) return [];
  const games = state.realWorldGames[sport] || [];
  if (!games.length) return [];
  const log = realWorldTeamLog(games, name);
  if (!log.length) return [];

  const signals = [];
  const current = isRealWorldTeamCurrent(log);
  const staleNote = current ? '' : ` Their last real-world game was a while ago, so treat this as background context rather than current form.`;

  // Win rate: leads with the longest trend the team's history actually
  // supports (up to 30 games), then contrasts into a fixed recent window
  // (10) - previously this was hard-capped at exactly the last 12 games
  // regardless of how much real history existed, so a team with years of
  // data got the same thin sample as one just getting started. Three
  // phrasings depending on whether recent form is stronger, weaker, or in
  // line with the longer trend - "while X, they've Y" only makes sense
  // when there's a genuine contrast to report.
  const availableGames = log.filter(g => g.for != null && g.against != null);
  let recentWindowSize = null, recentWindowPerfect = false;
  if (availableGames.length >= 5) {
    const shortN = Math.min(10, availableGames.length);
    const longN = availableGames.length > shortN ? Math.min(30, availableGames.length) : null;
    const shortSlice = availableGames.slice(-shortN);
    const shortWins = shortSlice.filter(g => g.for > g.against).length;
    const shortSuccess = shortWins / shortN;
    recentWindowSize = shortN;
    recentWindowPerfect = shortWins === shortN;

    let text, success, weightN;
    if (longN) {
      const longSlice = availableGames.slice(-longN);
      const longWins = longSlice.filter(g => g.for > g.against).length;
      const longSuccess = longWins / longN;
      const diff = shortSuccess - longSuccess;
      if (diff > 0.15) {
        text = `While only won ${longWins} of their last ${longN} games, they've won ${shortWins} from their last ${shortN}.`;
      } else if (diff < -0.15) {
        text = `Won ${longWins} of their last ${longN} games, though just ${shortWins} from their last ${shortN}.`;
      } else {
        text = `Won ${longWins} of their last ${longN} games, and ${shortWins} from their last ${shortN} too.`;
      }
      success = longSuccess; weightN = longN; // weight the rating by the more robust longer window
    } else {
      text = `Won ${shortWins} of their last ${shortN} real-world games.`;
      success = shortSuccess; weightN = shortN;
    }
    signals.push({
      text: `${name} ${text}${staleNote}`,
      success, sampleSize: Math.min(weightN * REAL_WORLD_SIGNAL_WEIGHT_MULTIPLIER, REAL_WORLD_SIGNAL_WEIGHT_CAP), source: 'realWorld',
    });
  }

  let lastResult = null, streak = 0;
  for (let i = log.length - 1; i >= 0; i--) {
    const g = log[i];
    if (g.for == null || g.against == null) continue;
    const result = g.for > g.against ? 'W' : g.for < g.against ? 'L' : 'D';
    if (lastResult === null) { lastResult = result; streak = 1; }
    else if (result === lastResult) { streak += 1; }
    else break;
  }
  if ((lastResult === 'W' || lastResult === 'L') && streak >= 2) {
    // A winning streak that's at least as long as a perfect recent window
    // (e.g. a 10-game streak alongside "10 from their last 10") is the
    // same fact stated twice - the streak IS the perfect window, not a
    // separate observation. Only losing streaks, or winning streaks
    // shorter than the recent window (sitting inside a mixed record the
    // win-rate line didn't fully capture), are shown as their own line.
    const redundantWithRecentForm = lastResult === 'W' && recentWindowPerfect && streak >= recentWindowSize;
    if (!redundantWithRecentForm) {
      const word = lastResult === 'W' ? 'won' : 'lost';
      const success = lastResult === 'W' ? 1 : 0;
      signals.push({
        text: `${name} have ${word} their last ${streak} in a row.${staleNote}`,
        success, sampleSize: Math.min(streak * REAL_WORLD_SIGNAL_WEIGHT_MULTIPLIER, REAL_WORLD_SIGNAL_WEIGHT_CAP), source: 'realWorld',
      });
    }
  }

  // Winning margin - now always shown, not just when a point-start bet was
  // entered. When a point value was typed in, uses that exact line (same
  // logic as before: negative = favourite, must win by more than the
  // number; positive = underdog, just needs to lose by less or win
  // outright). Without one, falls back to the same sport-wide dynamic
  // threshold Worth Watching itself uses, framed as a plain "won by more
  // than X" question - so this is useful context even before you've
  // settled on a specific bet type. Average winning margin is the mean
  // margin across games they actually won, not a net figure including
  // losses, since "average winning margin" should read as "when they win,
  // by how much" - see dynamicMarginThreshold's own notes on why this
  // doesn't attempt an actual handicap-line prediction.
  const marginGames = log.filter(g => g.for != null && g.against != null).slice(-10);
  if (marginGames.length >= 5) {
    let marginThreshold, marginNeeded, marginWord;
    if (pointStartValue !== null && pointStartValue !== undefined) {
      marginThreshold = Math.abs(pointStartValue);
      marginNeeded = -pointStartValue;
      marginWord = pointStartValue < 0
        ? `won by more than ${marginThreshold}`
        : `avoided losing by ${marginThreshold} or more (won outright or lost by less)`;
    } else {
      marginThreshold = dynamicMarginThreshold(games);
      marginNeeded = marginThreshold;
      marginWord = marginThreshold != null ? `won by more than ${marginThreshold}` : null;
    }
    if (marginThreshold != null) {
      const hits = marginGames.filter(g => (g.for - g.against) > marginNeeded).length;
      const success = hits / marginGames.length;
      const wonGames = marginGames.filter(g => g.for > g.against);
      const avgMarginText = wonGames.length
        ? ` Average winning margin: ${(wonGames.reduce((sum, g) => sum + (g.for - g.against), 0) / wonGames.length).toFixed(1)} points.`
        : '';
      signals.push({
        text: `${name} have ${marginWord} in ${hits} of their last ${marginGames.length} real-world games.${avgMarginText}${staleNote}`,
        success, sampleSize: Math.min(marginGames.length * REAL_WORLD_SIGNAL_WEIGHT_MULTIPLIER, REAL_WORLD_SIGNAL_WEIGHT_CAP), source: 'realWorld',
      });
    }
  }

  // Scoring/totals - new. Reuses Worth Watching's own sport-wide dynamic
  // threshold (75th percentile of scores over the last year), so a
  // suggested total is self-calibrating per sport rather than a made-up
  // fixed number - a 40+ point threshold makes sense for the NFL, not for
  // a low-scoring sport like Rugby League.
  const scoringGames = log.filter(g => g.for != null).slice(-10);
  if (scoringGames.length >= 5) {
    const threshold = dynamicScoringThreshold(games);
    if (threshold != null) {
      const hits = scoringGames.filter(g => g.for >= threshold).length;
      const success = hits / scoringGames.length;
      signals.push({
        text: `${name} have scored ${threshold}+ in ${hits} of their last ${scoringGames.length} games.${staleNote}`,
        success, sampleSize: Math.min(scoringGames.length * REAL_WORLD_SIGNAL_WEIGHT_MULTIPLIER, REAL_WORLD_SIGNAL_WEIGHT_CAP), source: 'realWorld',
      });
    }
  }

  return signals;
}

// All real-world patterns currently worth showing, across all four sports.
// Never padded to hit a target count - shows however many genuinely clear
// the bar (capped at maxTotal). Sports the syndicate has picked more
// recently get a small, smoothly-scaling discount on the quality bar (never
// on the rating itself), so a sport members are actively engaged with right
// now gets more chances to appear without any manual reconfiguration.
// Groups real-world patterns into bet-type buckets - H2H (streaks and
// home/away splits are both fundamentally win/loss picks), Totals (Points
// or Goals depending on sport), and Winning Margin - then takes turns
// pulling the best-rated pattern from each bucket in round-robin order.
// This is the same round-robin mechanic selectDiversePatterns() already
// uses for syndicate patterns (there, keyed by sport), applied here to bet
// type instead: without it, H2H patterns would naturally dominate the list
// on rating alone, since streaks and home/away splits are statistically
// easier to satisfy than a margin or scoring threshold - not because H2H is
// actually a stronger or more common bet type worth surfacing more often.
function betTypeBucket(pattern) {
  if (pattern.type === 'streak' || pattern.type === 'home_away') return 'H2H';
  if (pattern.type === 'scoring') return 'Totals';
  if (pattern.type === 'margin') return 'Winning Margin';
  return 'Other';
}
function selectDiverseByBetType(candidates, count) {
  const byBetType = new Map();
  candidates.forEach(c => {
    const bucket = betTypeBucket(c);
    if (!byBetType.has(bucket)) byBetType.set(bucket, []);
    byBetType.get(bucket).push(c);
  });
  byBetType.forEach(list => list.sort((a, b) => b.rating - a.rating));
  const buckets = [...byBetType.values()];
  const selected = [];
  for (let round = 0; selected.length < count; round++) {
    let addedThisRound = false;
    for (const list of buckets) {
      if (selected.length >= count) break;
      if (list[round]) { selected.push(list[round]); addedThisRound = true; }
    }
    if (!addedThisRound) break;
  }
  return selected;
}

// Season windows for each real-world data source, used to stop Worth
// Watching from surfacing a sport's patterns once its season has
// genuinely finished for the year. Deliberately a real calendar rather
// than inferring "no game in N days" from the game-history files
// themselves - that approach can't tell a bye week or international
// break apart from a season actually being over, and would keep a
// finished season's patterns showing for however long the gap threshold
// was set to rather than switching off the moment the season ends.
// Manually maintained from each competition's own published dates -
// same upkeep rhythm as PRESIDENTS_DIAL_DATA elsewhere in this file,
// updated whenever a new season's calendar is announced. A sport can
// have more than one window listed (e.g. NRL's current 2026 finals
// stretch and its already-announced 2027 opener); it's "in season" if
// today falls inside ANY of them. If a sport has no entry here at all,
// isSportInSeason() fails OPEN (treats it as in-season) rather than
// silently hiding a sport nobody's gotten around to adding yet.
//
// Confirmed as of Sept 2026, with known gaps flagged inline:
const SPORT_SEASON_WINDOWS = {
  // 2026 season is still live - Grand Final is Sat 26/09/2026 (Fremantle
  // v Brisbane Lions), corrected after initially assuming the season had
  // already finished. Start date here is an ESTIMATE (AFL typically
  // opens mid-March) since only the Grand Final date was actually
  // confirmed - the exact 2026 Round 1 date wasn't given. 2027 window
  // covers Round 1 through the Grand Final, though the detailed
  // round-by-round fixture wasn't published yet at the time these dates
  // were given - only the headline start/end/Grand Final dates.
  AFL: [['12/03/2026', '26/09/2026'], ['17/03/2027', '02/10/2027']],
  // 2026: confirmed through the 4/10/2026 Grand Final. 2027: start date
  // confirmed (28/02/2027 Las Vegas opener), but NO end date has been
  // announced yet - 15/10/2027 here is an ESTIMATE mirroring 2026's
  // regular-season-into-Sept-plus-finals-into-Oct pattern, not a real
  // published date. Replace with the actual 2027 Grand Final date once
  // it's announced.
  NRL: [['01/03/2026', '04/10/2026'], ['28/02/2027', '15/10/2027']],
  // 2026 only - confirmed through the 25/10/2026 Grand Final weekend.
  // 2027 dates have not been announced at all yet; NPC will show as
  // off-season for the whole of 2027 until this gets a real window.
  NPC: [['31/07/2026', '25/10/2026']],
  EPL: [['22/08/2026', '30/05/2027']],
  // Covers regular season through the Super Bowl, not just the regular
  // season alone - the playoffs and Super Bowl are still real games
  // worth pattern-matching on.
  NFL: [['09/09/2026', '14/02/2027']],
  'Super Rugby': [['12/02/2027', '26/06/2027']],
  // ---- Added 2026-09-24. Start dates for 2026-27 come from each file's
  // own first games (La Liga, Top 14) or the leagues' announcements (NHL
  // opening night 29/09/2026, NBA 20/10/2026). End dates marked ESTIMATE
  // follow the previous season's pattern - replace once published.
  'La Liga': [['14/08/2026', '31/05/2027']], // end ESTIMATE
  'Top 14': [['04/09/2026', '30/06/2027']], // end ESTIMATE (final is late June)
  // Grand Final ESTIMATE mid-October; 2027 start ESTIMATE mid-February.
  'Super League': [['12/02/2026', '17/10/2026'], ['11/02/2027', '16/10/2027']],
  NHL: [['29/09/2026', '30/06/2027']], // playoffs end ESTIMATE
  NBA: [['20/10/2026', '25/06/2027']], // Finals end ESTIMATE
  // Tests: Rugby Championship into October, then the Nations Championship
  // November window (finals weekend end of November), then Six Nations
  // (Feb-Mar 2027, dates ESTIMATE). Outside these, no tests are played.
  'Rugby International': [['01/07/2026', '30/11/2026'], ['01/02/2027', '21/03/2027']],
  'Formula 1': [['06/03/2026', '06/12/2026']], // final race ESTIMATE early December
  // PGA Tour's fall events run to mid-December; 2027 ESTIMATE full year.
  'PGA Tour': [['01/01/2026', '13/12/2026'], ['07/01/2027', '13/12/2027']],
};

function isSportInSeason(sport, now = new Date()) {
  const windows = SPORT_SEASON_WINDOWS[sport];
  if (!windows) return true;
  // Compared as NZ calendar dates (picks and bets run on NZ time) - the
  // window dates are NZ dates, and comparing them against the raw clock
  // switched a sport on/off 12-13 hours late here.
  const todayNz = todayUtcMidnight(now);
  return windows.some(([startStr, endStr]) => {
    const start = parseDMY(startStr);
    const end = parseDMY(endStr);
    if (!start || !end) return false;
    return todayNz >= start && todayNz <= end;
  });
}

// ---------- This week's games (added 2026-12-03) ----------
// The daily GitHub job saves the next ~5 weeks of fixtures per sport to
// upcoming_fixtures.json (see scripts/update-sports-data.js). Worth
// Watching only shows a sport - and, for real-world tiles, a team - that
// actually has a game in the next THIS_WEEK_DAYS days, so byes, breaks,
// off-seasons and weeks with no F1 race / golf event drop out without
// anyone updating dates by hand.
//
// Fails safe in both directions:
//  - no file, a file older than FIXTURES_MAX_AGE_DAYS (the job has stopped
//    running), or a sport whose lookup failed (ok=false) -> that sport
//    falls back to SPORT_SEASON_WINDOWS, as before;
//  - a team that never appears in the sport's 5-week list (most likely a
//    spelling the aliases don't cover yet) is judged at sport level rather
//    than hidden - see warnUnmatchedFixtureTeams for spotting those.
// All times in the file are UTC instants, so "the next 7 days" is the same
// window in NZ time; NZ only matters when a date is SHOWN (nzDateLabel).
const UPCOMING_FIXTURES_FILE = 'upcoming_fixtures.json';
const THIS_WEEK_DAYS = 7;
const FIXTURES_MAX_AGE_DAYS = 3;
// A game that kicked off up to this long ago still counts (in progress).
const FIXTURE_IN_PROGRESS_HOURS = 3;

function fixturesFresh(now = new Date()) {
  const generated = state.upcoming && state.upcoming.meta && Date.parse(state.upcoming.meta.generated_at);
  if (!generated) return false;
  return (now.getTime() - generated) / 86400000 <= FIXTURES_MAX_AGE_DAYS;
}

// The sport's full ~5-week fixture list, or null when it can't be trusted
// (-> fall back to season dates).
function sportFixtureList(sport, now = new Date()) {
  if (!fixturesFresh(now)) return null;
  const entry = state.upcoming.sports && state.upcoming.sports[sport];
  if (!entry || !entry.ok || !Array.isArray(entry.games)) return null;
  return entry.games;
}

function fixturesThisWeek(sport, now = new Date()) {
  const list = sportFixtureList(sport, now);
  if (!list) return null;
  const from = now.getTime() - FIXTURE_IN_PROGRESS_HOURS * 3600000;
  const to = now.getTime() + THIS_WEEK_DAYS * 86400000;
  return list.filter(g => {
    const t = Date.parse(g.kickoff);
    return Number.isFinite(t) && t >= from && t <= to;
  });
}

// Sports tracked by name anywhere in the Hub (fixtures, results or season
// dates). A sport outside all three can't be judged, so it's let through.
function isTrackedSport(sport) {
  return Boolean(REAL_WORLD_SOURCES[sport] || RANKED_SOURCES[sport] || SPORT_SEASON_WINDOWS[sport]);
}

function sportPlaysThisWeek(sport, now = new Date()) {
  const games = fixturesThisWeek(sport, now);
  if (games === null) return isSportInSeason(sport, now);
  return games.length > 0;
}

// Team-level check for two-team sports. F1/golf have no teams in the list,
// so they're judged at sport level only.
function teamPlaysThisWeek(sport, team, now = new Date()) {
  if (!team || RANKED_SOURCES[sport]) return sportPlaysThisWeek(sport, now);
  const list = sportFixtureList(sport, now);
  if (list === null) return isSportInSeason(sport, now);
  const involves = g => g.home_team === team || g.away_team === team;
  if (!list.some(involves)) return sportPlaysThisWeek(sport, now); // unknown name - judge the sport, don't hide the team
  return fixturesThisWeek(sport, now).some(involves);
}

// Real-world sports a syndicate/member option belongs to. Team options use
// the Sport tags that team was actually picked under (an All Blacks
// pattern is international rugby, not "any rugby union"); group-wide
// options use the group's sports (GROUP_TO_POOLS).
function optionSports(team, group) {
  if (team) {
    const tags = new Set(state.raw.filter(r => r.name === team && r.group === group).map(r => r.sport));
    const sports = [...new Set([...tags].map(t => REAL_WORLD_SPORT_GROUPS[t]).filter(Boolean))];
    if (sports.length) return sports;
  }
  return poolsForGroup(group).filter(isTrackedSport);
}

// Should a syndicate / your-pattern / red-flag option show this week?
// Untracked sports (cricket, MMA...) can't be checked, so they stay.
function optionPlaysThisWeek(option, now = new Date()) {
  const sports = optionSports(option.team, option.sportLabel);
  if (!sports.length) return true;
  return sports.some(sport => teamPlaysThisWeek(sport, option.team, now));
}

// Console-only check for the first few days after a new season or a team
// rename: fixture names with no match in that sport's results history.
// Each one is a missing teamAliases entry in scripts/update-sports-data.js
// (until it's added, that team is judged at sport level - never hidden).
function warnUnmatchedFixtureTeams() {
  if (!fixturesFresh()) return;
  Object.keys(REAL_WORLD_SOURCES).forEach(sport => {
    const list = sportFixtureList(sport);
    const games = state.realWorldGames[sport] || [];
    if (!list || !list.length || !games.length) return;
    const known = new Set(games.flatMap(g => [g.home_team, g.away_team]));
    const unknown = [...new Set(list.flatMap(g => [g.home_team, g.away_team]))].filter(n => n && !known.has(n));
    if (unknown.length) console.warn(`Upcoming ${sport} fixtures name teams not in its results history (add to teamAliases?): ${unknown.join(', ')}`);
  });
}

// Any date Pick Assistant shows is in NZ time (picks and bets run on it).
// A fixture with no known kick-off time only has TheSportsDB's date, so
// that date is shown as-is rather than shifted (midday UTC is already the
// next morning in NZ, which would show the wrong day).
function nzDateLabel(fixtureOrDate, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  if (fixtureOrDate && fixtureOrDate.time_known === false && fixtureOrDate.date) {
    return new Date(`${fixtureOrDate.date}T00:00:00Z`).toLocaleDateString('en-NZ', { ...opts, timeZone: 'UTC' });
  }
  const when = fixtureOrDate && fixtureOrDate.kickoff ? fixtureOrDate.kickoff : fixtureOrDate;
  return new Date(when).toLocaleDateString('en-NZ', { ...opts, timeZone: 'Pacific/Auckland' });
}
function nzDayKey(fixtureOrDate) {
  return nzDateLabel(fixtureOrDate, { year: 'numeric', month: '2-digit', day: '2-digit' });
}

// Small label on a Worth Watching tile: when its team (or, for F1/golf,
// the next race/tournament) is on this week, in NZ time - "Plays Sat",
// "Plays today", "Race Sun". Only shown when the fixture list actually
// names the game; group-wide tiles (no single team) get no label.
function tilePlaysLabel(tile, now = new Date()) {
  const team = (tile.options && tile.options[0] && tile.options[0].team) || null;
  const sports = isTrackedSport(tile.sportLabel) ? [tile.sportLabel] : optionSports(team, tile.sportLabel);
  let next = null;
  let nextSport = null;
  sports.forEach(sport => {
    const games = fixturesThisWeek(sport, now);
    if (!games) return;
    const ranked = Boolean(RANKED_SOURCES[sport]);
    if (!ranked && !team) return;
    const match = games.find(g => ranked || g.home_team === team || g.away_team === team);
    if (match && (!next || match.kickoff < next.kickoff)) { next = match; nextSport = sport; }
  });
  if (!next) return null;
  const today = nzDayKey(now) === nzDayKey(next);
  const daysAway = (Date.parse(next.kickoff) - now.getTime()) / 86400000;
  const when = today ? 'today'
    : daysAway >= 6 ? nzDateLabel(next, { weekday: 'short', day: 'numeric', month: 'short' })
      : nzDateLabel(next, { weekday: 'short' });
  if (nextSport === 'Formula 1') return `Race ${when}`;
  if (nextSport === 'PGA Tour') return `Final round ${when}`;
  return `Plays ${when}`;
}

// The two lines under Worth Watching: which tracked sports have games this
// week, and which are coming back soon (with when, in NZ time). A sport
// with no usable fixture list is judged by its season dates, the same way
// the tiles are.
const WEEK_SUMMARY_SPORTS = () => [...Object.keys(REAL_WORLD_SOURCES), ...Object.keys(RANKED_SOURCES)];
const BACK_SOON_MAX_DAYS = 120;
function nextStartAfterThisWeek(sport, now = new Date()) {
  const list = sportFixtureList(sport, now);
  const weekEnd = now.getTime() + THIS_WEEK_DAYS * 86400000;
  if (list) {
    const g = list.find(x => Date.parse(x.kickoff) > weekEnd);
    if (g) return { fixture: g, time: Date.parse(g.kickoff) };
  }
  const todayNz = todayUtcMidnight(now);
  const starts = (SPORT_SEASON_WINDOWS[sport] || [])
    .map(([startStr]) => parseDMY(startStr))
    .filter(d => d && d > todayNz)
    .sort((a, b) => a - b);
  return starts.length ? { seasonStart: starts[0], time: starts[0].getTime() } : null;
}
function weekSportsSummary(now = new Date()) {
  const playing = [];
  const backSoon = [];
  WEEK_SUMMARY_SPORTS().forEach(sport => {
    if (sportPlaysThisWeek(sport, now)) { playing.push(sport); return; }
    const next = nextStartAfterThisWeek(sport, now);
    if (!next || (next.time - now.getTime()) / 86400000 > BACK_SOON_MAX_DAYS) return;
    const within5Weeks = (next.time - now.getTime()) / 86400000 <= 35;
    const label = next.fixture
      ? nzDateLabel(next.fixture, within5Weeks ? { day: 'numeric', month: 'short' } : { month: 'short' })
      : next.seasonStart.toLocaleDateString('en-NZ', { month: 'short', timeZone: 'UTC' }); // season dates are NZ dates already
    backSoon.push({ sport, label, time: next.time });
  });
  backSoon.sort((a, b) => a.time - b.time);
  return { playing, backSoon };
}
function weekSportsSummaryHtml(now = new Date()) {
  const { playing, backSoon } = weekSportsSummary(now);
  const lines = [];
  if (playing.length) lines.push(`<p class="ww-week-line"><strong>Playing this week:</strong> ${playing.map(escapeHtml).join(', ')}</p>`);
  if (backSoon.length) lines.push(`<p class="ww-week-line"><strong>Back soon:</strong> ${backSoon.map(b => `${escapeHtml(b.sport)} (${escapeHtml(b.label)})`).join(', ')}</p>`);
  return lines.join('');
}

// Minimum rating for ANY Worth Watching tile (red-flag warnings aside).
// One number, applied the same way to every source and every sport.
const WORTH_WATCHING_MIN_RATING = 6;

// All qualifying real-world patterns for ONE sport. Replaces the old
// all-sports version, which capped the total across every sport at 20 and
// lowered the bar for sports the syndicate had picked recently - both of
// which crowded out sports the syndicate doesn't usually follow, the
// opposite of what Worth Watching is for (decided 2026-09-24).
function realWorldPatternsForSport(sport, maxPerSport = 20) {
  if (!sportPlaysThisWeek(sport)) return [];
  let patterns = [];
  if (RANKED_SOURCES[sport]) {
    patterns = findRankedPatterns(state.rankedEvents[sport] || [], sport);
  } else {
    const games = state.realWorldGames[sport] || [];
    if (!games.length) return [];
    patterns = [
      ...findStreakPatterns(games, sport),
      ...findHomeAwayPatterns(games, sport),
      ...findScoringPatterns(games, sport, dynamicScoringThreshold(games)),
      ...findMarginPatterns(games, sport, dynamicMarginThreshold(games)),
    ];
  }
  return selectDiverseByBetType(
    patterns
      .filter(p => p.rating >= WORTH_WATCHING_MIN_RATING)
      .filter(p => teamPlaysThisWeek(sport, p.team)),
    maxPerSport,
  );
}

// ---------------------------------------------------------------------------
// Finishing-position patterns: Formula 1 and PGA Tour golf
// ---------------------------------------------------------------------------
// "How often has this driver/golfer finished in the top N lately?" - the
// markets these sports are actually bet on (win, podium/top 5, top 10,
// top 20). Rated on the same Wilson scale as every other tile, so a "7"
// means the same thing here as for an NRL home record.
//
// What counts as one of their recent events differs by sport:
// - F1: every driver is entered in every race, so ALL of the last N races
//   count. A race where a driver has no finishing position (retired, or
//   not listed at all) is a miss, not skipped.
// - Golf: players choose their events, so it's the last N events they
//   actually teed off in (from each tournament's Round 1 list). A missed
//   cut or withdrawal counts as a miss.
const RANKED_MARKETS = {
  'Formula 1': [
    { top: 1, label: 'Race winner', phrase: 'won' },
    { top: 3, label: 'Podium finish', phrase: 'finished on the podium in' },
    { top: 10, label: 'Points finish (top 10)', phrase: 'finished in the points in' },
  ],
  'PGA Tour': [
    { top: 1, label: 'Tournament winner', phrase: 'won' },
    { top: 5, label: 'Top 5 finish', phrase: 'finished top 5 in' },
    { top: 10, label: 'Top 10 finish', phrase: 'finished top 10 in' },
    { top: 20, label: 'Top 20 finish', phrase: 'finished top 20 in' },
  ],
};
const RANKED_WINDOW = { 'Formula 1': 12, 'PGA Tour': 12 };
// A competitor must have been in at least one of the sport's last few
// events to count as current - a driver dropped from the grid or a golfer
// who's stopped playing shouldn't surface on old form.
const RANKED_RECENT_EVENTS = { 'Formula 1': 3, 'PGA Tour': 8 };

function findRankedPatterns(events, sport) {
  const markets = RANKED_MARKETS[sport];
  const n = RANKED_WINDOW[sport] || 12;
  if (!markets || events.length < n) return [];
  const recentIds = new Set(events.slice(-(RANKED_RECENT_EVENTS[sport] || 3)).map(e => e.id));
  const isF1 = sport === 'Formula 1';
  const competitors = new Set();
  events.forEach(e => { if (recentIds.has(e.id)) e.results.forEach(r => r.name && competitors.add(r.name)); });
  const patterns = [];
  const rowFor = (e, name) => e.results.find(r => r.name === name);
  // Golf: TheSportsDB only lists players who finished, so a missed cut is
  // invisible in the final result. Only tournaments with an entrant list
  // (from Round 1 - see the data script) are used, so a player's window is
  // the events they actually teed off in and a missed cut counts as a
  // miss. With no entrant lists yet, golf produces no tiles rather than
  // flattering form that skips every missed cut.
  const golfEvents = isF1 ? null : events.filter(e => Array.isArray(e.entrants) && e.entrants.length);
  if (!isF1 && golfEvents.length < n) return [];
  competitors.forEach(name => {
    const window = isF1
      ? events.slice(-n)
      : golfEvents.filter(e => e.entrants.includes(name)).slice(-n);
    if (window.length < n) return;
    const positions = window.map(e => { const r = rowFor(e, name); return r ? r.position : null; });
    markets.forEach(m => {
      const hits = positions.filter(pos => pos != null && pos <= m.top).length;
      const rating = wilsonRating(hits, n);
      if (rating < WORTH_WATCHING_MIN_RATING) return;
      const noun = isF1 ? 'races' : 'events';
      patterns.push({
        sport, team: name, type: `top${m.top}`, pick: name, betOption: m.label,
        rationale: `${name} has ${m.phrase} ${hits} of their last ${n} ${noun}.`,
        rating, fairOdds: fairOddsFromWinRate(hits, n),
      });
    });
  });
  // Several markets can qualify for one driver/golfer - they become one
  // tile with each market listed on its back (consolidateOptions groups
  // by name), same as a team with both a home record and a scoring trend.
  return patterns;
}

// Full candidate pool for a set of rows: team+bet-type combos, point-start
// thresholds (overall and per team+sport), and single-dimension fallbacks.
// No minimum-picks restriction, but patterns whose most recent pick is more
// than ~2 years old are dropped - a team/market can change enough over that
// time that an old pattern isn't something to act on this week.
function patternCandidatePool(rows) {
  // Only resulted picks count toward success rates and Wilson scoring - a
  // pending pick (no win/loss recorded yet) previously still counted in
  // the "picks" denominator with nothing in "wins", which silently treated
  // it as a loss and could unfairly drag down or exclude a genuinely
  // strong pattern until that pick actually resolved.
  rows = rows.filter(isRealPick).filter(r => r.win || r.loss);

  // Point-Starts rows filtered and grouped by team+sport in one pass each,
  // rather than re-scanning the full row set once per distinct combination.
  const pointStartRows = rows.filter(r => r.betTypeGroup === 'Point Starts' && parsePointValue(r.betType) !== null);
  const byTeamGroup = new Map();
  const byGroupOnly = new Map();
  pointStartRows.forEach(r => {
    if (!r.group) return;
    if (!byGroupOnly.has(r.group)) byGroupOnly.set(r.group, []);
    byGroupOnly.get(r.group).push(r);
    if (!r.name) return;
    const key = `${r.name}||${r.group}`;
    if (!byTeamGroup.has(key)) byTeamGroup.set(key, []);
    byTeamGroup.get(key).push(r);
  });
  const perTeamThresholds = [...byTeamGroup.entries()].flatMap(([key, teamRows]) => {
    const [team, group] = key.split('||');
    return thresholdsFromPool(teamRows, team, group);
  });
  // Scoped by sport group, not pooled across every sport - "12.5 point
  // start" means something different in league vs union vs AFL, so pooling
  // them together would be the same conflation the team-name fix addressed.
  const overallThresholds = [...byGroupOnly.entries()].flatMap(([group, groupRows]) =>
    thresholdsFromPool(groupRows, null, group)
  );

  const teamCombos = comboCandidates(rows);
  const teamsCoveredByCombo = new Set(teamCombos.map(c => `${c.team}||${c.group}`));
  const fallback = aggregateComposite(rows, r => r.name && r.group ? `${r.name}||${r.group}` : null, r => `${r.name} (${r.group}) - all bet types`)
    .map(x => ({ ...x, team: x.label.split(' (')[0] }))
    .filter(x => !teamsCoveredByCombo.has(`${x.team}||${x.group}`))
    .concat(aggregateComposite(rows, r => r.betType && r.group ? `${r.betType}||${r.group}` : null, r => `${r.betType} (${r.group})`)
      .map(x => ({ ...x, team: null })));

  const cutoffDate = recencyCutoffDate();
  const MIN_ROBUST_PICKS = 12;
  const MIN_ROBUST_SUCCESS = 0.65;
  const allCandidates = teamCombos
    .concat(overallThresholds)
    .concat(perTeamThresholds)
    .concat(fallback)
    .filter(c => isPatternRecentEnough(c.lastDate, cutoffDate))
    .filter(c => c.picks >= MIN_ROBUST_PICKS && c.success >= MIN_ROBUST_SUCCESS)
    .sort(byBestStory);

  // Keep only the single best-scoring candidate per family - drops the
  // overlapping "6.5+", "9.5+", "12.5+" nested variants down to just
  // whichever one tells the strongest story.
  const seenFamilies = new Set();
  return allCandidates.filter(c => {
    const family = c.family || c.key;
    if (seenFamilies.has(family)) return false;
    seenFamilies.add(family);
    return true;
  });
}

// Selects up to `count` candidates spread across sports rather than letting
// one high-volume sport dominate the list. Round-robins through sports
// ordered by how recently the syndicate has actually picked in that sport -
// a proxy for "currently in season" since there's no real fixture calendar
// to check against yet.
function selectDiversePatterns(candidates, count) {
  const weekSeed = rotationSeed();
  const bySport = new Map();
  candidates.forEach(c => {
    const sport = c.group || 'Other';
    if (!bySport.has(sport)) bySport.set(sport, []);
    bySport.get(sport).push(c);
  });
  const sportsByRecency = [...bySport.entries()]
    .sort((a, b) => {
      const aDate = Math.max(0, ...a[1].map(c => c.lastDate ? c.lastDate.getTime() : 0));
      const bDate = Math.max(0, ...b[1].map(c => c.lastDate ? c.lastDate.getTime() : 0));
      return bDate - aDate;
    })
    // Each sport's list arrives already sorted best-first (candidates was
    // sorted by byBestStory before being grouped here) - rotate ties among
    // that existing order rather than re-sorting.
    .map(([sport, list]) => [sport, applyWeeklyRotation(list, c => wilsonRating(c.wins, c.picks), weekSeed)]);
  const selected = [];
  for (let round = 0; selected.length < count; round++) {
    let addedThisRound = false;
    for (const [, list] of sportsByRecency) {
      if (selected.length >= count) break;
      if (list[round]) { selected.push(list[round]); addedThisRound = true; }
    }
    if (!addedThisRound) break;
  }
  return selected;
}

// Best pattern from a member's most recent picks (last N) - surfaces
// "what's working right now" as one of the 3 "Your pattern" slots.
function recencyPattern(memberRowsSorted, usedKeys, windowSize = 15) {
  // Resulted picks only - see patternCandidatePool for why. Without this, a
  // pending pick sitting in the member's last 15 would water down "what's
  // working right now" before it's even had a chance to resolve.
  const pool = memberRowsSorted.filter(isRealPick).filter(r => r.win || r.loss).slice(-windowSize);
  const pointStartsBySport = new Map();
  pool.filter(r => r.betTypeGroup === 'Point Starts' && parsePointValue(r.betType) !== null && r.group).forEach(r => {
    if (!pointStartsBySport.has(r.group)) pointStartsBySport.set(r.group, []);
    pointStartsBySport.get(r.group).push(r);
  });
  const scopedThresholds = [...pointStartsBySport.entries()].flatMap(([group, groupRows]) => thresholdsFromPool(groupRows, null, group));
  const candidates = comboCandidates(pool)
    .concat(scopedThresholds)
    .concat(aggregateComposite(pool, r => r.betType && r.group ? `${r.betType}||${r.group}` : null, r => `${r.betType} (${r.group})`))
    .filter(c => !usedKeys.has(c.key))
    .filter(c => c.picks >= 5 && c.success >= 0.65)
    .sort(byBestStory);
  const top = candidates[0];
  if (!top) return null;
  return { label: top.label, success: top.success, picks: top.picks, avgOdds: top.avgOdds, lastDate: top.lastDate, firstDate: top.firstDate, group: top.group, wins: top.wins, team: top.team || null };
}

// Up to 3 detailed "Your pattern" items for the given member.
function buildYourPatterns(pool, allMemberRowsSorted) {
  const diverse = selectDiversePatterns(pool, 4);
  const items = diverse.map(c => ({ source: 'Your pattern', label: c.label, success: c.success, picks: c.picks, avgOdds: c.avgOdds, lastDate: c.lastDate, firstDate: c.firstDate, group: c.group, wins: c.wins, team: c.team }));
  const usedKeys = new Set(diverse.map(c => c.key));

  const recent = recencyPattern(allMemberRowsSorted, usedKeys);
  if (recent) {
    items.push({ source: 'Your pattern', label: recent.label, success: recent.success, picks: recent.picks, avgOdds: recent.avgOdds, lastDate: recent.lastDate, firstDate: recent.firstDate, isRecent: true, group: recent.group, wins: recent.wins, team: recent.team });
  } else {
    const extra = pool.find(c => !usedKeys.has(c.key));
    if (extra) items.push({ source: 'Your pattern', label: extra.label, success: extra.success, picks: extra.picks, avgOdds: extra.avgOdds, lastDate: extra.lastDate, firstDate: extra.firstDate, group: extra.group, wins: extra.wins, team: extra.team });
  }

  return items.slice(0, 5);
}

// Up to 5 detailed "Syndicate pattern" items, drawn from all-time,
// syndicate-wide data (excluding the highlighted member). No minimum-picks
// or season-window restriction.
function buildSyndicatePatterns(pool) {
  const diverse = selectDiversePatterns(pool, 5);
  return diverse.map(c => ({ source: 'Syndicate pattern', label: c.label, success: c.success, picks: c.picks, avgOdds: c.avgOdds, lastDate: c.lastDate, firstDate: c.firstDate, group: c.group, wins: c.wins, team: c.team }));
}

// ----------------------------------------------------------------------
// Worth Watching: 4-6 tiles total, one tile per team (or per sport-wide
// family like "Point Starts") rather than one tile per bet-type option -
// if a team has several genuinely strong options (H2H, a home/away split,
// a scoring threshold), they're bundled onto that team's single tile as a
// list, not spread across several tiles. Every option is rated on the same
// 1-10 scale via wilsonRating(), consistent across every source. Tiles are
// colour-coded by SPORT, not by source - "your pattern" / "syndicate
// pattern" / "real-world data" is evidence for why an option is being
// surfaced (shown per-option on the tile back), not what visually
// categorises the tile.
// ----------------------------------------------------------------------

const SPORT_COLOR_CLASS = {
  'Rugby League': 'sport-league',
  'Rugby Union': 'sport-union',
  'American Football': 'sport-nfl',
  'Football': 'sport-football',
  'Basketball': 'sport-basketball',
  'AFL': 'sport-afl',
  'MMA': 'sport-mma',
  'Olympics': 'sport-olympics',
  'Ice Hockey': 'sport-hockey',
  'Motor Racing': 'sport-motor',
  'Golf': 'sport-golf',
};
function sportColorClass(group) {
  return SPORT_COLOR_CLASS[group] || 'sport-other';
}
// Maps a real-world data source (NRL, NFL, Super Rugby, EPL) onto the same
// broader sportGroup() category syndicate patterns use, so a real-world
// Man City pattern and an EPL-tagged syndicate pattern land on the same
// colour despite coming from different underlying data.
const REAL_WORLD_TO_SPORT_GROUP = {
  NRL: 'Rugby League', NFL: 'American Football', 'Super Rugby': 'Rugby Union', EPL: 'Football', AFL: 'AFL', NPC: 'Rugby Union',
  'La Liga': 'Football', 'Top 14': 'Rugby Union', 'Super League': 'Rugby League', NHL: 'Ice Hockey', NBA: 'Basketball',
  'Rugby International': 'Rugby Union', 'Formula 1': 'Motor Racing', 'PGA Tour': 'Golf',
};

// Real-world options get a small, flat rating boost (never the syndicate
// side) - reflecting that real-world data is generally the larger, more
// complete sample of the two source types and should be weighted
// accordingly, not treated as an equal alternative to syndicate history.
const REAL_WORLD_RATING_BOOST = 1;

// Extracts just the bet-type portion from a syndicate pattern's pre-built
// label string, which comes in several different shapes depending on which
// candidate-building function produced it (see comboCandidates/
// thresholdsFromPool) - naive string replacement breaks on the point-start
// team-specific format in particular ("Team (Group - N point start or
// higher)"), so each known shape is matched explicitly instead.
function extractBetOption(label, team) {
  if (team) {
    const escaped = team.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const comboMatch = label.match(new RegExp(`^${escaped} \\([^)]*\\)\\s*-\\s*(.+)$`));
    if (comboMatch) return comboMatch[1];
    const pointStartMatch = label.match(new RegExp(`^${escaped} \\([^-]*-\\s*(.+)\\)$`));
    if (pointStartMatch) return pointStartMatch[1];
    return label.replace(`${team} `, '');
  }
  return label;
}

// Converts one syndicate pattern item into an "option" - a single bet-type
// fact, not yet a tile. team/wins now threaded through from the underlying
// candidate objects (see buildYourPatterns/buildSyndicatePatterns) rather
// than reconstructed by rounding, so the rating is exact, not approximated.
// sourceType is tracked explicitly (not inferred from rationale text later)
// so the "at least one Your pattern tile" guarantee in
// worthWatchingFocusList can check it reliably.
function syndicatePatternToOption(item, sourceLabel, sourceType) {
  const sinceYear = item.firstDate ? item.firstDate.getFullYear() : null;
  const betOption = extractBetOption(item.label, item.team);
  return {
    team: item.team || null,
    betOption,
    rating: wilsonRating(item.wins, item.picks),
    fairOdds: fairOddsFromWinRate(item.wins, item.picks),
    rationale: `${sourceLabel}: ${pct(item.success)} success rate from ${item.picks.toLocaleString()} pick${item.picks === 1 ? '' : 's'}${sinceYear ? ` since ${sinceYear}` : ''}, average odds ${fmtMoney(item.avgOdds)}.`,
    colorClass: sportColorClass(item.group),
    sportLabel: item.group || 'Other',
    sourceType: sourceType || 'syndicate',
  };
}

// Looks up the syndicate's own resulted-pick record on a team, regardless of
// bet type - used to corroborate (or not) a real-world option on the tile
// back. Only resulted picks count (win or loss recorded); a small minimum
// avoids treating one or two picks as meaningful corroboration.
function syndicateRecordForTeam(team) {
  const picks = state.raw.filter(r => r.name === team && (r.win || r.loss));
  if (picks.length < 3) return null;
  const wins = picks.filter(r => r.win).length;
  return { wins, total: picks.length, rate: wins / picks.length };
}

function realWorldPatternToOption(item) {
  const sportGroup = REAL_WORLD_TO_SPORT_GROUP[item.sport] || null;
  const record = syndicateRecordForTeam(item.team);
  let corroboration;
  if (!record) {
    corroboration = ' The syndicate doesn\'t have enough history on this team to say whether that lines up.';
  } else if (record.rate >= 0.6) {
    corroboration = ` The syndicate's own record on ${item.team} backs this up too: ${record.wins} wins from ${record.total} picks.`;
  } else if (record.rate <= 0.4) {
    corroboration = ` Worth noting: the syndicate's own record on ${item.team} has actually been mixed (${record.wins} wins from ${record.total} picks) - real-world data and syndicate history don't fully agree here.`;
  } else {
    corroboration = ` The syndicate's own record on ${item.team} is fairly even (${record.wins} wins from ${record.total} picks) - not a strong signal either way.`;
  }
  // The boost only applies when the syndicate's own history genuinely
  // backs this up (record.rate >= 0.6, same threshold as the positive
  // corroboration branch above) - previously applied unconditionally,
  // meaning a pattern the syndicate's own record actually contradicts
  // ("real-world data and syndicate history don't fully agree here")
  // got the same confidence bump as one that was properly corroborated.
  const positivelyCorroborated = record && record.rate >= 0.6;
  return {
    team: item.team,
    betOption: item.betOption,
    rating: Math.min(10, item.rating + (positivelyCorroborated ? REAL_WORLD_RATING_BOOST : 0)),
    fairOdds: item.fairOdds,
    rationale: `${item.rationale}${corroboration}`,
    colorClass: sportColorClass(sportGroup),
    sportLabel: item.sport,
    sourceType: 'real-world',
  };
}

// Consolidates a flat list of options into one tile per team - or, for
// sport-wide options with no specific team (e.g. "12.5 point start" and
// "22.5 point start or higher" for Rugby League generally), one tile per
// sport+family, so multiple thresholds for the same underlying pattern
// don't produce separate tiles. This is what actually fixes duplicate
// tiles like "Seattle Seahawks H2H" and "Seattle Seahawks H2H (away)"
// showing up separately - both become one Seahawks tile with two options.
// dismissKey (= the same consolidation key) is what the Remove button
// persists to localStorage - stable across re-renders, so a dismissed
// team/pattern is recognised again the next time its tile would
// otherwise be built, not just for the one render it was clicked on.
function consolidationKey(option) {
  if (option.team) return `team:${option.team}`;
  if (/point start/i.test(option.betOption)) return `pointstart:${option.sportLabel}`;
  return `label:${option.sportLabel}:${option.betOption}`;
}
function consolidateOptions(options) {
  const byKey = new Map();
  options.forEach(opt => {
    const key = consolidationKey(opt);
    if (!byKey.has(key)) {
      // Sport-wide options (no team) fall back to a title derived from the
      // bet option itself. Only strip a threshold number when this is
      // genuinely a point-start pattern - a blanket digit-stripping regex
      // here previously also matched the "2" inside "H2H" bet-type labels
      // and mangled them, since "H2H" and "12.5 point start" both contain
      // digits but only one of them has a threshold worth removing.
      const fallbackTitle = /point start/i.test(opt.betOption)
        ? opt.betOption.replace(/[\d.]+\s*point start( or higher)?/i, 'Point Starts').trim()
        : opt.betOption.replace(/\s*\([^)]*\)\s*$/, '').trim();
      byKey.set(key, {
        title: opt.team || fallbackTitle,
        sportLabel: opt.sportLabel,
        colorClass: opt.colorClass,
        dismissKey: key,
        options: [],
      });
    }
    byKey.get(key).options.push(opt);
  });
  return [...byKey.values()].map(tile => {
    tile.options.sort((a, b) => b.rating - a.rating);
    tile.rating = tile.options[0].rating;
    tile.hasYourPattern = tile.options.some(o => o.sourceType === 'your');
    return tile;
  });
}

// Worth Watching is capped tightly (4-6 tiles) and deliberately spread
// across named focus sports rather than picked purely by rating - without
// this, a handful of high-volume sports would crowd out newer or
// currently-relevant ones. Real-world data is used where it exists (NRL,
// NFL, EPL); where it doesn't yet (NZ domestic rugby / NPC, AFL), syndicate
// history for that exact Sport tag is used instead, scoped narrowly rather
// than folded into the broader "Rugby Union"/generic syndicate pools - this
// specifically ensures currently-live competitions the syndicate can bet on
// right now aren't crowded out just because they lack a full real-world
// data pipeline yet. Never forced: a focus sport with nothing genuinely
// qualifying this week simply doesn't appear.
const WORTH_WATCHING_MAX_TOTAL = 6;
const FOCUS_SYNDICATE_SPORTS = {
  'NZ Domestic Rugby': 'Rugby Union (NPC)',
  'AFL': 'AFL',
};

// Builds options from syndicate history for one specific, narrow Sport tag
// (not the broader sportGroup() bucket) - reuses the exact same candidate
// pipeline (comboCandidates/thresholdsFromPool/selectDiversePatterns) as
// the main syndicate patterns, just scoped to rows matching this one tag.
function focusSyndicateOptions(sportTag, sportLabel) {
  // Resulted picks only - see patternCandidatePool for why.
  const rows = state.raw.filter(r => r.sport === sportTag && isRealPick(r) && (r.win || r.loss));
  if (!rows.length) return [];
  const combos = comboCandidates(rows);
  const pointStarts = pointThresholdCandidates(rows, null, null);
  const candidates = selectDiversePatterns([...combos, ...pointStarts], 6);
  return candidates.map(c => {
    const opt = syndicatePatternToOption({ ...c, group: sportLabel }, 'Syndicate pattern');
    opt.sportLabel = sportLabel;
    opt.colorClass = sportColorClass(sportLabel === 'AFL' ? 'AFL' : 'Rugby Union');
    return opt;
  });
}

// Which sport pools a syndicate-pattern group overlaps, for the "one sport
// per tile" rule when a Your-pattern or red-flag tile is swapped in (those
// carry a broad group like "Rugby League", not a specific competition).
const GROUP_TO_POOLS = {
  'American Football': ['NFL'],
  AFL: ['AFL'],
  'Rugby League': ['NRL', 'Super League'],
  Football: ['EPL', 'La Liga'],
  'Rugby Union': ['NPC', 'Super Rugby', 'Top 14', 'Rugby International'],
  'Super Rugby': ['Super Rugby'],
  Basketball: ['NBA'],
  'Ice Hockey': ['NHL'],
  'Motor Racing': ['Formula 1'],
  Golf: ['PGA Tour'],
};
function poolsForGroup(group) {
  return GROUP_TO_POOLS[group] || [group];
}

// Worth Watching (redesigned 2026-09-24): ONE row, at most six tiles, at
// most ONE tile per sport, and only tiles rated WORTH_WATCHING_MIN_RATING
// or higher. Every in-season sport with real-world data competes on equal
// terms - the best tile from each sport is compared and the six strongest
// sports win a slot. There's no longer any preference for sports the
// syndicate already picks: the point is to surface strong trends wherever
// they are, including sports members don't usually follow (F1, golf...).
function worthWatchingFocusList(yourPatterns, syndicatePatterns) {
  const memberOptions = [
    ...yourPatterns.map(item => syndicatePatternToOption(item, 'Your pattern', 'your')),
    ...syndicatePatterns.map(item => syndicatePatternToOption(item, 'Syndicate pattern', 'syndicate')),
  ].filter(opt => optionPlaysThisWeek(opt));
  const pools = {};
  [...Object.keys(REAL_WORLD_SOURCES), ...Object.keys(RANKED_SOURCES)].forEach(sport => {
    pools[sport] = realWorldPatternsForSport(sport).map(realWorldPatternToOption);
  });
  // NPC and AFL also draw on the syndicate's own history for that exact tag
  // (kept from the previous design) - still only shown if in season.
  if (sportPlaysThisWeek('NPC')) pools.NPC.push(...focusSyndicateOptions('Rugby Union (NPC)', 'Rugby Union').filter(o => teamPlaysThisWeek('NPC', o.team)));
  if (sportPlaysThisWeek('AFL')) pools.AFL.push(...focusSyndicateOptions('AFL', 'AFL').filter(o => teamPlaysThisWeek('AFL', o.team)));
  // Member-driven options fold into the pool of the sport they belong to,
  // where that's unambiguous (unchanged from the previous design).
  memberOptions.forEach(opt => {
    if (pools[opt.sportLabel]) pools[opt.sportLabel].push(opt);
    else if (REAL_WORLD_TO_SPORT_GROUP.NFL === opt.sportLabel && pools.NFL) pools.NFL.push(opt);
  });

  // Dismissed tiles are removed BEFORE choosing, so "Remove" brings in the
  // next-best tile from the same sport - or, if that sport has nothing else
  // over the bar, lets the next-strongest sport take the slot.
  const dismissedMap = readDismissedTiles(state.selectedMember);
  const weekSeed = rotationSeed();
  const bestPerSport = [];
  Object.entries(pools).forEach(([sport, opts]) => {
    const consolidated = consolidateOptions(opts)
      .filter(t => t.rating >= WORTH_WATCHING_MIN_RATING)
      .filter(t => !isTileDismissed(dismissedMap, t.dismissKey))
      .sort((a, b) => b.rating - a.rating);
    const rotated = applyWeeklyRotation(consolidated, t => t.rating, weekSeed);
    if (rotated.length) bestPerSport.push({ ...rotated[0], poolKey: sport });
  });
  // Strongest sports first. Sports with equal ratings take turns (same
  // rotation used within each sport), so a tie doesn't hand the same sport
  // the last slot every time.
  const selected = applyWeeklyRotation(
    bestPerSport.sort((a, b) => b.rating - a.rating), t => t.rating, weekSeed,
  ).slice(0, WORTH_WATCHING_MAX_TOTAL);

  // Swaps a guaranteed tile in while keeping one tile per sport: it takes
  // the place of a tile from an overlapping sport if there is one,
  // otherwise the lowest-rated tile (only when the row is already full).
  const swapIn = (tile, oneSportRule = true) => {
    const overlapping = poolsForGroup(tile.sportLabel);
    const sameSport = !oneSportRule ? [] : selected
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => overlapping.includes(t.poolKey) || t.sportLabel === tile.sportLabel);
    let idx = -1;
    if (sameSport.length) {
      idx = sameSport.sort((a, b) => a.t.rating - b.t.rating)[0].i;
    } else if (selected.length >= WORTH_WATCHING_MAX_TOTAL) {
      idx = 0;
      selected.forEach((t, i) => { if (t.rating < selected[idx].rating) idx = i; });
    }
    if (idx >= 0) selected.splice(idx, 1);
    selected.push({ ...tile, poolKey: overlapping[0] });
  };

  // Personal guarantee: if none of the six is one of this member's own
  // patterns, their best one is swapped in - provided it clears the same
  // rating bar as everything else.
  const alreadyHasYourPattern = selected.some(t => t.hasYourPattern);
  if (!alreadyHasYourPattern) {
    const yourPatternTiles = consolidateOptions(yourPatterns.map(item => syndicatePatternToOption(item, 'Your pattern', 'your')).filter(opt => optionPlaysThisWeek(opt)))
      .filter(t => t.rating >= WORTH_WATCHING_MIN_RATING)
      .filter(t => !isTileDismissed(dismissedMap, t.dismissKey))
      .sort((a, b) => b.rating - a.rating);
    if (yourPatternTiles.length) swapIn(yourPatternTiles[0]);
  }

  // Red-flag tile: at most one. It's a warning rather than a suggestion, so
  // it's exempt from the rating bar (its rating is deliberately low) and
  // from one-tile-per-sport - otherwise a warning about one NRL team would
  // knock out the week's strongest NRL tile. It replaces the lowest-rated
  // tile instead, as before.
  const alreadyHasRedFlag = selected.some(t => t.isRedFlag);
  if (!alreadyHasRedFlag) {
    const redFlagRows = state.raw.filter(isRealPick).filter(r => r.win || r.loss);
    const redFlagCandidates = redFlagCandidatePool(redFlagRows)
      .filter(c => optionPlaysThisWeek({ team: c.team || null, sportLabel: c.group }));
    if (redFlagCandidates.length) {
      const top = redFlagCandidates[0];
      const redFlagOption = syndicatePatternToOption({ ...top, group: top.group }, 'Track record', 'red-flag');
      redFlagOption.rating = Math.max(1, Math.round(top.upperBound * 10));
      const redFlagTiles = consolidateOptions([redFlagOption])
        .filter(t => !isTileDismissed(dismissedMap, t.dismissKey));
      if (redFlagTiles.length) {
        redFlagTiles[0].isRedFlag = true;
        swapIn(redFlagTiles[0], false);
      }
    }
  }

  selected.sort((a, b) => b.rating - a.rating);
  selected.forEach(t => { t.playsLabel = tilePlaysLabel(t); });
  return selected;
}



let flipTileIdCounter = 0;
function flipTileHtml(tile) {
  flipTileIdCounter += 1;
  const id = `flip-tile-${flipTileIdCounter}`;
  const optionsHtml = tile.options.map(opt => {
    const valueLine = opt.fairOdds ? ` Worth it at $${opt.fairOdds.toFixed(2)} or higher.` : '';
    return `<div class="flip-option">
      <p class="flip-option-header"><span>${escapeHtml(opt.betOption)}</span><span class="flip-rating">${opt.rating}/10</span></p>
      <p class="flip-rationale">${escapeHtml(opt.rationale)}${valueLine}</p>
    </div>`;
  }).join('');
  const dismissKeyAttr = escapeHtml(tile.dismissKey || tile.title || '');
  // Sport label moved from the bottom row (alongside the rating) to sit
  // directly under the team/bet-type title instead - the bottom row's
  // left slot is now the Remove button, which needs the space the sport
  // label used to occupy there.
  return `<div class="flip-tile${tile.isRedFlag ? ' flip-tile-redflag' : ''}" id="${id}">
    <div class="flip-inner">
      <div class="flip-face flip-front ${tile.colorClass}">
        ${tile.isRedFlag ? `<span class="flip-redflag-icon" title="Confidently poor track record - not just an unlucky run">&#9888;</span>` : ''}
        <p class="flip-pick">${escapeHtml(tile.title)}</p>
        <p class="flip-sport">${escapeHtml(tile.sportLabel)}</p>
        ${tile.playsLabel ? `<p class="flip-plays">${escapeHtml(tile.playsLabel)}</p>` : ''}
        <div class="flip-front-bottom">
          <button type="button" class="flip-remove-btn" data-dismiss-key="${dismissKeyAttr}" title="Hide this tile for a week">Remove</button>
          <span class="flip-rating">${tile.rating}/10</span>
        </div>
      </div>
      <div class="flip-face flip-back ${tile.colorClass}">
        <div class="flip-options-list">${optionsHtml}</div>
      </div>
    </div>
  </div>`;
}

function bindFlipTiles() {
  document.querySelectorAll('.flip-tile').forEach(tile => {
    if (tile.dataset.bound) return;
    tile.dataset.bound = '1';
    tile.addEventListener('click', () => tile.classList.toggle('is-flipped'));
  });
}

// The Remove button sits inside a .flip-tile, which already has its own
// click listener (bindFlipTiles, above) toggling the flip - without
// stopPropagation here, tapping Remove would also flip the tile it just
// removed. Re-renders the whole page after dismissing, same as every
// other state-changing action on the Hub, so the tile actually
// disappears (and whatever's next in that sport's pool takes its place,
// or the row just shows one fewer tile if nothing else qualifies).
function bindWorthWatchingRemove() {
  document.querySelectorAll('.flip-remove-btn').forEach(btn => {
    if (btn.dataset.bound) return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissTile(state.selectedMember, btn.dataset.dismissKey);
      render();
    });
  });
}

// Member profile's "Performance breakdown" panel - Best sports/Best bet
// types/Best odds bands/Areas to watch consolidated into one panel with
// four toggle buttons, rather than four separate always-visible panels.
// Deliberately a distinct class (.member-table-tab, not .stats-tab) even
// though it looks the same - .stats-tab already has its own click
// handler bound sitewide for the top-level Stats page navigation
// (Members/Sports/Bet types/Odds), and reusing that exact class would
// have wired this panel's buttons into that handler too.
function bindMemberTableToggle() {
  document.querySelectorAll('.member-table-toggle-group').forEach(group => {
    if (group.dataset.bound) return;
    group.dataset.bound = '1';
    group.querySelectorAll('.member-table-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('.member-table-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const key = btn.dataset.memberTable;
        group.querySelectorAll('[data-member-table-panel]').forEach(panel => {
          panel.style.display = panel.dataset.memberTablePanel === key ? '' : 'none';
        });
      });
    });
  });
}

function svgStatBar(success, color) {
  const width = Math.max(2, Math.round(Math.min(1, Math.max(0, success)) * 100));
  return `<svg class="pa-bar" viewBox="0 0 100 10" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="100" height="10" rx="5" fill="rgba(255,255,255,0.10)"></rect>
    <rect x="0" y="0" width="${width}" height="10" rx="5" fill="${color}"></rect>
  </svg>`;
}

// ----------------------------------------------------------------------
// Rate a Pick - a member types in a hypothetical pick (name, bet type,
// sport, odds) and gets it checked against real history. Nothing is
// written anywhere - purely a client-side lookup against state.raw.
// ----------------------------------------------------------------------

// Unlike Worth Watching, Rate Your Pick is deliberately historically based -
// a member typing in a specific hypothetical pick should see everything
// that's known, not have older evidence silently excluded. Instead, if the
// evidence is old, say so plainly rather than filtering it out.
// Custom autocomplete: native <datalist> gives no control over match order
// (browsers just show options in DOM order), so this ranks "starts with
// what you typed" above "contains it somewhere in the middle" instead.
function bindAutocomplete(inputId, listId, options, onCommit) {
  const input = document.getElementById(inputId);
  const list = document.getElementById(listId);
  if (!input || !list) return;

  const render = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { list.style.display = 'none'; list.innerHTML = ''; return; }
    const starts = [];
    const contains = [];
    options.forEach(o => {
      const lower = o.toLowerCase();
      if (lower.startsWith(q)) starts.push(o);
      else if (lower.includes(q)) contains.push(o);
    });
    starts.sort((a, b) => a.localeCompare(b));
    contains.sort((a, b) => a.localeCompare(b));
    const matches = starts.concat(contains).slice(0, 8);
    if (!matches.length) { list.style.display = 'none'; list.innerHTML = ''; return; }
    list.innerHTML = matches.map(m => `<div class="pa-autocomplete-item" data-value="${escapeHtml(m)}">${escapeHtml(m)}</div>`).join('');
    list.style.display = 'block';
    list.querySelectorAll('.pa-autocomplete-item').forEach(item => {
      item.onmousedown = (e) => {
        e.preventDefault();
        input.value = item.dataset.value;
        list.style.display = 'none';
        list.innerHTML = '';
        if (onCommit) onCommit(input.value);
      };
    });
  };

  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  input.addEventListener('blur', () => {
    setTimeout(() => { list.style.display = 'none'; }, 150);
    if (onCommit) onCommit(input.value);
  });
}

// Some selections (e.g. "NZ Warriors") are almost always the same sport in
// practice, so once a member types one in, the Sport field can be
// pre-filled with whichever family it's most commonly been picked under,
// rather than making them type it every time. Doesn't override anything
// the member has already typed themselves.
function mostCommonSportByName(rows) {
  const counts = new Map();
  rows.forEach(r => {
    if (!r.name) return;
    const family = competitionFamily(r.sport, r.name);
    if (!counts.has(r.name)) counts.set(r.name, new Map());
    const familyCounts = counts.get(r.name);
    familyCounts.set(family, (familyCounts.get(family) || 0) + 1);
  });
  const result = new Map();
  counts.forEach((familyCounts, name) => {
    let best = null, bestCount = -1;
    familyCounts.forEach((count, family) => { if (count > bestCount) { best = family; bestCount = count; } });
    result.set(name, best);
  });
  return result;
}

function stalenessCaveat(rows) {
  const dates = rows.map(r => parseDMY(r.date)).filter(Boolean);
  if (!dates.length) return '';
  const lastDate = new Date(Math.max(...dates.map(d => d.getTime())));
  const cutoff = recencyCutoffDate();
  if (cutoff && lastDate.getTime() >= cutoff.getTime()) return '';
  const firstDate = new Date(Math.min(...dates.map(d => d.getTime())));
  const firstYear = firstDate.getUTCFullYear();
  const lastYear = lastDate.getUTCFullYear();
  const span = firstYear === lastYear ? `in ${firstYear}` : `between ${firstYear} and ${lastYear}`;
  return ` This trend was particularly strong ${span} - there's limited recent evidence, so consider carefully.`;
}

function sampleSizeSentence(sampleSize) {
  const n = sampleSize.toLocaleString();
  if (sampleSize >= 50) return `That's a large sample (${n} picks), so it's about as trustworthy as this kind of data gets.`;
  if (sampleSize >= 20) return `That's a solid sample size (${n} picks), so this looks like a genuine trend rather than noise.`;
  return `That's a fairly small sample (${n} picks), so treat it as an early signal rather than a certainty.`;
}

function shortSportLabel(sport) {
  const match = String(sport || '').match(/\(([^)]+)\)/);
  return match ? match[1] : sport;
}

function ratePotentialPick(name, betType, sport, odds) {
  const signals = [];
  const pool = state.raw.filter(isRealPick);
  const enteredPointValue = parsePointValue(betType);
  const isPointStart = enteredPointValue !== null && betTypeGroup(betType) === 'Point Starts';

  // Signal 0: real-world data for the entered team, if there is any - added
  // first (both in array order and, via the weight boost inside
  // realWorldSignalsForTeam, in influence on the final rating) since
  // real-world data is generally the larger, more reliable sample of the
  // two source types and should be weighted accordingly, not just shown
  // alongside syndicate history as an equal alternative.
  if (name && sport) {
    signals.push(...realWorldSignalsForTeam(name, sport, isPointStart ? enteredPointValue : null));
  }

  // Signal 1: this team+bet type+sport. For point-start bets, matched the
  // same way Worth Watching computes its own threshold patterns ("X or
  // higher"/"X or lower" depending on sign - see pointStartQualifies), not
  // an exact text match - otherwise typing in exactly one of Worth
  // Watching's own recommended picks could fail to find the data it was
  // built from, since a threshold pattern pools several exact bet-type
  // values together (1.5, 2.5, 3.5...) rather than matching one literally.
  if (name && betType && sport) {
    const enteredFamily = competitionFamily(sport, name);
    const comboRows = isPointStart
      ? pool.filter(r => r.name === name && competitionFamily(r.sport, r.name) === enteredFamily && r.betTypeGroup === 'Point Starts' && parsePointValue(r.betType) !== null && pointStartQualifies(parsePointValue(r.betType), enteredPointValue))
      : pool.filter(r => r.name === name && r.betType === betType && competitionFamily(r.sport, r.name) === enteredFamily);
    const betLabel = isPointStart ? `${enteredPointValue} point start or ${pointStartDirectionWord(enteredPointValue)}` : betType;
    if (comboRows.length >= 3) {
      const allTimeWins = comboRows.filter(r => r.win).length;
      const allTimeSuccess = allTimeWins / comboRows.length;
      const twoYearsAgo = new Date(Date.UTC(new Date().getUTCFullYear() - 2, new Date().getUTCMonth(), new Date().getUTCDate()));
      const recentRows = comboRows.filter(r => { const d = parseDMY(r.date); return d && d >= twoYearsAgo; });
      const recentSuccess = recentRows.length >= 3 ? recentRows.filter(r => r.win).length / recentRows.length : null;
      const sinceYear = comboRows.map(r => parseDMY(r.date)).filter(Boolean).reduce((min, d) => !min || d < min ? d : min, null);
      const headline = recentSuccess !== null
        ? `Looking at Syndicate picks only, ${name} ${betLabel} is successful ${pct(allTimeSuccess)} all time, but its ${pct(recentSuccess)} over the last two years (only ${recentRows.length} pick${recentRows.length === 1 ? '' : 's'} though).`
        : `Looking at Syndicate picks only, ${name} ${betLabel} is successful ${pct(allTimeSuccess)} all time (${comboRows.length.toLocaleString()} picks${sinceYear ? ` since ${sinceYear.getUTCFullYear()}` : ''}).`;
      const finalSuccess = recentSuccess !== null ? recentSuccess : allTimeSuccess;
      const finalSampleSize = recentSuccess !== null ? recentRows.length : comboRows.length;
      const staleness = stalenessCaveat(comboRows); // a genuinely different warning (last pick was a while ago) - kept alongside, not replaced by the picks-count note above
      signals.push({ text: `${headline}${staleness}`, success: finalSuccess, sampleSize: finalSampleSize, source: 'syndicate' });
    } else {
      signals.push({ text: `No real history yet for ${name} ${betLabel} in ${shortSportLabel(sport)} - only ${comboRows.length} pick${comboRows.length === 1 ? '' : 's'} found, so there's nothing reliable to say either way.`, success: null, sampleSize: 0 });
    }
  }

  // Signal 1b and Signal 2 share the same odds band, computed once here so
  // Signal 2 can check whether it would just be repeating Signal 1b before
  // deciding to show itself at all.
  let sameTypeSuccessAllTime = null, sameTypeBandRows = [];
  if (sport && Number.isFinite(odds)) {
    const enteredFamily = competitionFamily(sport, name);
    const shortLabel = shortSportLabel(sport);
    const bandLow = Math.round((odds - 0.05) * 100) / 100;
    const bandHigh = Math.round((odds + 0.05) * 100) / 100;
    const twoYearsAgo = new Date(Date.UTC(new Date().getUTCFullYear() - 2, new Date().getUTCMonth(), new Date().getUTCDate()));
    const bandRows = pool.filter(r => competitionFamily(r.sport, r.name) === enteredFamily && r.odds >= bandLow && r.odds <= bandHigh);

    // Signal 1b: same bet type at this price - more precise than Signal 2
    // below, which matches on sport+price alone and can otherwise mix, say,
    // a Point Starts bet with an unrelated Totals bet just because they
    // happen to have similar odds.
    if (betType) {
      const enteredGroup = betTypeGroup(betType);
      sameTypeBandRows = bandRows.filter(r => r.betTypeGroup === enteredGroup);
      if (sameTypeBandRows.length >= 5) {
        const allTimeSuccess = sameTypeBandRows.filter(r => r.win).length / sameTypeBandRows.length;
        sameTypeSuccessAllTime = allTimeSuccess;
        const recentRows = sameTypeBandRows.filter(r => { const d = parseDMY(r.date); return d && d >= twoYearsAgo; });
        const recentSuccess = recentRows.length >= 5 ? recentRows.filter(r => r.win).length / recentRows.length : null;
        const headline = recentSuccess !== null
          ? `All Syndicate ${shortLabel} ${enteredGroup} bets between ${fmtMoney(bandLow)}-${fmtMoney(bandHigh)} have been successful ${pct(allTimeSuccess)} all time, ${pct(recentSuccess)} over the last two years (${recentRows.length} picks).`
          : `All Syndicate ${shortLabel} ${enteredGroup} bets between ${fmtMoney(bandLow)}-${fmtMoney(bandHigh)} have been successful ${pct(allTimeSuccess)} all time.`;
        const finalSuccess = recentSuccess !== null ? recentSuccess : allTimeSuccess;
        const finalN = recentSuccess !== null ? recentRows.length : sameTypeBandRows.length;
        const staleness = stalenessCaveat(sameTypeBandRows);
        signals.push({ text: `${headline}${staleness}`, success: finalSuccess, sampleSize: finalN, source: 'syndicate' });
      }
    }

    // Signal 2: any bet type at this price - suppressed when it would just
    // repeat Signal 1b (the entered bet type already makes up most of this
    // band's picks, and the success rates are close), since two near-
    // identical numbers is noise, not a second insight. Shown when either
    // the bet-type mix here is genuinely varied, or the success rates
    // actually diverge enough to be worth knowing.
    if (bandRows.length >= 5) {
      const dominanceRatio = sameTypeBandRows.length ? sameTypeBandRows.length / bandRows.length : 0;
      const allTimeSuccess = bandRows.filter(r => r.win).length / bandRows.length;
      const diverges = sameTypeSuccessAllTime !== null && Math.abs(allTimeSuccess - sameTypeSuccessAllTime) >= 0.05;
      const redundant = sameTypeSuccessAllTime !== null && dominanceRatio >= 0.8 && !diverges;
      if (!redundant) {
        const recentRows = bandRows.filter(r => { const d = parseDMY(r.date); return d && d >= twoYearsAgo; });
        const recentSuccess = recentRows.length >= 5 ? recentRows.filter(r => r.win).length / recentRows.length : null;
        const headline = recentSuccess !== null
          ? `All Syndicate ${shortLabel} picks (any bet type) between ${fmtMoney(bandLow)}-${fmtMoney(bandHigh)} have been successful ${pct(allTimeSuccess)} all time, ${pct(recentSuccess)} over the last two years (${recentRows.length} picks).`
          : `All Syndicate ${shortLabel} picks (any bet type) between ${fmtMoney(bandLow)}-${fmtMoney(bandHigh)} have been successful ${pct(allTimeSuccess)} all time.`;
        const finalSuccess = recentSuccess !== null ? recentSuccess : allTimeSuccess;
        const finalN = recentSuccess !== null ? recentRows.length : bandRows.length;
        const staleness = stalenessCaveat(bandRows);
        signals.push({ text: `${headline}${staleness}`, success: finalSuccess, sampleSize: finalN, source: 'syndicate' });
      }
    } else if (sameTypeBandRows.length < 5) {
      signals.push({ text: `Not enough ${shortLabel} picks between ${fmtMoney(bandLow)} and ${fmtMoney(bandHigh)} at any point (only ${bandRows.length} found) to show a trend.`, success: null, sampleSize: 0 });
    }

    // Opportunities: odds-level caveat. Informational only (success: null),
    // since it's not evidence for the entered pick - it's a warning about
    // going to longer odds. Only shown when there's real evidence for it:
    // enough picks in the next price band up, and a meaningful drop in
    // success there, not a generic disclaimer attached to every rating.
    const nextBandLow = bandHigh;
    const nextBandHigh = Math.round((bandHigh + 0.15) * 100) / 100;
    const nextBandRows = pool.filter(r => competitionFamily(r.sport, r.name) === enteredFamily && r.odds > nextBandLow && r.odds <= nextBandHigh);
    if (bandRows.length >= 5 && nextBandRows.length >= 5) {
      const currentSuccess = bandRows.filter(r => r.win).length / bandRows.length;
      const nextSuccess = nextBandRows.filter(r => r.win).length / nextBandRows.length;
      if (currentSuccess - nextSuccess >= 0.1) {
        const subject = name && betType ? `${name} ${betType}` : `${shortLabel} picks`;
        signals.push({
          text: `This form backs ${subject} at ${fmtMoney(odds)} or shorter - success drops to ${pct(nextSuccess)} at ${fmtMoney(nextBandLow)}-${fmtMoney(nextBandHigh)}, so treat longer odds as a bigger ask than this trend supports.`,
          success: null, sampleSize: 0,
        });
      }
    }
  }

  // Opportunities: margin-threshold suggestion. Informational only
  // (success: null) - a threshold, not a signed handicap line, since no
  // live bookmaker-line data exists anywhere in this pipeline to know
  // whether this would be a + or - line for any specific upcoming game.
  // Duplicates a little of realWorldSignalsForTeam's own margin logic
  // rather than restructuring that function's return shape just to share
  // this one number - a deliberate, small trade-off for keeping both
  // pieces simple to reason about independently.
  if (name && sport) {
    const rwSport = realWorldSportForFamily(sport);
    const rwGames = rwSport ? (state.realWorldGames[rwSport] || []) : [];
    if (rwGames.length) {
      const log = realWorldTeamLog(rwGames, name);
      const threshold = dynamicMarginThreshold(rwGames);
      if (log.length && threshold != null) {
        const marginGames = log.filter(g => g.for != null && g.against != null).slice(-10);
        const hits = marginGames.filter(g => (g.for - g.against) > threshold).length;
        if (marginGames.length >= 5 && hits / marginGames.length >= 0.65) {
          signals.push({
            text: `Given the points trend, a Winning Margin of at least ${threshold} is worth a look.`,
            success: null, sampleSize: 0,
          });
        }
      }
    }
  }

  if (!signals.length) {
    signals.push({ text: 'Not enough information to check any trend - try adding a sport plus either odds or a selection and bet type.', success: null, sampleSize: 0 });
  }

  // Rating: same Wilson lower-bound method Worth Watching uses for its own
  // 1-10 ratings, applied here to the pooled weighted evidence across every
  // usable signal (weight capped at 50 per signal, so one huge sample can't
  // drown out the others). Previously a plain weighted average mapped onto
  // 1-5 - this is a genuinely different, more conservative calculation, not
  // just the same number rescaled: Wilson pulls a rating back toward
  // uncertainty when the combined evidence is thin, the same way it already
  // does for Worth Watching's single-pattern ratings. Null (no usable
  // rating) when nothing had enough data at all.
  const usable = signals.filter(s => s.success !== null);
  let rating = null;
  if (usable.length) {
    const totalWeight = usable.reduce((sum, s) => sum + Math.min(s.sampleSize, 50), 0);
    const weightedSuccesses = usable.reduce((sum, s) => sum + s.success * Math.min(s.sampleSize, 50), 0);
    rating = wilsonRating(weightedSuccesses, totalWeight);

    // Corroboration bonus - a smaller-scale version of Worth Watching's own
    // idea (a bonus when real-world data and syndicate history agree), but
    // gated much more strictly: Worth Watching only ever checks one pattern
    // against one syndicate record, so a single positive number is enough.
    // Rate Your Pick blends several signals from each source, so "genuine
    // agreement" here means the POOLED real-world evidence and the POOLED
    // syndicate evidence are both independently strong (60%+) AND close to
    // each other (within 15 points) - not just each one individually
    // clearing a bar. Same +1 magnitude as Worth Watching's boost, for
    // consistency, but it fires in far fewer cases by design.
    const pooledSuccess = (list) => {
      if (!list.length) return null;
      const w = list.reduce((sum, s) => sum + Math.min(s.sampleSize, 50), 0);
      if (!w) return null;
      return list.reduce((sum, s) => sum + s.success * Math.min(s.sampleSize, 50), 0) / w;
    };
    const realWorldSuccess = pooledSuccess(usable.filter(s => s.source === 'realWorld'));
    const syndicateSuccess = pooledSuccess(usable.filter(s => s.source === 'syndicate'));
    if (realWorldSuccess !== null && syndicateSuccess !== null
      && realWorldSuccess >= 0.6 && syndicateSuccess >= 0.6
      && Math.abs(realWorldSuccess - syndicateSuccess) <= 0.15) {
      rating = Math.min(10, rating + REAL_WORLD_RATING_BOOST);
    }
  }
  const lowConfidence = usable.length > 0 && usable.every(s => s.sampleSize < 15);

  return { signals, rating, lowConfidence };
}

function ratingBadgeHtml(rating) {
  if (rating === null) return '<span class="muted small">Not enough data yet to give a rating.</span>';
  const cls = rating >= 7 ? 'good' : rating <= 4 ? 'bad' : '';
  return `<div class="pa-rating-badge ${cls}">${rating}/10</div>`;
}


// Single shared confidence tier, used everywhere on the Hub a pick count
// needs a plain-English label. Previously TWO different scales existed
// side by side: Stats' tables (aggregate() and the odds-band tables)
// used 50/20 picks for High/Moderate/Low, while this function used a
// completely different 100/40/10 scale with a 4th "Very low" tier and
// "Medium" instead of "Moderate" - meaning "High confidence" could mean
// two different things depending on which tile a member was looking at.
// Every caller now routes through this one function and one scale.
function confidence(n) {
  if (n >= 50) return 'High';
  if (n >= 20) return 'Moderate';
  return 'Low';
}

function nextRoundInsightCards(data) {
  return nextRoundInsights(data).map(text => ({ label: 'Next round', value: stripHtml(text).split('.')[0].slice(0, 38), detail: stripHtml(text) }));
}

function stripHtml(value) {
  return String(value || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function nextRoundInsights(data) {
  const grouped = groupBy(data, 'member');
  const rows = [];
  for (const [member, picks] of Object.entries(grouped)) {
    picks.sort(comparePickOrder);
    const active = activeStreak(picks);
    if (active.type !== 'Win' || active.count < 2) continue;
    const history = afterStreakRecord(picks, active.count);
    if (!history.total) {
      rows.push(`<strong>${member}</strong> is on a ${active.count}-pick winning streak. There is not enough history after similar streaks yet.`);
      continue;
    }
    const band = bestAfterStreakBand(history.byBand);
    const bandText = band && band.total >= 3
      ? ` In the strongest odds band (${band.label}), the next pick has gone ${band.wins} from ${band.total}.`
      : '';
    rows.push(`<strong>${member}</strong> is on a ${active.count}-pick winning streak. Historically, after ${active.count}+ wins, the next pick is ${history.wins} from ${history.total} (${pct(history.wins / history.total)}).${bandText}`);
  }
  return rows;
}

function activeStreak(picks) {
  let type = '';
  let count = 0;
  for (let i = picks.length - 1; i >= 0; i--) {
    const result = picks[i].win ? 'Win' : picks[i].loss ? 'Loss' : '';
    if (!result) continue;
    if (!type) type = result;
    if (result === type) count += 1;
    else break;
  }
  return { type, count };
}

function afterStreakRecord(picks, threshold) {
  let current = 0;
  const summary = { wins: 0, total: 0, byBand: {} };
  for (const pick of picks) {
    if (current >= threshold) {
      summary.total += 1;
      if (pick.win) summary.wins += 1;
      const band = bandForOdds(pick.odds);
      if (band) {
        summary.byBand[band.id] ||= { label: band.label, wins: 0, total: 0 };
        summary.byBand[band.id].total += 1;
        if (pick.win) summary.byBand[band.id].wins += 1;
      }
    }
    current = pick.win ? current + 1 : 0;
  }
  return summary;
}

function bandForOdds(odds) {
  const band = ODDS.find(b => odds >= b[2] && odds <= b[3]);
  return band ? { id: band[0], label: band[1] } : null;
}

function bestAfterStreakBand(byBand) {
  return Object.values(byBand).sort((a, b) => (b.wins / b.total) - (a.wins / a.total) || b.total - a.total)[0];
}

function memberCols() {
  return [
    { key: 'rank', label: 'Rank', type: 'num' },
    { key: 'name', label: 'Name', primary: true },
    { key: 'picks', label: 'Picks', type: 'num' },
    { key: 'wins', label: 'Wins', type: 'num' },
    { key: 'losses', label: 'Losses', type: 'num' },
    { key: 'standDowns', label: 'Stand Downs', type: 'num' },
    { key: 'success', label: 'Success', type: 'pct' },
    { key: 'avgOdds', label: 'Avg odds', type: 'odds' },
    { key: 'currentStreak', label: 'Current streak' },
    { key: 'last10', label: 'Last 10' },
  ];
}

function sportCols(label = 'Sport') {
  return [
    { key: 'rank', label: 'Rank', type: 'num' },
    { key: 'name', label, primary: true },
    { key: 'picks', label: 'Picks', type: 'num' },
    { key: 'wins', label: 'Wins', type: 'num' },
    { key: 'losses', label: 'Losses', type: 'num' },
    { key: 'success', label: 'Success', type: 'pct' },
    { key: 'avgOdds', label: 'Avg odds', type: 'odds' },
    { key: 'confidence', label: 'Confidence' },
  ];
}


function enrichMembers(rows, data) {
  const grouped = groupBy(data, 'member');
  return rows.map(row => {
    const picks = (grouped[row.name] || []).slice().sort(comparePickOrder);
    const active = activeStreak(picks);
    const last10Rows = picks.slice(-10);
    const last10Wins = last10Rows.filter(p => p.win).length;
    const standDowns = picks.filter(p => !isRealPick(p)).length;
    return {
      ...row,
      currentStreak: active.count ? `${active.count}${active.type === 'Win' ? 'W' : 'L'}` : '-',
      streakValue: active.type === 'Win' ? active.count : -active.count,
      last10: last10Rows.length ? `${last10Wins}/${last10Rows.length}` : '-',
      last10Value: last10Rows.length ? last10Wins / last10Rows.length : 0,
      standDowns,
    };
  });
}

function insightScopeLabel() {
  return 'Overall intelligence across all resulted picks.';
}

function groupBy(data, key) {
  return data.reduce((acc, row) => {
    const value = row[key] || 'Unknown';
    (acc[value] ||= []).push(row);
    return acc;
  }, {});
}

function comparePickOrder(a, b) {
  const dateA = parseDMY(a.date);
  const dateB = parseDMY(b.date);
  if (dateA && dateB && dateA.getTime() !== dateB.getTime()) return dateA - dateB;
  return String(a.key).localeCompare(String(b.key), undefined, { numeric: true });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
}

// ---------- Drop a Pick ----------
//
// Talks to a separate, standalone Apps Script Web App (NOT the existing
// Code.gs API) - see PickEntry.gs. That project serves the Lists tab data
// and writes picks into Raw_Live; this file only ever calls it over the
// network, never assumes anything about its internals beyond the response
// shapes documented alongside each fetch call below.
//
// UNTESTED against a real https:// deployment of the Hub as of writing -
// the CORS/redirect issue that caused "Failed to fetch" during backend
// testing was only ever confirmed from a local file:// test page. It's
// genuinely possible (Apps Script's cross-origin behaviour can differ for
// a null/file:// origin vs a real https:// one) that this works fine once
// actually live on GitHub Pages - but that's a real unknown, not a
// confirmed fix, and is the first thing to check once this is deployed.

const PICK_ENTRY_API_URL = 'https://script.google.com/macros/s/AKfycbxK9UTzbay0j3bZpmjJLUikWFlnSN38lv83Fjwymq22FsiICf0-DDH2tpjFqFyz6FWN/exec';

// Kept in sync with TEAM_MAP above - see that constant's comment for why
// this is hardcoded rather than Sheet-driven, and for the AGM-time
// reminder to update PickEntry.gs's own TEAM_MAP alongside this one.
const DROP_PICK_TEAMS = [
  { name: 'Team One', color: '#e57373', dark: '#3a1f1f', members: ['MA', 'AA', 'SB'] },
  { name: 'Team Two', color: '#f0d878', dark: '#3a331a', members: ['AF', 'LS', 'SF'] },
  { name: 'Team Three', color: '#79d99a', dark: '#1a3324', members: ['AT', 'PN', 'TP'] },
  { name: 'Team Four', color: '#7bb8e8', dark: '#1a2a3a', members: ['MV', 'JF', 'TF'] },
];

// Mirrors PickEntry.gs's getCurrentRoundDate() (nearest Friday, rolling
// forward the moment it becomes Saturday) - computed client-side too so
// the "Who's dropping a pick for [date]" heading shows a correct date
// immediately, rather than waiting on the roundStatus fetch to resolve.
// Uses the browser's own local time rather than the Sheet's timezone;
// a reasonable simplification since every member is in NZ anyway.
function currentRoundDateLabel() {
  const now = new Date();
  const daysUntilFriday = (5 - now.getDay() + 7) % 7;
  const roundDate = new Date(now);
  roundDate.setDate(now.getDate() + daysUntilFriday);
  const dd = String(roundDate.getDate()).padStart(2, '0');
  const mm = String(roundDate.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${roundDate.getFullYear()}`;
}

function dropAPickPage(data) {
  const dp = state.dropPick;
  setTimeout(bindDropAPick, 0);

  if (dp.step === 'grid' && !dp.roundStatus && !dp.roundStatusLoading) {
    dp.roundStatusLoading = true;
    fetchDropPickRoundStatus().then(status => {
      dp.roundStatus = status;
      dp.roundStatusLoading = false;
      render();
    }).catch(() => {
      // Fails silently - the grid still works fine without status shown,
      // this is a nice-to-have overlay, not something worth blocking or
      // erroring the whole page over.
      dp.roundStatusLoading = false;
    });
  }

  let body;
  if (dp.step === 'grid') {
    body = dropPickGridHtml();
  } else if (dp.step === 'checking') {
    body = `<p class="muted">Checking your current pick...</p>`;
  } else if (dp.step === 'existing') {
    body = dropPickExistingHtml();
  } else if (dp.step === 'confirmOverwrite') {
    body = dropPickConfirmOverwriteHtml();
  } else if (dp.step === 'form') {
    body = dropPickFormHtml(data);
  } else if (dp.step === 'submitting') {
    body = `<p class="muted">Sending your pick...</p>`;
  } else if (dp.step === 'done') {
    body = dropPickDoneHtml();
  } else {
    body = `<p style="color:var(--bad);">${escapeHtml(dp.error || 'Something went wrong.')}</p>
      <button type="button" class="drop-pick-btn" id="dropPickRetry">Start again</button>`;
  }

  return `<div class="page-header"><h1>Drop a Pick</h1></div>
    <div class="panel drop-pick-panel">${body}</div>`;
}

function dropPickGridHtml() {
  const statusByMember = {};
  const status = state.dropPick.roundStatus;
  if (status && status.members) status.members.forEach(m => { statusByMember[m.member] = m.hasPicked; });
  const statusLoaded = Boolean(status && status.members);
  // Prefer the Sheet's own round date (from the roundStatus fetch) once
  // it's arrived - falls back to the same Friday-rolling calculation
  // computed client-side (see currentRoundDateLabel), so the heading
  // shows a correct date immediately rather than waiting on that fetch.
  const roundDateLabel = (status && status.date) ? status.date : currentRoundDateLabel();

  const groups = DROP_PICK_TEAMS.map(team => {
    const doneCount = team.members.filter(code => statusByMember[code]).length;
    const allDone = statusLoaded && doneCount === team.members.length;
    const countLabel = statusLoaded
      ? `<span class="drop-pick-team-count" style="color:${allDone ? 'var(--good)' : 'var(--muted)'};">${doneCount}/${team.members.length} dropped${allDone ? ' - place the bet!' : ''}</span>`
      : '';
    return `
    <div class="drop-pick-team">
      <p class="drop-pick-team-label" style="color:${team.color};"><span>${escapeHtml(team.name)}</span>${countLabel}</p>
      <div class="drop-pick-tile-row">
        ${team.members.map(code => {
          const done = Boolean(statusByMember[code]);
          return `
          <button type="button" class="drop-pick-tile${done ? ' drop-pick-tile-done' : ''}" data-member="${code}"
            style="background:${team.dark}; border-color:${team.color}; color:${team.color};">${escapeHtml(code)}${done ? '<span class="drop-pick-tile-check">&#10003;</span>' : ''}</button>
        `;
        }).join('')}
      </div>
    </div>
  `;
  }).join('');
  setTimeout(() => { const l = document.getElementById('dropPickToResults'); if (l) l.onclick = goToResults; }, 0);
  return `<p class="drop-pick-prompt">Who's dropping a pick for ${escapeHtml(roundDateLabel)}?</p>${groups}
    <button type="button" class="drop-pick-btn drop-pick-results-link" id="dropPickToResults">Round finished? Enter results &rarr;</button>`;
}

function dropPickHeaderHtml() {
  const dp = state.dropPick;
  const team = DROP_PICK_TEAMS.find(t => t.members.includes(dp.member));
  const color = team ? team.color : 'var(--accent)';
  const dark = team ? team.dark : 'var(--panel2)';
  return `<div class="drop-pick-badge-row">
    <div class="drop-pick-badge" style="background:${dark}; color:${color}; border-color:${color};">${escapeHtml(dp.member)}</div>
    <div><p class="muted small" style="margin:0;">Dropping pick as</p><p style="margin:0; font-weight:500;">${escapeHtml(dp.member)}</p></div>
    <button type="button" class="drop-pick-btn" id="dropPickNotYou" style="margin-left:auto;">Not you?</button>
  </div>`;
}

function dropPickExistingHtml() {
  const p = state.dropPick.existingPick;
  return `${dropPickHeaderHtml()}
    <div class="drop-pick-existing-card">
      <p class="drop-pick-existing-label">You've already picked this round</p>
      <p class="drop-pick-existing-main">${escapeHtml(p.option)}</p>
      <p class="muted small">${escapeHtml(p.betType)} - odds ${escapeHtml(p.odds)} - ${escapeHtml(p.sport)}</p>
    </div>
    <button type="button" class="drop-pick-btn" id="dropPickChange" style="width:100%; border-color:var(--warn); color:var(--warn);">Change my pick</button>`;
}

function dropPickConfirmOverwriteHtml() {
  const p = state.dropPick.existingPick;
  return `${dropPickHeaderHtml()}
    <div class="drop-pick-warn-card">
      <p style="margin:0 0 4px; font-weight:500; color:var(--warn);">Replace your current pick?</p>
      <p class="muted small" style="margin:0;">Your existing pick (${escapeHtml(p.option)}, ${escapeHtml(p.betType)}, ${escapeHtml(p.odds)}) will be overwritten. This can't be undone from here.</p>
    </div>
    <div style="display:flex; gap:10px;">
      <button type="button" class="drop-pick-btn" id="dropPickCancelChange" style="flex:1;">Never mind</button>
      <button type="button" class="drop-pick-btn" id="dropPickProceedChange" style="flex:1; background:var(--warn); color:#1a1206; border-color:var(--warn);">Yes, change it</button>
    </div>`;
}

function dropPickFormHtml(data) {
  const dp = state.dropPick;
  const replacing = Boolean(dp.existingPick);
  return `${dropPickHeaderHtml()}
    ${celebrationMirrorHtml(MIRROR.crashFor(dp.member))}
    ${replacing ? `<p class="muted small" style="color:var(--warn);">Replacing your ${escapeHtml(dp.existingPick.option)} pick - fill in the new one below.</p>` : ''}

    <label class="drop-pick-label">Pick</label>
    <div class="drop-pick-search" id="dropPickSearch-option" data-field="option"></div>

    <label class="drop-pick-label">Bet type</label>
    <div class="drop-pick-search" id="dropPickSearch-betType" data-field="betType"></div>

    <label class="drop-pick-label">Sport</label>
    <div class="drop-pick-search" id="dropPickSearch-sport" data-field="sport" data-no-add-new="1"></div>
    <p class="muted small" id="dropPickSportNote" style="margin:2px 0 0;"></p>

    <label class="drop-pick-label">Odds</label>
    <input type="text" id="dropPickOdds" inputmode="decimal" placeholder="e.g. 1.85" value="${escapeHtml(dp.form.odds)}" class="drop-pick-input" />

    <div id="dropPickFormError" class="drop-pick-error" style="display:none;"></div>

    <button type="button" class="drop-pick-btn" id="dropPickSubmit" style="width:100%; margin-top:16px; background:var(--good); color:#04210f; border-color:var(--good);">Drop pick</button>`;
}

function dropPickDoneHtml() {
  return `${dropPickHeaderHtml()}
    <div style="text-align:center; padding:1.5rem 0;">
      <p style="color:var(--good); font-weight:500; margin:0 0 6px;">Pick dropped</p>
      <p class="muted small" id="dropPickDoneSummary"></p>
      <div id="dropPickTeamStatus"></div>
      <button type="button" class="drop-pick-btn" id="dropPickAnother" style="margin-top:16px;">Drop another (different member)</button>
    </div>`;
}

function dropPickTeamStatusHtml(teamComplete, teamStatus) {
  if (!teamStatus) return '';
  if (teamComplete) {
    return `<div class="drop-pick-team-complete-card">
      <p style="margin:0 0 4px; font-weight:600; color:#04210f;">Your team's complete - place the bet!</p>
      <p style="margin:0; font-size:13px; color:#0a3a1f;">${teamStatus.map(t => escapeHtml(t.member)).join(', ')} have all dropped a pick this round. Time to put the bet on with the bookmaker.</p>
      <div id="dropPickTeamPicks" class="drop-pick-team-picks"><p class="drop-pick-team-picks-note">Loading your team's picks...</p></div>
    </div>`;
  }
  const waiting = teamStatus.filter(t => !t.hasPicked).map(t => t.member);
  return `<p class="muted small" style="margin-top:10px;">Still waiting on: ${waiting.map(m => escapeHtml(m)).join(', ')}</p>`;
}

// A single generic search-select, reused for Pick, Bet type and Sport.
// Filters `list` as the member types and always shows "+ Add new" as the
// last row - one consistent rule instead of separately detecting a
// "no results" state. Sport passes data-no-add-new since it's a
// controlled vocabulary (the Sport (Combined) list) - a member should
// never be able to write in an arbitrary Sport value, since downstream
// Records/Worth Watching/Rate Your Pick logic depends on it matching a
// known value.
// Counts how many real picks (isRealPick) exist for each distinct value
// of a given field - "how many times has this exact Option/Bet type/
// Sport actually been picked before". Used to rank search-select results
// by real popularity instead of alphabetically, so a team like "NZ
// Warriors" that's picked constantly surfaces before an alphabetically
// earlier but rarely-picked entry.
function fieldPopularity(rows, fieldName) {
  const counts = {};
  rows.forEach(r => {
    if (!isRealPick(r)) return;
    const val = clean(r[fieldName]);
    if (!val) return;
    counts[val] = (counts[val] || 0) + 1;
  });
  return counts;
}

function renderSearchSelect(container, list, currentValue, onSelect, popularityMap) {
  const allowAddNew = container.dataset.noAddNew !== '1';
  container.innerHTML = `
    <input type="text" class="drop-pick-input" value="${escapeHtml(currentValue || '')}" placeholder="Start typing..." />
    <div class="drop-pick-search-results"></div>
  `;
  const input = container.querySelector('input');
  const resultsEl = container.querySelector('.drop-pick-search-results');

  function renderResults() {
    const q = input.value.trim().toLowerCase();
    resultsEl.innerHTML = '';
    if (!q) return;
    let matches = list.filter(o => o.toLowerCase().includes(q));
    if (popularityMap) {
      matches = matches.slice().sort((a, b) => {
        const diff = (popularityMap[b] || 0) - (popularityMap[a] || 0);
        return diff !== 0 ? diff : a.localeCompare(b);
      });
    }
    matches = matches.slice(0, 8);
    matches.forEach(m => {
      const row = document.createElement('div');
      row.className = 'drop-pick-search-row';
      row.textContent = m;
      row.onclick = () => { input.value = m; resultsEl.innerHTML = ''; onSelect(m, false); };
      resultsEl.appendChild(row);
    });
    if (allowAddNew && input.value.trim()) {
      const addNew = document.createElement('div');
      addNew.className = 'drop-pick-search-row drop-pick-search-add-new';
      addNew.innerHTML = `+ Add new: "${escapeHtml(input.value.trim())}"`;
      addNew.onclick = () => { resultsEl.innerHTML = ''; onSelect(input.value.trim(), true); };
      resultsEl.appendChild(addNew);
    }
  }

  input.addEventListener('input', renderResults);
  input.addEventListener('focus', renderResults);
  document.addEventListener('click', (e) => {
    if (!container.contains(e.target)) resultsEl.innerHTML = '';
  });
}

async function fetchDropPickLists() {
  if (state.dropPick.lists) return state.dropPick.lists;
  const res = await fetch(PICK_ENTRY_API_URL);
  const json = await res.json();
  // De-duplicate here rather than relying on the Sheet's Lists tab being
  // clean - a handful of exact duplicates (e.g. "Stand Down" appearing
  // twice) were confirmed present in the real data, and de-duping client
  // side means members never see a repeated entry regardless of whether
  // the Sheet itself ever gets tidied up.
  const dedupe = arr => [...new Set((arr || []).map(v => String(v).trim()))].sort((a, b) => a.localeCompare(b));
  state.dropPick.lists = {
    options: dedupe(json.options),
    betTypes: dedupe(json.betTypes),
    sports: dedupe(json.sports),
  };
  return state.dropPick.lists;
}

async function checkDropPickExisting(member) {
  const url = `${PICK_ENTRY_API_URL}?action=checkPick&member=${encodeURIComponent(member)}`;
  const res = await fetch(url);
  return res.json();
}

async function fetchDropPickRoundStatus() {
  const url = `${PICK_ENTRY_API_URL}?action=roundStatus`;
  const res = await fetch(url);
  return res.json();
}

async function submitDropPick(confirmOverwrite) {
  const dp = state.dropPick;
  const body = {
    memberCode: dp.member,
    option: dp.form.option,
    betType: dp.form.betType,
    sport: dp.form.sport,
    odds: dp.form.odds,
    confirmOverwrite: confirmOverwrite ? 'true' : 'false',
  };
  const res = await fetch(PICK_ENTRY_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' }, // avoids a CORS preflight Apps Script doesn't handle
    body: JSON.stringify(body),
  });
  return res.json();
}

// Team-complete card (Oct 2026): lists all three picks so whoever places
// the bet doesn't need the Spreadsheet. The submitter's pick comes from the
// form just sent; teammates' picks are fetched live via checkPick (the
// already-loaded state.raw can be stale for picks dropped since page load).
async function loadDropPickTeamPicks(member, form, teamStatus) {
  const el = () => document.getElementById('dropPickTeamPicks');
  const members = teamStatus.map(t => t.member);
  let rows;
  try {
    rows = await Promise.all(members.map(async m => {
      if (m === member) return { member: m, ...form };
      try {
        const check = await checkDropPickExisting(m);
        return check && check.hasExistingPick ? { member: m, ...check.existingPick } : { member: m, missing: true };
      } catch (e) {
        return { member: m, missing: true };
      }
    }));
  } catch (e) {
    rows = null;
  }
  const target = el();
  if (!target) return;
  target.innerHTML = dropPickTeamPicksHtml(rows);
}

function dropPickTeamPicksHtml(rows) {
  if (!rows || !rows.length) {
    return `<p class="drop-pick-team-picks-note">Couldn't load the picks - check the Spreadsheet for this round.</p>`;
  }
  const items = rows.map(r => r.missing
    ? `<li><span class="dptp-member">${escapeHtml(r.member)}</span><span class="dptp-pick muted">Couldn't load this pick</span></li>`
    : `<li><span class="dptp-member">${escapeHtml(r.member)}</span><span class="dptp-pick"><strong>${escapeHtml(r.option || '')}</strong>${r.betType ? ` <span class="dptp-sub">${escapeHtml(r.betType)}</span>` : ''}${r.sport ? ` <span class="dptp-sub">· ${escapeHtml(r.sport)}</span>` : ''}</span><span class="dptp-odds">${escapeHtml(String(r.odds || ''))}</span></li>`
  ).join('');
  const odds = rows.map(r => Number(r.odds));
  const combined = !rows.some(r => r.missing) && odds.every(o => Number.isFinite(o) && o > 1)
    ? odds.reduce((a, b) => a * b, 1)
    : null;
  return `<ul class="drop-pick-team-picks-list">${items}</ul>${combined ? `<p class="drop-pick-team-picks-note">Multi odds approx. <strong>${combined.toFixed(2)}</strong> - check against the TAB before placing.</p>` : ''}`;
}

function resetDropPick() {
  state.dropPick = {
    step: 'grid', member: null, lists: state.dropPick.lists, popularity: state.dropPick.popularity, existingPick: null,
    form: { option: '', betType: '', sport: '', odds: '', sportAutoFilled: false }, error: null,
    roundStatus: null, roundStatusLoading: false,
  };
  render();
}

async function selectDropPickMember(code) {
  state.dropPick.member = code;
  state.dropPick.step = 'checking';
  // Gives the back button something to "undo" back to the tile grid,
  // instead of falling through and exiting the Hub - see popstate in bind().
  history.pushState({ page: 'droppick', dropPickStep: 'checking' }, '');
  render();
  try {
    await fetchDropPickLists();
    const check = await checkDropPickExisting(code);
    if (check.error) {
      // Covers both "no matching row found" (found: false) and genuine
      // hard errors (unrecognised member, sheet missing) - either way,
      // something needs a human's attention, not a silent fall-through
      // to a blank form as if the member simply has no pick yet.
      state.dropPick.step = 'error';
      state.dropPick.error = check.error;
      render();
      return;
    }
    if (check.hasExistingPick) {
      state.dropPick.existingPick = check.existingPick;
      state.dropPick.step = 'existing';
    } else {
      state.dropPick.existingPick = null;
      state.dropPick.step = 'form';
    }
    render();
  } catch (err) {
    state.dropPick.step = 'error';
    state.dropPick.error = 'Could not reach the pick-entry service: ' + err.message;
    render();
  }
}

function bindDropAPick() {
  const dp = state.dropPick;

  document.querySelectorAll('.drop-pick-tile').forEach(btn => {
    btn.onclick = () => selectDropPickMember(btn.dataset.member);
  });

  const notYouBtn = document.getElementById('dropPickNotYou');
  if (notYouBtn) notYouBtn.onclick = resetDropPick;

  const changeBtn = document.getElementById('dropPickChange');
  if (changeBtn) changeBtn.onclick = () => { state.dropPick.step = 'confirmOverwrite'; render(); };

  const cancelChangeBtn = document.getElementById('dropPickCancelChange');
  if (cancelChangeBtn) cancelChangeBtn.onclick = () => { state.dropPick.step = 'existing'; render(); };

  const proceedChangeBtn = document.getElementById('dropPickProceedChange');
  if (proceedChangeBtn) proceedChangeBtn.onclick = () => { state.dropPick.step = 'form'; render(); };

  const retryBtn = document.getElementById('dropPickRetry');
  if (retryBtn) retryBtn.onclick = resetDropPick;

  const anotherBtn = document.getElementById('dropPickAnother');
  if (anotherBtn) anotherBtn.onclick = resetDropPick;

  if (dp.step === 'form' && dp.lists) {
    const optionEl = document.getElementById('dropPickSearch-option');
    const betTypeEl = document.getElementById('dropPickSearch-betType');
    const sportEl = document.getElementById('dropPickSearch-sport');
    const sportNoteEl = document.getElementById('dropPickSportNote');
    const oddsEl = document.getElementById('dropPickOdds');
    const errorEl = document.getElementById('dropPickFormError');
    const submitBtn = document.getElementById('dropPickSubmit');

    if (!dp.popularity) {
      dp.popularity = {
        option: fieldPopularity(state.raw, 'name'),
        betType: fieldPopularity(state.raw, 'betType'),
        sport: fieldPopularity(state.raw, 'sport'),
      };
    }

    const applySportSuggestion = (optionValue) => {
      const result = sportSuggestionForOption(state.raw, optionValue);
      if (result.confident) {
        dp.form.sport = result.suggestion;
        dp.form.sportAutoFilled = true;
        renderSearchSelect(sportEl, dp.lists.sports, dp.form.sport, (val) => {
          dp.form.sport = val; dp.form.sportAutoFilled = false;
        }, dp.popularity.sport);
        sportNoteEl.textContent = `Pre-filled from past picks of "${optionValue}" - still editable.`;
        sportNoteEl.style.color = 'var(--good)';
      } else {
        dp.form.sport = '';
        dp.form.sportAutoFilled = false;
        renderSearchSelect(sportEl, dp.lists.sports, '', (val) => { dp.form.sport = val; }, dp.popularity.sport);
        sportNoteEl.textContent = result.totalPicks
          ? `Past picks of "${optionValue}" have used more than one sport - choose which one applies.`
          : '';
        sportNoteEl.style.color = 'var(--muted)';
      }
    };

    renderSearchSelect(optionEl, dp.lists.options, dp.form.option, (val) => {
      dp.form.option = val;
      applySportSuggestion(val);
    }, dp.popularity.option);
    renderSearchSelect(betTypeEl, dp.lists.betTypes, dp.form.betType, (val) => { dp.form.betType = val; }, dp.popularity.betType);
    renderSearchSelect(sportEl, dp.lists.sports, dp.form.sport, (val) => { dp.form.sport = val; dp.form.sportAutoFilled = false; }, dp.popularity.sport);

    if (oddsEl) oddsEl.oninput = () => { dp.form.odds = oddsEl.value; };

    if (submitBtn) submitBtn.onclick = async () => {
      const odds = Number(dp.form.odds);
      if (!dp.form.option || !dp.form.betType || !dp.form.sport || !dp.form.odds || isNaN(odds) || odds <= 1) {
        errorEl.textContent = 'Fill in pick, bet type, sport, and a valid odds number (greater than 1) first.';
        errorEl.style.display = 'block';
        return;
      }
      errorEl.style.display = 'none';
      state.dropPick.step = 'submitting';
      render();
      try {
        const result = await submitDropPick(Boolean(dp.existingPick));
        if (result.success) {
          state.dropPick.step = 'done';
          render();
          setTimeout(() => {
            const el = document.getElementById('dropPickDoneSummary');
            if (el) el.textContent = `${dp.member} - ${dp.form.option} - ${dp.form.betType} - ${dp.form.odds} - ${dp.form.sport}`;
            const statusEl = document.getElementById('dropPickTeamStatus');
            if (statusEl) statusEl.innerHTML = dropPickTeamStatusHtml(result.teamComplete, result.teamStatus);
            if (result.teamComplete && result.teamStatus) loadDropPickTeamPicks(dp.member, { ...dp.form }, result.teamStatus);
          }, 0);
        } else {
          state.dropPick.step = 'form';
          render();
          setTimeout(() => {
            const err2 = document.getElementById('dropPickFormError');
            if (err2) { err2.textContent = result.error || 'Something went wrong submitting this pick.'; err2.style.display = 'block'; }
          }, 0);
        }
      } catch (err) {
        state.dropPick.step = 'form';
        render();
        setTimeout(() => {
          const err2 = document.getElementById('dropPickFormError');
          if (err2) { err2.textContent = 'Could not reach the pick-entry service: ' + err.message; err2.style.display = 'block'; }
        }, 0);
      }
    };
  }
}

// ==========================================================================
// Acknowledge payment (Oct 2026)
// Lets a member mark their own outstanding fines as paid from the Hub,
// instead of editing the Spreadsheet. Opened from the button on the back of
// Dashboard's Outstanding fines tile; same two-step shape as Drop a Pick
// (member tile grid, then that member's fines).
//
// Writes go through the existing Drop a Pick Web App (PICK_ENTRY_API_URL),
// via FineAck.gs - Code.gs is untouched. For each acknowledged fine it
// writes today's date into "Date MM / Fine Paid" and, only if the cell is
// empty, the fine amount into "Fines". Undo clears "Date MM / Fine Paid"
// only, leaving the amount as the record of what was owed.
//
// Identity: anyone can currently pick any member (same trust model as Drop
// a Pick). Once the Hub moves behind Cloudflare Access, fineAckOpen() can
// skip the grid and go straight to the signed-in member's own fines.
// ==========================================================================

function fineAckFinesFor(member) {
  const { members } = currentSeasonFines(state.raw);
  const entry = members.find(m => m.member === member);
  const fines = entry ? entry.fines : [];
  const newestFirst = (a, b) => (parseDMY(b.date) || 0) - (parseDMY(a.date) || 0);
  return {
    unpaid: fines.filter(f => !f.paid).sort(newestFirst),
    paid: fines.filter(f => f.paid).sort(newestFirst),
  };
}

// "Date MM / Fine Paid" may arrive from the feed as dd/mm/yyyy or as a full
// date string, depending on how the cell is formatted - always shown as
// dd/mm/yyyy.
function fineAckDateLabel(value) {
  const s = clean(value);
  if (!s) return '';
  if (parseDMY(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function fineAckToday() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function resetFineAck() {
  state.fineAck = { step: 'grid', member: null, selected: [], message: null };
  render();
}

function fineAckOpen() {
  // Fines are often paid straight into the Spreadsheet - fetch the latest
  // before anyone ticks anything, so the list matches the Sheet.
  refreshFeedQuietly(true);
  state.page = 'fineack';
  state.fineAck = { step: 'grid', member: null, selected: [], message: null };
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.page === 'dashboard'));
  history.pushState({ page: 'fineack' }, '');
  render();
  window.scrollTo(0, 0);
}

function bindFineAckOpen() {
  const btn = document.getElementById('fineAckOpen');
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', (e) => {
    e.stopPropagation(); // the button sits inside a flip-tile - don't flip it back
    fineAckOpen();
  });
}

function fineAckHeaderHtml() {
  const code = state.fineAck.member;
  const team = DROP_PICK_TEAMS.find(t => t.members.includes(code));
  const color = team ? team.color : 'var(--accent)';
  const dark = team ? team.dark : 'var(--panel2)';
  return `<div class="drop-pick-badge-row">
    <div class="drop-pick-badge" style="background:${dark}; color:${color}; border-color:${color};">${escapeHtml(code)}</div>
    <div><p class="muted small" style="margin:0;">Acknowledging payment for</p><p style="margin:0; font-weight:500;">${escapeHtml(code)}</p></div>
    <button type="button" class="drop-pick-btn" id="fineAckNotYou" style="margin-left:auto;">Not you?</button>
  </div>`;
}

function fineAckGridHtml() {
  const groups = DROP_PICK_TEAMS.map(team => `
    <div class="drop-pick-team">
      <p class="drop-pick-team-label" style="color:${team.color};"><span>${escapeHtml(team.name)}</span></p>
      <div class="drop-pick-tile-row">
        ${team.members.map(code => {
          const owing = fineAckFinesFor(code).unpaid.reduce((s, f) => s + f.amount, 0);
          return `<button type="button" class="drop-pick-tile fine-ack-tile${owing ? '' : ' drop-pick-tile-done'}" data-fine-member="${code}"
            style="background:${team.dark}; border-color:${team.color}; color:${team.color};">${escapeHtml(code)}<span class="fine-tile-owing">${owing ? `${fmtMoney(owing)} owing` : 'All square'}</span></button>`;
        }).join('')}
      </div>
    </div>`).join('');
  return `<p class="drop-pick-prompt">Whose payment are you acknowledging?</p>${groups}`;
}

function fineAckFinesHtml() {
  const fa = state.fineAck;
  const { unpaid, paid } = fineAckFinesFor(fa.member);
  const selectedTotal = unpaid.filter(f => fa.selected.includes(f.date)).reduce((s, f) => s + f.amount, 0);
  const toneColor = { good: 'var(--good)', bad: 'var(--bad)', muted: 'var(--muted)' };
  const msg = fa.message
    ? `<p class="fine-msg" style="color:${toneColor[fa.message.tone] || 'var(--muted)'};">${escapeHtml(fa.message.text)}</p>`
    : '';
  const unpaidBlock = unpaid.length
    ? `<p class="drop-pick-existing-label">Unpaid this season</p>
       ${unpaid.map(f => `<label class="fine-row${fa.selected.includes(f.date) ? ' is-selected' : ''}">
         <input type="checkbox" data-fine-date="${escapeHtml(f.date)}" ${fa.selected.includes(f.date) ? 'checked' : ''}>
         <span class="fine-row-date">Round ${escapeHtml(f.date)}</span><span class="fine-row-amt">${fmtMoney(f.amount)}</span></label>`).join('')}
       <button type="button" class="drop-pick-btn fine-confirm-btn" id="fineAckConfirm">${selectedTotal ? `Confirm ${fmtMoney(selectedTotal)} paid` : 'Tick the fines you\'ve paid'}</button>`
    : `<div class="drop-pick-existing-card"><p style="margin:0; color:var(--good); font-weight:500;">All square - nothing owing this season.</p></div>`;
  const paidBlock = paid.length
    ? `<p class="drop-pick-existing-label" style="margin-top:22px;">Paid this season</p>
       ${paid.map(f => `<div class="fine-row fine-row-paid">
         <span class="fine-row-date">Round ${escapeHtml(f.date)}${f.paidOn ? `<span class="muted small" style="display:block;">Paid ${escapeHtml(fineAckDateLabel(f.paidOn))}</span>` : ''}</span>
         <span class="fine-row-amt">${fmtMoney(f.amount)}</span>
         <button type="button" class="drop-pick-btn fine-undo-btn" data-undo-date="${escapeHtml(f.date)}">Undo</button></div>`).join('')}`
    : '';
  return `${fineAckHeaderHtml()}${msg}${unpaidBlock}${paidBlock}`;
}

function fineAckPage() {
  const fa = state.fineAck;
  let body;
  if (fa.step === 'grid') body = fineAckGridHtml();
  else if (fa.step === 'saving') body = `${fineAckHeaderHtml()}<p class="muted">Saving...</p>`;
  else body = fineAckFinesHtml();
  setTimeout(bindFineAck, 0);
  return `<div class="page-header"><h1>Acknowledge payment</h1></div>
    <div class="panel drop-pick-panel">
      <button type="button" class="drop-pick-btn fine-back-btn" id="fineAckBack">&larr; Back to Dashboard</button>
      ${body}
    </div>`;
}

async function postFineAction(body) {
  const res = await fetch(PICK_ENTRY_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' }, // avoids a CORS preflight Apps Script doesn't handle
    body: JSON.stringify(body),
  });
  return res.json();
}

// Mirrors a successful write onto the already-loaded row, so every tile
// (Outstanding fines, Gross revenue, YTD position) updates immediately
// without re-fetching the whole Sheet feed.
function applyFinePaidLocally(fine, paidOn) {
  const row = fine.rowRef && fine.rowRef.row;
  if (!row) return;
  row['Date MM / Fine Paid'] = paidOn;
  if (paidOn && !(fineAmountOf(row.Fines) > 0)) row.Fines = fine.amount;
  // Undo: the amount is the Syndicate's paid marker, so it's cleared too.
  if (!paidOn) row.Fines = '';
}

async function confirmFineAck() {
  const fa = state.fineAck;
  const toPay = fineAckFinesFor(fa.member).unpaid.filter(f => fa.selected.includes(f.date));
  if (!toPay.length) {
    fa.message = { text: 'Tick at least one fine first.', tone: 'bad' };
    render();
    return;
  }
  fa.step = 'saving';
  fa.message = null;
  render();
  try {
    const result = await postFineAction({
      action: 'ackFines',
      memberCode: fa.member,
      fines: toPay.map(f => ({ date: f.date, amount: f.amount })),
    });
    if (!result || result.error) throw new Error((result && result.error) || 'No response');
    const done = new Set((result.results || []).filter(r => r.status === 'paid' || r.status === 'alreadyPaid').map(r => r.date));
    const today = fineAckToday();
    let total = 0;
    toPay.forEach(f => {
      if (done.has(f.date)) { applyFinePaidLocally(f, today); total += f.amount; }
    });
    const missed = toPay.length - done.size;
    fa.selected = [];
    fa.message = missed
      ? { text: `Recorded ${fmtMoney(total)}, but ${missed} fine${missed === 1 ? '' : 's'} couldn't be found in the Sheet - check with the treasurer.`, tone: 'bad' }
      : { text: `Payment of ${fmtMoney(total)} recorded - thanks.`, tone: 'good' };
  } catch (err) {
    fa.message = { text: `Couldn't save the payment (${err.message}). Nothing was changed - try again.`, tone: 'bad' };
  }
  fa.step = 'fines';
  render();
}

async function undoFineAck(date, btn) {
  const fa = state.fineAck;
  const fine = fineAckFinesFor(fa.member).paid.find(f => f.date === date);
  if (!fine) return;
  btn.disabled = true;
  btn.textContent = 'Undoing...';
  try {
    const result = await postFineAction({ action: 'undoFine', memberCode: fa.member, date });
    if (!result || result.error) throw new Error((result && result.error) || 'No response');
    applyFinePaidLocally(fine, '');
    fa.message = { text: `Round ${date} moved back to unpaid.`, tone: 'muted' };
  } catch (err) {
    fa.message = { text: `Couldn't undo (${err.message}). Nothing was changed - try again.`, tone: 'bad' };
  }
  render();
}

function bindFineAck() {
  const fa = state.fineAck;

  const backBtn = document.getElementById('fineAckBack');
  if (backBtn) backBtn.onclick = () => {
    state.page = 'dashboard';
    history.pushState({ page: 'dashboard' }, '');
    render();
  };

  document.querySelectorAll('[data-fine-member]').forEach(btn => {
    btn.onclick = () => {
      fa.member = btn.dataset.fineMember;
      fa.step = 'fines';
      fa.message = null;
      fa.selected = fineAckFinesFor(fa.member).unpaid.map(f => f.date); // all ticked to start
      history.pushState({ page: 'fineack', fineAckStep: 'fines' }, '');
      render();
    };
  });

  const notYouBtn = document.getElementById('fineAckNotYou');
  if (notYouBtn) notYouBtn.onclick = resetFineAck;

  document.querySelectorAll('[data-fine-date]').forEach(cb => {
    cb.onchange = () => {
      const date = cb.dataset.fineDate;
      fa.selected = cb.checked ? [...new Set([...fa.selected, date])] : fa.selected.filter(d => d !== date);
      fa.message = null;
      render();
    };
  });

  const confirmBtn = document.getElementById('fineAckConfirm');
  if (confirmBtn) confirmBtn.onclick = confirmFineAck;

  document.querySelectorAll('[data-undo-date]').forEach(btn => {
    btn.onclick = () => undoFineAck(btn.dataset.undoDate, btn);
  });
}

// ---------- Phone layout clean-up (v7.3 proposal) ----------
// ==========================================================================
// Results tab (v8.0, Nov 2026)
// Members enter each round's results (Win / Loss / N/A per pick) and their
// team's MM payout, and can attach the TAB bet slip screenshot. Reads and
// writes Raw_Live directly through the Drop a Pick Web App (Results.gs) -
// the same live-from-the-Sheet approach as Drop a Pick, so it never works
// from a stale copy. Anyone can save (trust-based, like Drop a Pick).
//
// Payouts go on the team CAPTAIN's row (first-named member in TEAM_MAP),
// matching how they're entered in the Sheet by hand; Results.gs clears the
// other two rows for that round so a payout is never counted twice.
// ==========================================================================

const TWO_PLUS_ODDS = 2; // $2.00 and above - same line as the +3 Presidency points
const DEFAULT_MM_STAKE = 25;
// Bet slip upload is built but switched off (Nov 2026): Abba handles slips
// separately and doesn't want the Sheet changed. Set to true (and add an
// "MM Slip" column to Raw_Live + the uploadSlip code back into Results.gs)
// to turn it on.
const SHOW_BET_SLIPS = false;

state.results = {
  loading: false,
  data: null, // { date, rounds, members: [...], slipColumn }
  error: null,
  draft: null, // { results: {code: 'Win'|'Loss'|'NA'|''}, payouts: {team: '187.40'}, stakes: {team: 25}, stakeOpen: {team: bool} }
  saving: false,
  message: null, // { text, tone }
  slipBusy: {}, // team -> true while uploading
  earlyRound: null, // this week's round, when it opened early (7+ of 12 picks in)
};

function resultsHasChanges() {
  const rs = state.results;
  if (!rs.data || !rs.draft) return false;
  const p = resultsSavePayload();
  return Object.keys(p.results).length > 0 || Object.keys(p.payouts).length > 0;
}

function resetResultsDraft() {
  const rs = state.results;
  const members = (rs.data && rs.data.members) || [];
  const draft = { results: {}, payouts: {}, stakes: {}, stakeOpen: {} };
  members.forEach(m => { draft.results[m.member] = m.result || ''; });
  DROP_PICK_TEAMS.forEach(team => {
    const loaded = resultsLoadedPayout(team.name);
    draft.payouts[team.name] = loaded > 0 ? loaded.toFixed(2) : '';
    draft.stakes[team.name] = DEFAULT_MM_STAKE;
  });
  rs.draft = draft;
}

function resultsMember(code) {
  const rs = state.results;
  return rs.data && rs.data.members ? rs.data.members.find(m => m.member === code) : null;
}

// MM Return already in the Sheet for this team and round - summed across
// all three rows, in case one was typed on a non-captain row by hand.
function resultsLoadedPayout(teamName) {
  const rs = state.results;
  if (!rs.data) return 0;
  return rs.data.members
    .filter(m => m.team === teamName)
    .reduce((sum, m) => sum + (Number(String(m.mmReturn ?? '').replace(/[^0-9.]/g, '')) || 0), 0);
}

function resultsCaptainSlip(teamName) {
  const rs = state.results;
  if (!rs.data) return '';
  const withSlip = rs.data.members.find(m => m.team === teamName && m.mmSlip);
  return withSlip ? withSlip.mmSlip : '';
}

// Team status from the draft (what's on screen, saved or not).
function resultsTeamStatus(team) {
  const draft = state.results.draft;
  const picks = team.members.map(code => ({ code, member: resultsMember(code), result: draft.results[code] || '' }));
  const losses = picks.filter(p => p.result === 'Loss');
  const pending = picks.filter(p => !p.result);
  const won = losses.length === 0 && pending.length === 0;
  let label, tone;
  if (losses.length === 1 && pending.length === 0) { label = `MM lost · ${losses[0].code} MM Killer`; tone = 'bad'; }
  else if (losses.length) { label = losses.length === 3 ? 'MM lost · Tier Crasher' : 'MM lost'; tone = 'bad'; }
  else if (pending.length) { label = `Waiting on ${pending.length}`; tone = 'muted'; }
  else { label = 'MM won'; tone = 'good'; }
  const legOdds = picks.filter(p => p.result === 'Win').map(p => Number(p.member && p.member.odds));
  const combined = legOdds.length && legOdds.every(o => Number.isFinite(o) && o > 1) ? legOdds.reduce((a, b) => a * b, 1) : null;
  return { picks, won, label, tone, combined, legOdds };
}

// Round-wide outcome from what's on screen: Perfect Round (every pick won)
// or Lonesome Loser (the only losing pick in the whole syndicate). Only
// decided once every real pick has a result; N/A and Stand Downs don't
// count as losses. Saving the round writes it into the Sheet's "Lonesome
// Loser?" column (Results.gs), which Records and the AGM report count.
// Results lock (48h after a round's last result - enforced by Results.gs;
// the Hub just reflects it). Returns the lock object from the Web App.
function resultsLock() {
  const rs = state.results;
  return (rs.data && rs.data.lock) || { complete: false, locked: false };
}

function resultsLockTimeLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function resultsRoundSummary() {
  const rs = state.results;
  if (!rs.data || !rs.draft) return null;
  const real = rs.data.members.filter(m => m.found && m.option && lower(m.option) !== 'stand down' && lower(m.betType) !== 'stand down');
  if (!real.length || real.some(m => !rs.draft.results[m.member])) return null;
  const losers = real.filter(m => rs.draft.results[m.member] === 'Loss').map(m => m.member);
  if (losers.length === 0) return { type: 'perfect' };
  if (losers.length === 1) return { type: 'lonesome', member: losers[0] };
  return null;
}

function resultsSavePayload() {
  const rs = state.results;
  const out = { results: {}, payouts: {} };
  if (!rs.data || !rs.draft) return out;
  rs.data.members.forEach(m => {
    if (!m.found) return;
    const now = rs.draft.results[m.member] || '';
    if (now !== (m.result || '')) out.results[m.member] = now;
  });
  DROP_PICK_TEAMS.forEach(team => {
    const status = resultsTeamStatus(team);
    const loaded = resultsLoadedPayout(team.name);
    const captain = team.members[0];
    const captainLoaded = Number(String((resultsMember(captain) || {}).mmReturn ?? '').replace(/[^0-9.]/g, '')) || 0;
    if (status.won) {
      const typed = String(rs.draft.payouts[team.name] ?? '').trim();
      if (typed === '') return; // not entered yet - leave the Sheet alone
      const amount = Number(typed.replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(amount)) return;
      // Also re-save when the right total is sitting on a non-captain row,
      // so it moves to the captain's row.
      if (Math.abs(amount - loaded) > 0.004 || Math.abs(captainLoaded - loaded) > 0.004) out.payouts[team.name] = Math.round(amount * 100) / 100;
    } else if (loaded > 0 && !status.picks.some(p => !p.result)) {
      // MM now shows as lost but a payout is still recorded - clear it.
      out.payouts[team.name] = '';
    }
  });
  return out;
}

function resultsPayoutError() {
  const rs = state.results;
  for (const team of DROP_PICK_TEAMS) {
    if (!resultsTeamStatus(team).won) continue;
    const typed = String(rs.draft.payouts[team.name] ?? '').trim();
    if (typed && !(Number(typed.replace(/[^0-9.]/g, '')) >= 0 && /\d/.test(typed))) return `${team.name}'s payout isn't a number.`;
  }
  return null;
}

async function resultsFetch(date) {
  const url = `${PICK_ENTRY_API_URL}?action=roundResults${date ? `&date=${encodeURIComponent(date)}` : ''}&v=${Date.now()}`;
  const res = await fetch(url, { cache: 'no-store' });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json;
}

// This week's round opens on the Results tab as soon as a majority of
// members (7 of 12) have dropped their pick - before Friday arrives. Results.gs
// only lists rounds dated today or earlier, but returns any round asked for
// by date, so the Hub asks for this week's round itself and checks the live
// pick count. The Hub's own copy of the data is only used to skip that extra
// request when this week has no picks at all yet (e.g. every weekend).
function resultsMajorityIn(json) {
  const found = (json.members || []).filter(m => m.found);
  const picked = found.filter(m => clean(m.option) !== '').length;
  return found.length > 0 && picked >= Math.floor(found.length / 2) + 1;
}

async function openResultsDefault() {
  const rs = state.results;
  rs.loading = true;
  rs.error = null;
  render();
  try {
    const week = currentRoundDateLabel();
    const anyPicks = state.raw.some(r => r.date === week && clean(r.name) !== '' && isRealPick(r));
    let json = null;
    rs.earlyRound = null;
    if (anyPicks) {
      const early = await resultsFetch(week);
      if (resultsMajorityIn(early)) { json = early; rs.earlyRound = week; }
    }
    if (!json) json = await resultsFetch(null);
    rs.data = json;
    resetResultsDraft();
  } catch (err) {
    rs.error = `Couldn't load the round from the Sheet: ${err.message}`;
  } finally {
    rs.loading = false;
    render();
  }
}

async function fetchRoundResults(date) {
  if (!date) return openResultsDefault();
  const rs = state.results;
  rs.loading = true;
  rs.error = null;
  render();
  try {
    rs.data = await resultsFetch(date);
    resetResultsDraft();
  } catch (err) {
    rs.error = `Couldn't load the round from the Sheet: ${err.message}`;
  } finally {
    rs.loading = false;
    render();
  }
}

async function saveRoundResults() {
  const rs = state.results;
  const payoutError = resultsPayoutError();
  if (payoutError) { rs.message = { text: payoutError, tone: 'bad' }; render(); return; }
  const payload = resultsSavePayload();
  if (!Object.keys(payload.results).length && !Object.keys(payload.payouts).length) {
    rs.message = { text: 'Nothing has changed since the last save.', tone: 'muted' };
    render();
    return;
  }
  rs.saving = true;
  rs.message = null;
  render();
  try {
    // postFineAction is just the shared "POST JSON to the Web App" helper.
    const result = await postFineAction({ action: 'saveRound', date: rs.data.date, results: payload.results, payouts: payload.payouts });
    if (result && result.locked) {
      rs.saving = false;
      await fetchRoundResults(rs.data.date);
      rs.message = { text: result.error, tone: 'bad' };
      render();
      return;
    }
    if (!result || !result.success) throw new Error((result && result.error) || 'No response');
    const n = result.resultsSaved, p = result.payoutsSaved;
    const parts = [];
    if (n) parts.push(`${n} result${n === 1 ? '' : 's'}`);
    if (p) parts.push(`${p} payout${p === 1 ? '' : 's'}`);
    rs.message = result.missing && result.missing.length
      ? { text: `Saved, but no Sheet row was found for ${result.missing.join(', ')} on ${rs.data.date}.`, tone: 'bad' }
      : { text: `${parts.join(' and ')} saved to the Sheet.${result.lonesomeLoser ? ` ${result.lonesomeLoser} recorded as Lonesome Loser.` : ''}`, tone: 'good' };
    rs.saving = false;
    const keepMessage = rs.message;
    await fetchRoundResults(rs.data.date);
    rs.message = keepMessage;
    render();
    refreshFeedQuietly(true); // Dashboard, Stats and Records pick it up
  } catch (err) {
    rs.saving = false;
    rs.message = { text: `Couldn't save: ${err.message}. Nothing was lost - try again.`, tone: 'bad' };
    render();
  }
}

// Screenshots can be several MB - shrink to a JPEG (max 1600px on the long
// side) before sending, which keeps uploads quick on mobile data.
function shrinkImageToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not an image'));
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82).split(',')[1]);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadResultsSlip(teamName, file) {
  const rs = state.results;
  rs.slipBusy[teamName] = true;
  rs.message = null;
  render();
  try {
    const data = await shrinkImageToBase64(file);
    const result = await postFineAction({ action: 'uploadSlip', date: rs.data.date, team: teamName, mimeType: 'image/jpeg', data });
    if (!result || !result.success) throw new Error((result && result.error) || 'No response');
    const captain = resultsMember(DROP_PICK_TEAMS.find(t => t.name === teamName).members[0]);
    if (captain) captain.mmSlip = result.url;
    rs.message = { text: `${teamName}'s bet slip saved.`, tone: 'good' };
  } catch (err) {
    rs.message = { text: `Couldn't save the slip: ${err.message}`, tone: 'bad' };
  } finally {
    rs.slipBusy[teamName] = false;
    render();
  }
}

function driveFileId(url) {
  const m = String(url || '').match(/\/d\/([A-Za-z0-9_-]+)/) || String(url || '').match(/[?&]id=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

function resultsPickRowHtml(code, team) {
  const rs = state.results;
  const m = resultsMember(code);
  const current = rs.draft.results[code] || '';
  const odds = m ? Number(m.odds) : NaN;
  const twoPlus = current === 'Win' && Number.isFinite(odds) && odds >= TWO_PLUS_ODDS;
  let pickText;
  if (!m || !m.found) pickText = `<span class="muted">No Sheet row for this round</span>`;
  else if (!m.option) pickText = `<span class="muted">No pick dropped</span>`;
  else pickText = `${escapeHtml(m.option)}${m.betType ? ` <span class="muted small">${escapeHtml(m.betType)}</span>` : ''} <span class="${Number.isFinite(odds) && odds >= TWO_PLUS_ODDS ? 'results-odds-gold' : 'muted'} small">@${Number.isFinite(odds) ? odds.toFixed(2) : escapeHtml(m.odds || '?')}</span>`;
  const buttons = (m && m.found) ? [['Win', 'Win'], ['Loss', 'Loss'], ['NA', 'N/A']].map(([value, label]) =>
    `<button type="button" class="results-btn${current === value ? ` is-${value.toLowerCase()}` : ''}" data-results-member="${code}" data-results-value="${value}"${resultsLock().locked ? ' disabled' : ''}>${label}</button>`
  ).join('') : '';
  return `<div class="results-pick${twoPlus ? ' is-two-plus' : ''}">
    <div class="results-pick-text">
      <p><strong>${escapeHtml(code)}</strong>${code === team.members[0] ? '<span class="muted small"> (c)</span>' : ''} · ${pickText}</p>
      ${twoPlus ? `<p><span class="results-two-plus-badge">★ $2+ winner</span></p>` : ''}
      ${(() => { const sum = resultsRoundSummary(); return sum && sum.type === 'lonesome' && sum.member === code ? `<p><span class="results-lonesome-badge">Lonesome Loser</span></p>` : ''; })()}
    </div>
    <div class="results-btns">${buttons}</div>
  </div>`;
}

function resultsPayoutBoxHtml(team, status) {
  // Fully manual (Nov 2026): no estimate or stake - the amount comes from
  // the TAB slip screenshot the member shares separately.
  const rs = state.results;
  const typed = rs.draft.payouts[team.name] ?? '';
  const payoutLocked = resultsLock().locked && resultsLoadedPayout(team.name) > 0;
  const slip = resultsCaptainSlip(team.name);
  const slipId = driveFileId(slip);
  const busy = rs.slipBusy[team.name];
  const slipHtml = !SHOW_BET_SLIPS ? ''
    : !rs.data.slipColumn
    ? `<p class="muted small">Bet slips switch on once the MM Slip column is added to Raw_Live.</p>`
    : slip
      ? `<div class="results-slip-row">${slipId ? `<a href="${escapeHtml(slip)}" target="_blank" rel="noopener"><img class="results-slip-thumb" src="https://drive.google.com/thumbnail?id=${escapeHtml(slipId)}&sz=w200" alt="${escapeHtml(team.name)} bet slip"></a>` : ''}<span class="good small">\u2713 Slip saved \u00b7 <a href="${escapeHtml(slip)}" target="_blank" rel="noopener">view</a></span><button type="button" class="results-link" data-results-slip="${escapeHtml(team.name)}">replace</button></div>`
      : `<div class="results-slip-row"><button type="button" class="drop-pick-btn" data-results-slip="${escapeHtml(team.name)}"${busy ? ' disabled' : ''}>${busy ? 'Saving slip...' : '+ Add bet slip'}</button>${busy ? '' : '<span class="results-slip-missing small">\u26a0 Slip missing</span>'}</div>`;
  return `<div class="results-payout">
    <p class="results-payout-title">Team payout <span class="muted small">\u00b7 goes on ${escapeHtml(team.members[0])}'s row</span></p>
    <div class="results-payout-input">$<input type="text" inputmode="decimal" placeholder="0.00" value="${escapeHtml(typed)}" data-results-payout="${escapeHtml(team.name)}"${payoutLocked ? ' disabled' : ''}></div>
    <p class="muted small results-payout-est">${payoutLocked ? 'Locked - the round was completed more than 48 hours ago.' : 'Enter the payout shown on the TAB slip.'}</p>
    ${slipHtml}
  </div>`;
}

function resultsTeamCardHtml(team) {
  const status = resultsTeamStatus(team);
  const toneColor = status.tone === 'good' ? 'var(--good)' : status.tone === 'bad' ? 'var(--bad)' : 'var(--muted)';
  return `<div class="results-team" style="border-top-color:${team.color};">
    <div class="results-team-head"><p style="color:${team.color};">${escapeHtml(team.name)}</p><span class="results-pill" style="color:${toneColor}; border-color:${toneColor};">${escapeHtml(status.label)}</span></div>
    ${team.members.map(code => resultsPickRowHtml(code, team)).join('')}
    ${status.won ? resultsPayoutBoxHtml(team, status) : ''}
  </div>`;
}

// ---------- Team MM returns: this round, this quarter, this season ----------
// From the main Sheet feed (state.raw), so it includes every payout ever
// entered, by the Hub or by hand. Each MM counts once per team, because the
// payout sits on one row only.
function teamMMReturnsRows(roundDate) {
  const cy = currentYear(state.raw);
  // Syndicate quarters (Q1 Aug-Oct, Q2 Nov-Jan, Q3 Feb-Apr, Q4 May-Jul),
  // from the Sheet's Quarter column - the quarter the chosen round is in.
  const quarter = agmQuarterOf({ date: roundDate, row: {} });
  const season = state.raw.filter(r => seasonEqual(r.year, cy));
  const sum = rows => rows.reduce((s, r) => s + (r.mmReturn || 0), 0);
  const rows = TEAM_ORDER.map(team => {
    const teamRows = season.filter(r => teamOf(r.member) === team);
    const quarterRows = quarter ? teamRows.filter(r => agmQuarterOf(r) === quarter) : [];
    return {
      team,
      week: sum(teamRows.filter(r => r.date === roundDate)),
      quarter: sum(quarterRows),
      season: sum(teamRows),
    };
  });
  const total = key => rows.reduce((s, r) => s + r[key], 0);
  rows.push({ team: 'Syndicate', isTotal: true, week: total('week'), quarter: total('quarter'), season: total('season') });
  return rows;
}

function teamMMReturnsPanelHtml(roundDate) {
  const cy = currentYear(state.raw);
  const rows = teamMMReturnsRows(roundDate);
  const teamColor = name => (DROP_PICK_TEAMS.find(t => t.name === name) || {}).color || 'var(--muted)';
  const cell = v => `<td class="num${v > 0 ? ' good' : ''}">${v > 0 ? fmtMoney(v) : '–'}</td>`;
  const body = rows.map(r => `<tr${r.isTotal ? ' class="results-total-row"' : ''}><td>${r.isTotal ? '' : `<span class="results-dot" style="background:${teamColor(r.team)};"></span>`}${escapeHtml(r.team)}</td>${cell(r.week)}${cell(r.quarter)}${cell(r.season)}</tr>`).join('');
  return `<div class="panel standings-panel">
    <h3>Team MM returns</h3>
    <p class="muted small">Gross payouts from the Sheet, for the chosen round, its syndicate quarter and the season. Updates a few seconds after each save.</p>
    <div class="mini-table-wrap"><table class="mini-table"><thead><tr><th>Team</th><th class="num">${escapeHtml(roundDate || 'This round')}</th><th class="num">${escapeHtml(agmQuarterOf({ date: roundDate, row: {} }) || 'Quarter')}</th><th class="num">${escapeHtml(cy || 'Season')}</th></tr></thead><tbody>${body}</tbody></table></div>
  </div>`;
}

function resultsPage() {
  const rs = state.results;
  setTimeout(bindResults, 0);
  if (!rs.data && !rs.loading && !rs.error) setTimeout(() => fetchRoundResults(null), 0);

  const header = `<div class="page-header"><h1>Results</h1></div>`;
  if (rs.loading && !rs.data) return `${header}<div class="panel results-panel"><p class="muted">Loading the round from the Sheet...</p></div>`;
  if (rs.error && !rs.data) return `${header}<div class="panel results-panel"><p style="color:var(--bad);">${escapeHtml(rs.error)}</p><button type="button" class="drop-pick-btn" id="resultsRetry">Try again</button></div>`;
  if (!rs.data) return `${header}<div class="panel results-panel"><p class="muted">Loading...</p></div>`;

  const resulted = rs.data.members.filter(m => m.found && rs.draft.results[m.member]).length;
  const total = rs.data.members.filter(m => m.found).length;
  const serverRounds = rs.data.rounds && rs.data.rounds.length ? rs.data.rounds : [];
  const rounds = [...new Set([rs.earlyRound, rs.data.date, ...serverRounds].filter(Boolean))]
    .sort((a, b) => (parseDMY(b) || 0) - (parseDMY(a) || 0));
  const picker = `<select id="resultsRound" class="results-round-select"${rs.loading || rs.saving ? ' disabled' : ''}>${rounds.map(d => `<option value="${escapeHtml(d)}"${d === rs.data.date ? ' selected' : ''}>Round: ${escapeHtml(d)}</option>`).join('')}</select>`;
  const msg = rs.message ? `<p class="results-message" style="color:${rs.message.tone === 'good' ? 'var(--good)' : rs.message.tone === 'bad' ? 'var(--bad)' : 'var(--muted)'};">${escapeHtml(rs.message.text)}</p>` : '';
  const changes = resultsHasChanges();

  return `${header}
    <div class="panel results-panel">
      <div class="results-top">${picker}<span class="muted small">${resulted} of ${total} picks resulted</span></div>
      ${rs.loading ? '<p class="muted small">Loading...</p>' : ''}
      ${(() => { const lock = resultsLock();
        if (lock.locked) return `<div class="results-lock is-locked">\ud83d\udd12 Locked \u00b7 this round's results can no longer be changed in the Hub</div>`;
        if (lock.complete && lock.lockAt) return `<div class="results-lock">All results in \u00b7 corrections close ${escapeHtml(resultsLockTimeLabel(lock.lockAt))}</div>`;
        return ''; })()}
      ${(() => { const sum = resultsRoundSummary();
        if (!sum) return '';
        return sum.type === 'perfect'
          ? `<div class="results-round-summary is-perfect">Perfect Round · every pick won</div>`
          : `<div class="results-round-summary is-lonesome">Lonesome Loser · ${escapeHtml(sum.member)} was the only losing pick this round</div>`; })()}
      ${DROP_PICK_TEAMS.map(resultsTeamCardHtml).join('')}
      <button type="button" class="results-save" id="resultsSave"${rs.saving ? ' disabled' : ''}>${rs.saving ? 'Saving...' : changes ? 'Save round' : 'Saved'}</button>
      ${msg}
    </div>
    ${teamMMReturnsPanelHtml(rs.data.date)}`;
}

function bindResults() {
  const rs = state.results;
  const retry = document.getElementById('resultsRetry');
  if (retry) retry.onclick = () => fetchRoundResults(null);
  if (!rs.data || !rs.draft) return;

  const round = document.getElementById('resultsRound');
  if (round) round.onchange = () => {
    if (resultsHasChanges() && !window.confirm('You have unsaved results for this round. Switch round and lose them?')) {
      round.value = rs.data.date;
      return;
    }
    rs.message = null;
    fetchRoundResults(round.value);
  };

  document.querySelectorAll('[data-results-member]').forEach(btn => {
    btn.onclick = () => {
      const code = btn.dataset.resultsMember;
      const value = btn.dataset.resultsValue;
      rs.draft.results[code] = rs.draft.results[code] === value ? '' : value; // tap again to clear
      rs.message = null;
      render();
    };
  });

  document.querySelectorAll('[data-results-payout]').forEach(input => {
    input.oninput = () => {
      rs.draft.payouts[input.dataset.resultsPayout] = input.value;
      const save = document.getElementById('resultsSave');
      if (save && !rs.saving) save.textContent = resultsHasChanges() ? 'Save round' : 'Saved';
    };
  });

  document.querySelectorAll('[data-results-slip]').forEach(btn => {
    btn.onclick = () => {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/*';
      picker.onchange = () => { if (picker.files && picker.files[0]) uploadResultsSlip(btn.dataset.resultsSlip, picker.files[0]); };
      picker.click();
    };
  });

  const save = document.getElementById('resultsSave');
  if (save) save.onclick = saveRoundResults;
}

function goToResults() {
  state.page = 'results';
  state.results.data = null;
  state.results.error = null;
  state.results.message = null;
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.page === 'results'));
  history.pushState({ page: 'results' }, '');
  render();
}

// ---------- $2+ winners: Dashboard banner and Records "$2+ Club" ----------

function twoPlusWins(rows) {
  return rows.filter(r => r.win && isRealPick(r) && Number.isFinite(r.odds) && r.odds >= TWO_PLUS_ODDS);
}

function twoPlusClubRows(seasonData, allTimeData) {
  const season = twoPlusWins(seasonData);
  const all = twoPlusWins(allTimeData);
  const rows = Object.keys(TEAM_MAP).map(code => {
    const mine = all.filter(r => r.member === code);
    return {
      member: code,
      season: season.filter(r => r.member === code).length,
      allTime: mine.length,
      best: mine.length ? Math.max(...mine.map(r => r.odds)) : null,
    };
  });
  const top = Math.max(0, ...rows.map(r => r.season));
  rows.forEach(r => { r.leader = top > 0 && r.season === top; });
  return rows.sort((a, b) => (b.season - a.season) || (b.allTime - a.allTime) || a.member.localeCompare(b.member));
}

function twoPlusClubSectionHtml(seasonData, allTimeData, cy) {
  const rows = twoPlusClubRows(seasonData, allTimeData);
  const tableHtml = sortableMiniTable('twoPlusClub', rows, [
    { key: 'member', label: 'Member', render: r => `<td>${r.leader ? '<span class="two-plus-crown" title="Season leader">👑</span> ' : ''}${escapeHtml(r.member)}</td>` },
    { key: 'season', label: escapeHtml(cy || 'This season'), numeric: true, render: r => `<td class="num">${r.season}</td>` },
    { key: 'allTime', label: 'All-time', numeric: true, render: r => `<td class="num">${r.allTime}</td>` },
    { key: 'best', label: 'Best odds', numeric: true, render: r => `<td class="num">${r.best ? `$${r.best.toFixed(2)}` : '–'}</td>` },
  ]);
  return `<div class="panel standings-panel two-plus-club">
    <h3>$2+ Club</h3>
    <p class="muted small">Winning picks at odds of $2.00 or more - each one is worth +3 Presidency points.</p>
    ${celebrationMirrorHtml(MIRROR.odds)}
    <div class="mini-table-wrap">${tableHtml}</div>
  </div>`;
}


// Two light touches on top of the phone-only CSS: icons on the bottom nav
// tabs, and tap-to-fold section headers. Desktop is unaffected (the fold
// header only becomes clickable/visible as such under the phone CSS, and
// folding is ignored on wider screens).
const TAB_ICONS = {
  dashboard: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 4v4h6V4z"/>',
  droppick: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  results: '<path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  pickassistant: '<path d="M12 3l2.5 5.5L20 9.5l-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-1z"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  records: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14L7 22l5-3 5 3-1.5-8"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
};
const TAB_SHORT = { dashboard: 'Home', droppick: 'Drop pick', results: 'Results', pickassistant: 'Assistant', stats: 'Stats', records: 'Records', search: 'Search' };
state.foldedPanels = state.foldedPanels || {};

function isPhoneWidth() { return window.matchMedia('(max-width: 640px)').matches; }

function applyPhoneLayout() {
  document.querySelectorAll('.tab').forEach(tab => {
    if (tab.dataset.iconised) return;
    const key = tab.dataset.page;
    if (!TAB_ICONS[key]) return;
    tab.dataset.iconised = '1';
    tab.dataset.fullLabel = tab.textContent.trim();
    tab.innerHTML = `<svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[key]}</svg><span class="tab-text">${isPhoneWidth() ? TAB_SHORT[key] : tab.dataset.fullLabel}</span>`;
  });
  // Only panels that open with their own heading get a fold header.
  document.querySelectorAll('#app .panel').forEach(panel => {
    const head = panel.firstElementChild;
    if (!head || !/^H[23]$/.test(head.tagName) || panel.dataset.foldReady) return;
    panel.dataset.foldReady = '1';
    const key = `${state.page}|${head.textContent.trim()}`;
    head.classList.add('fold-head');
    if (isPhoneWidth() && state.foldedPanels[key]) panel.classList.add('is-folded');
    head.addEventListener('click', () => {
      if (!isPhoneWidth()) return;
      panel.classList.toggle('is-folded');
      state.foldedPanels[key] = panel.classList.contains('is-folded');
    });
  });
}


// ==========================================================================
// Trends (v8.1, Nov 2026)
// A Stats sub-tab answering four member questions:
//   1. How is this season tracking against the last five?
//   2. Fewer winning MMs - but is the money better or worse?
//   3. Who is above or below their own history?
//   4. What if every pick had to be at least $X? (this season / last five)
// Every comparison is cut at the same number of completed rounds, and MMs
// are scored against the roster each team actually had that season
// (TEAM_ROSTERS_BY_SEASON, plus TEAM_MAP for the current season) - so only
// seasons with a known roster (2021/22 onwards) take part. Add each new
// season's roster to TEAM_ROSTERS_BY_SEASON at the AGM and it rolls in.
// Styled like the AGM report page on a light purple background; charts are
// plain SVG drawn to fit the screen (no chart library).
// ==========================================================================

const TRENDS_STAKE = 25;
const TRENDS_PRIOR_SEASONS = 5;
const TRENDS_FINE = 10; // minimum fine per loss, used for the "at least" extra fines figure
const TRENDS_MIN_ODDS_STEPS = Array.from({ length: 17 }, (_, i) => +(1.2 + i * 0.05).toFixed(2)); // $1.20 - $2.00
const TRENDS_PRESETS = [1.3, 1.4, 1.5, 1.6, 1.8, 2];
let trendsCache = null;

// A real, resulted pick (excludes blank pre-filled rows and Stand Downs).
function trendsIsPick(r) {
  return clean(r.name) !== '' && isRealPick(r) && (r.win || r.loss);
}

// Seasons that take part, oldest first: up to TRENDS_PRIOR_SEASONS completed
// seasons with a known roster, plus the current season (scored on TEAM_MAP).
function trendsRosters(data) {
  const cy = currentYear(data);
  const prior = Object.keys(TEAM_ROSTERS_BY_SEASON)
    .filter(s => seasonStart(s) < seasonStart(cy) && data.some(r => seasonEqual(r.year, s)))
    .sort((a, b) => seasonStart(a) - seasonStart(b))
    .slice(-TRENDS_PRIOR_SEASONS);
  const rosters = {};
  prior.forEach(s => { rosters[s] = TEAM_ROSTERS_BY_SEASON[s]; });
  rosters[cy] = TEAM_MAP_AS_ROSTER();
  return { current: cy, prior, rosters };
}

// Every team MM where all three legs are real, resulted picks.
function trendsTeamMMs(rows, roster) {
  return [...computeTeamMMForRoster(rows, roster).values()]
    .filter(e => e.memberRows.every(r => clean(r.name) !== '' && (r.win || r.loss)))
    .map(e => ({ date: e.date, team: e.team, legs: e.memberRows, won: e.successful }));
}

function trendsSeasonMetrics(rows, roster) {
  const picks = rows.filter(trendsIsPick);
  const wins = picks.filter(r => r.win).length;
  const priced = picks.filter(r => Number.isFinite(r.odds) && r.odds > 1);
  const mms = trendsTeamMMs(rows, roster);
  const winningMMs = mms.filter(m => m.won).length;
  const winnings = rows.reduce((s, r) => s + (r.mmReturn || 0), 0);
  return {
    picks: picks.length,
    winRate: picks.length ? wins / picks.length : null,
    mmsDropped: mms.length,
    winningMMs,
    winnings,
    avgOdds: priced.length ? priced.reduce((s, r) => s + r.odds, 0) / priced.length : null,
  };
}

// Panels 1 and 2: every season cut at the current season's completed round
// count, plus cumulative MM winnings by round for the line chart.
function trendsSeasonComparison(data, setup) {
  const seasons = [...setup.prior, setup.current];
  const roundN = roundDatesSorted(data.filter(r => seasonEqual(r.year, setup.current))).length;
  const bySeason = seasons.map(season => {
    const rows = data.filter(r => seasonEqual(r.year, season));
    const dates = roundDatesSorted(rows).slice(0, roundN);
    const keep = new Set(dates);
    const cut = rows.filter(r => keep.has(r.date));
    let run = 0;
    const cumulative = dates.map(d => (run += cut.filter(r => r.date === d).reduce((s, r) => s + (r.mmReturn || 0), 0)));
    return { season, rounds: dates.length, cumulative, ...trendsSeasonMetrics(cut, setup.rosters[season]) };
  });
  const current = bySeason[bySeason.length - 1];
  const prior = bySeason.slice(0, -1);
  const mean = vals => { const v = vals.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const priorWinnings = prior.reduce((s, x) => s + x.winnings, 0);
  const priorWinningMMs = prior.reduce((s, x) => s + x.winningMMs, 0);
  return {
    roundN, bySeason, current, prior,
    average: {
      winRate: mean(prior.map(s => s.winRate)),
      winningMMs: mean(prior.map(s => s.winningMMs)),
      winnings: mean(prior.map(s => s.winnings)),
      avgOdds: mean(prior.map(s => s.avgOdds)),
      perWinningMM: priorWinningMMs ? priorWinnings / priorWinningMMs : null,
    },
    avgCumulative: Array.from({ length: roundN }, (_, i) => mean(prior.map(s => s.cumulative[i]))),
  };
}

// Panel 3: this season's win rate vs each member's own career rate before
// this season, best to worst. `swing` is one standard deviation for that
// member's number of picks - the normal ups and downs from luck alone.
function trendsMemberForm(data, currentSeason) {
  return Object.keys(TEAM_MAP).map(m => {
    const mine = data.filter(r => r.member === m && trendsIsPick(r));
    const now = mine.filter(r => seasonEqual(r.year, currentSeason));
    const before = mine.filter(r => !seasonEqual(r.year, currentSeason));
    const rate = rs => rs.length ? rs.filter(r => r.win).length / rs.length : null;
    return { member: m, careerPicks: before.length, careerRate: rate(before), seasonPicks: now.length, seasonRate: rate(now) };
  })
    .filter(x => x.careerRate !== null && x.seasonRate !== null)
    .map(x => ({ ...x, change: x.seasonRate - x.careerRate, swing: Math.sqrt(x.careerRate * (1 - x.careerRate) / x.seasonPicks) }))
    .sort((a, b) => b.change - a.change);
}

// Win chance at a given price, two ways (the what-if shows the range between):
// - "smooth": logistic fit of win/loss on ln(odds) over priced picks up to $3
// - "record": the syndicate's actual record by 5c price band, made to fall
//   as odds rise (pool-adjacent-violators), so thin bands can't jump upward
function trendsFitWinCurve(priced) {
  const pts = priced.filter(r => r.odds <= 3);
  let a = 0, b = 0;
  for (let it = 0; it < 50; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    pts.forEach(r => {
      const x = Math.log(r.odds), p = 1 / (1 + Math.exp(-(a + b * x))), y = r.win ? 1 : 0, w = p * (1 - p);
      g0 += y - p; g1 += (y - p) * x; h00 += w; h01 += w * x; h11 += w * x * x;
    });
    const det = h00 * h11 - h01 * h01;
    if (!det) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return odds => 1 / (1 + Math.exp(-(a + b * Math.log(odds))));
}

function trendsRecordCurve(priced) {
  const band = o => Math.floor(o / 0.05 + 1e-9);
  const buckets = new Map();
  priced.forEach(r => {
    const k = band(r.odds);
    const e = buckets.get(k) || { lo: k, hi: k, n: 0, w: 0 };
    e.n++; if (r.win) e.w++;
    buckets.set(k, e);
  });
  const blocks = [...buckets.values()].sort((x, y) => x.lo - y.lo);
  for (let i = 0; i < blocks.length - 1;) {
    if (blocks[i].w / blocks[i].n < blocks[i + 1].w / blocks[i + 1].n) {
      const m = blocks[i + 1];
      blocks[i] = { lo: blocks[i].lo, hi: m.hi, n: blocks[i].n + m.n, w: blocks[i].w + m.w };
      blocks.splice(i + 1, 1);
      if (i > 0) i--;
    } else i++;
  }
  return odds => {
    const k = band(odds);
    const blk = blocks.find(x => k >= x.lo && k <= x.hi)
      || (k < blocks[0].lo ? blocks[0] : blocks[blocks.length - 1]);
    return blk.w / blk.n;
  };
}

// Replays every MM in `rows`: legs priced below minOdds become a leg at
// minOdds with win chance winAt(minOdds); other legs keep their real result.
function trendsReplay(mms, minOdds, winAt) {
  const q = winAt(minOdds);
  let baseline = 0, modelled = 0, modelWins = 0, legsChanged = 0, legsTotal = 0, extraLosses = 0;
  mms.forEach(mm => {
    let price = TRENDS_STAKE, newPrice = TRENDS_STAKE, pWin = 1;
    mm.legs.forEach(l => {
      legsTotal++;
      price *= l.odds;
      if (l.odds < minOdds) {
        legsChanged++;
        newPrice *= minOdds;
        pWin *= q;
        extraLosses += (1 - q) - (l.loss ? 1 : 0);
      } else {
        newPrice *= l.odds;
        if (!l.win) pWin = 0;
      }
    });
    if (mm.won) baseline += price;
    modelled += newPrice * pWin;
    modelWins += pWin;
  });
  return { baseline, modelled, modelWins, legsChanged, legsTotal, extraLosses };
}

// Panel 4: both scopes, every step on the slider, worked out once.
// Estimates are scaled by recorded / calculated payouts for that scope, so
// they line up with the real MM Returns in the Sheet (boosts, odd stakes).
function trendsWhatIf(data, setup) {
  const inScope = seasons => data.filter(r => seasons.some(s => seasonEqual(r.year, s)));
  const allSeasons = [...setup.prior, setup.current];
  const priced = inScope(allSeasons).filter(r => trendsIsPick(r) && Number.isFinite(r.odds) && r.odds > 1);
  const smooth = trendsFitWinCurve(priced);
  const record = trendsRecordCurve(priced);
  const scope = (seasons, label) => {
    const rows = inScope(seasons);
    const mms = seasons.flatMap(s => trendsTeamMMs(rows.filter(r => seasonEqual(r.year, s)), setup.rosters[s]))
      .filter(mm => mm.legs.every(l => Number.isFinite(l.odds) && l.odds > 1));
    const recorded = rows.reduce((s, r) => s + (r.mmReturn || 0), 0);
    const steps = TRENDS_MIN_ODDS_STEPS.map(m => {
      const s = trendsReplay(mms, m, smooth), r = trendsReplay(mms, m, record);
      const k = s.baseline ? recorded / s.baseline : 1;
      return {
        m,
        pctChanged: s.legsTotal ? s.legsChanged / s.legsTotal : 0,
        winsLo: Math.min(s.modelWins, r.modelWins), winsHi: Math.max(s.modelWins, r.modelWins),
        lo: Math.min(s.modelled, r.modelled) * k, hi: Math.max(s.modelled, r.modelled) * k,
        finesLo: Math.max(0, Math.min(s.extraLosses, r.extraLosses)) * TRENDS_FINE,
        finesHi: Math.max(0, Math.max(s.extraLosses, r.extraLosses)) * TRENDS_FINE,
      };
    });
    return { label, mmCount: mms.length, actual: recorded, actualWins: mms.filter(m => m.won).length, steps };
  };
  const first = setup.prior[0], last = setup.prior[setup.prior.length - 1];
  return {
    cur: scope([setup.current], `${setup.current} so far`),
    five: setup.prior.length ? scope(setup.prior, first === last ? first : `${first} to ${last}`) : null,
    pricedCount: priced.length,
  };
}

function trendsData(data) {
  const key = `${data.length}|${data.reduce((s, r) => s + (r.win ? 1 : 0) + (r.loss ? 2 : 0) + (r.mmReturn || 0), 0)}`;
  if (trendsCache && trendsCache.key === key) return trendsCache;
  const setup = trendsRosters(data);
  trendsCache = {
    key, setup,
    comparison: trendsSeasonComparison(data, setup),
    form: trendsMemberForm(data, setup.current),
    whatIf: trendsWhatIf(data, setup),
  };
  if (!state.trends) state.trends = { scope: 'cur', minOdds: 1.5 };
  return trendsCache;
}

// ---------- rendering ----------
// Styled like the AGM report page (Poppins headings, deep panels, gold
// accents, "From the sheet" tags, auto-written findings) on a light purple
// background. Charts are plain SVG drawn at the panel's real width, and
// redrawn when the screen size changes - no chart library needed.

const trendsMoney = v => `${v < 0 ? '-' : ''}$${Math.round(Math.abs(v)).toLocaleString('en-NZ')}`;
const trendsPct = v => `${(v * 100).toFixed(1)}%`;
const TR = { gold: '#ffc20e', bar: '#a993f0', muted: '#e3dafb', grid: 'rgba(255,255,255,0.22)', good: '#8ef0b3', bad: '#ffb0a8', panel: '#2a1b5e' };

function trendsNiceMax(v) {
  if (!(v > 0)) return 1;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

// Longest run of 2+ completed rounds where the season's MM winnings didn't move.
function trendsFlatSpot(cumulative) {
  let best = null, start = null;
  for (let i = 1; i <= cumulative.length; i++) {
    const flat = i < cumulative.length && cumulative[i] === cumulative[i - 1];
    if (flat && start === null) start = i;
    if (!flat && start !== null) {
      const len = i - start;
      if (len >= 2 && (!best || len > best.len)) best = { from: start, to: i - 1, len };
      start = null;
    }
  }
  return best; // indexes into cumulative (round = index + 1)
}

function trendsFindings(t) {
  const c = t.comparison, cur = c.current, avg = c.average, k = c.prior.length;
  const seasons = k === 1 ? 'last season' : `the last ${k} seasons`;
  const wrDiff = cur.winRate - avg.winRate;
  const winCmp = Math.abs(wrDiff) <= 0.01 ? 'as often as' : wrDiff > 0 ? 'more often than' : 'less often than';
  const moneyDiff = cur.winnings - avg.winnings;
  const level = Math.abs(moneyDiff) <= Math.max(25, avg.winnings * 0.05);
  let pace = `We're winning picks ${winCmp} ${seasons}, and MM winnings are ${level ? 'level with the average' : `${trendsMoney(Math.abs(moneyDiff))} ${moneyDiff < 0 ? 'behind' : 'ahead of'} the average`} at this point.`;
  const flat = trendsFlatSpot(cur.cumulative);
  if (flat && moneyDiff < 0 && !level) pace += ` ${flat.len} rounds without a payout (rounds ${flat.from + 1}–${flat.to + 1}) opened the gap.`;

  const perMM = cur.winningMMs ? cur.winnings / cur.winningMMs : null;
  const mmDiff = cur.winningMMs - avg.winningMMs;
  const mmPart = Math.abs(mmDiff) < 2 ? `${cur.winningMMs} winning MMs is on par` : `${cur.winningMMs} winning MMs is ${mmDiff > 0 ? 'above' : 'below'} the ${avg.winningMMs.toFixed(1)} average`;
  let size = '';
  if (Number.isFinite(perMM) && Number.isFinite(avg.perWinningMM)) {
    const ratio = perMM / avg.perWinningMM;
    const shorter = cur.avgOdds < avg.avgOdds - 0.02, longer = cur.avgOdds > avg.avgOdds + 0.02;
    if (ratio < 0.9) size = `Smaller ones. ${mmPart}, but each is paying ${trendsMoney(perMM)} against ${trendsMoney(avg.perWinningMM)}${shorter ? ', because picks are at shorter odds' : ''}.`;
    else if (ratio > 1.1) size = `Bigger ones. ${mmPart}, and each is paying ${trendsMoney(perMM)} against ${trendsMoney(avg.perWinningMM)}${longer ? ', because picks are at longer odds' : ''}.`;
    else size = `About the same size. ${mmPart}, and each is paying ${trendsMoney(perMM)} against ${trendsMoney(avg.perWinningMM)}.`;
  }

  const above = t.form.filter(x => x.change > x.swing).map(x => x.member);
  const below = t.form.filter(x => x.change < -x.swing).map(x => x.member);
  const list = a => a.length === 1 ? a[0] : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
  let form = 'Everyone is within normal week-to-week luck of their career rate.';
  if (above.length || below.length) {
    form = [above.length ? `Above the band: ${list(above)}.` : '', below.length ? `Below it: ${list(below)}.` : '', 'Everyone else is within normal luck.'].filter(Boolean).join(' ');
  }
  return { pace, size, form };
}

function trendsStat(label, value, note, cls = '') {
  return `<div class="tr-stat"><div class="k">${label}</div><div class="v">${value}</div><div class="c ${cls}">${note}</div></div>`;
}

function trendsCmp(cur, avg, fmt, sameWithin, worseWhenDown = true) {
  if (!Number.isFinite(cur) || !Number.isFinite(avg)) return { note: '-', cls: '' };
  if (Math.abs(cur - avg) <= sameWithin) return { note: `${fmt(avg)} average · on par`, cls: '' };
  const down = cur < avg;
  return { note: `${down ? '▼' : '▲'} ${fmt(avg)} average`, cls: down === worseWhenDown ? 'tr-down' : 'tr-up' };
}

function trendsPage(data) {
  const t = trendsData(data);
  const c = t.comparison, cur = c.current, avg = c.average, n = c.roundN;
  if (!n || !c.prior.length) {
    return `<div class="tr-page"><section class="tr-sec"><h2>Trends</h2><p class="tr-note">Trends appear once the season has at least one completed round.</p></section></div>`;
  }
  const k = c.prior.length;
  const lastK = k === 1 ? 'last season' : `last ${k} seasons`;
  const f = trendsFindings(t);
  const wr = trendsCmp(cur.winRate, avg.winRate, trendsPct, 0.01);
  const mm = trendsCmp(cur.winningMMs, avg.winningMMs, v => v.toFixed(1), 1);
  const money = trendsCmp(cur.winnings, avg.winnings, trendsMoney, Math.max(25, avg.winnings * 0.05));
  const oddsC = trendsCmp(cur.avgOdds, avg.avgOdds, v => `$${v.toFixed(2)}`, 0.02);
  const ws = state.trends;
  setTimeout(() => trendsMount(t), 0);

  return `<div class="tr-page"><div class="tr-report">
<section class="tr-sec tr-cover">
  <div class="tr-eyebrow">${escapeHtml(t.setup.current)} · As at round ${n}</div>
  <h2>Trends</h2>
  <div class="tr-sub">How this season compares with the ${lastK}, at the same point</div>
  <div class="tr-cover-stats">
    <div><b>${trendsMoney(cur.winnings)}</b><small>MM winnings</small></div>
    <div><b>${trendsPct(cur.winRate)}</b><small>picks won</small></div>
    <div><b>${cur.winningMMs}</b><small>winning MMs</small></div>
  </div>
</section>

<section class="tr-sec">
  <div class="tr-head"><div class="tr-eyebrow">Same point · ${lastK}</div><h2>This season vs the ${lastK}</h2></div>
  <span class="tr-src">From the sheet</span>
  <div class="tr-stats">
    ${trendsStat('Pick win rate', trendsPct(cur.winRate), wr.note, wr.cls)}
    ${trendsStat('Winning MMs', cur.winningMMs, mm.note, mm.cls)}
    ${trendsStat('MM winnings', trendsMoney(cur.winnings), money.note, money.cls)}
    ${trendsStat('Average pick odds', Number.isFinite(cur.avgOdds) ? `$${cur.avgOdds.toFixed(2)}` : '-', oddsC.note, oddsC.cls)}
  </div>
  <div class="tr-writing"><span class="tr-tag">Auto-written</span><p>${f.pace}</p></div>
  <div class="tr-chart" id="trChartPace"></div>
  <p class="tr-note">MM winnings by round. Gold: ${escapeHtml(t.setup.current)} · dashed: ${k}-season average.</p>
</section>

<section class="tr-sec">
  <div class="tr-head"><div class="tr-eyebrow">After ${n} rounds each season</div><h2>Fewer MMs, or smaller ones?</h2></div>
  <span class="tr-src">From the sheet</span>
  ${f.size ? `<div class="tr-writing"><span class="tr-tag">Auto-written</span><p>${f.size}</p></div>` : ''}
  <div class="tr-chart" id="trChartSeasons"></div>
  <p class="tr-note">Bars: winning MMs · figure above each bar: payout per winning MM.</p>
</section>

<section class="tr-sec">
  <div class="tr-head"><div class="tr-eyebrow">This season vs career</div><h2>Who's above or below their history</h2></div>
  <span class="tr-src">From the sheet</span>
  <div class="tr-writing"><span class="tr-tag">Auto-written</span><p>${f.form}</p></div>
  <div class="tr-chart" id="trChartForm"></div>
  <p class="tr-note">This season's win rate minus each member's career rate before this season. The shaded band is the normal swing for each member's number of picks - anything inside it could just be luck.</p>
</section>

<section class="tr-sec" id="trendsWhatIf">
  <div class="tr-head"><div class="tr-eyebrow">What if · estimate</div><h2>Every pick at least…</h2></div>
  <span class="tr-src tr-src-est">Estimate</span>
  <div class="tr-btns" id="trendsScope">
    <button data-scope="cur" class="${ws.scope === 'cur' ? 'on' : ''}">This season</button>
    ${t.whatIf.five ? `<button data-scope="five" class="${ws.scope === 'five' ? 'on' : ''}">Last ${k} season${k === 1 ? '' : 's'}</button>` : ''}
  </div>
  <div class="tr-btns" id="trendsPresets">
    ${TRENDS_PRESETS.map(p => `<button data-odds="${p}">$${p.toFixed(2)}</button>`).join('')}
  </div>
  <div class="tr-min">Minimum price <b id="trendsMinOddsOut"></b></div>
  <input type="range" class="tr-range" id="trendsMinOdds" min="${TRENDS_MIN_ODDS_STEPS[0]}" max="${TRENDS_MIN_ODDS_STEPS[TRENDS_MIN_ODDS_STEPS.length - 1]}" step="0.05" value="${ws.minOdds}" aria-label="Minimum odds">
  <div class="tr-stats">
    <div class="tr-stat"><div class="k">Estimated MM winnings</div><div class="v tr-v-sm" id="twMoney"></div><div class="c" id="twMoneyDelta"></div></div>
    <div class="tr-stat"><div class="k">Winning MMs</div><div class="v tr-v-sm" id="twWins"></div><div class="c" id="twWinsAct"></div></div>
    <div class="tr-stat"><div class="k">Picks that change</div><div class="v tr-v-sm" id="twPct"></div><div class="c">priced below the minimum</div></div>
    <div class="tr-stat"><div class="k">Extra fines, at least</div><div class="v tr-v-sm" id="twFines"></div><div class="c">from extra losses</div></div>
  </div>
  <div class="tr-chart" id="trChartWhatIf"></div>
  <p class="tr-note" id="trendsWhatIfFoot"></p>
  <details class="tr-how">
    <summary>How is this worked out?</summary>
    <p>An MM only pays if all three legs win. Legs already at or above the minimum keep their real price and result. Each leg below it is swapped for a leg at the minimum price, with a chance of winning taken from the syndicate's own picks at that price since ${escapeHtml(c.bySeason[0].season)}. Each MM's estimate is its payout × its chance of winning - so higher odds lift payouts, but also add crashes.</p>
    <p>Example: legs of $1.25, $1.80 and $1.60 all won and paid $90. With a $1.50 minimum the payout becomes $108, but if $1.50 picks win 62% of the time, the estimate is $108 × 0.62 = $67.</p>
    <p>The range comes from two ways of reading that chance of winning: the syndicate's actual record at each price, and a smoothed curve across all ${t.whatIf.pricedCount.toLocaleString('en-NZ')} priced picks. Where few picks were made at a price, the two disagree, so the range widens. Extra fines assume $10 a loss - escalating fines would make it more. It can't know what members would really have picked instead.</p>
  </details>
</section>
</div></div>`;
}

// ---- SVG charts (drawn at the container's real width) ----

function trendsSvg(w, h, inner, label) {
  return `<svg class="tr-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeHtml(label)}">${inner}</svg>`;
}
const trTxt = (x, y, s, o = {}) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size || 11}" fill="${o.fill || TR.muted}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}>${escapeHtml(s)}</text>`;
const trPath = pts => 'M' + pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L');

function trendsChartPace(t, w) {
  const c = t.comparison, cur = c.current.cumulative, avg = c.avgCumulative, n = c.roundN;
  const h = w < 500 ? 170 : 220, l = 46, r = 8, top = 10, b = 20;
  const max = trendsNiceMax(Math.max(...cur, ...avg.filter(Number.isFinite), 1));
  const y = v => top + (h - top - b) * (1 - v / max);
  const x = i => n === 1 ? (l + w - r) / 2 : l + (w - l - r) * i / (n - 1);
  let s = '';
  [0, max / 2, max].forEach(v => { s += `<line x1="${l}" x2="${w - r}" y1="${y(v)}" y2="${y(v)}" stroke="${TR.grid}"/>` + trTxt(l - 5, y(v) + 3, trendsMoney(v), { anchor: 'end', size: 10 }); });
  const flat = trendsFlatSpot(cur);
  if (flat) s += `<rect x="${x(flat.from - 1)}" y="${top}" width="${x(flat.to) - x(flat.from - 1)}" height="${h - top - b}" fill="rgba(255,176,168,0.14)"/>`;
  s += `<path d="${trPath(avg.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${TR.muted}" stroke-width="1.5" stroke-dasharray="4 3"/>`;
  s += `<path d="${trPath(cur.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${TR.gold}" stroke-width="3" stroke-linejoin="round"/>`;
  const last = n - 1, gap = y(cur[last]) > y(avg[last]);
  s += `<circle cx="${x(last)}" cy="${y(cur[last])}" r="4" fill="${TR.gold}"/>`;
  s += trTxt(x(last) - 6, y(cur[last]) + (gap ? 15 : -7), trendsMoney(cur[last]), { anchor: 'end', fill: TR.gold, weight: 600 });
  if (Number.isFinite(avg[last])) s += trTxt(x(last) - 6, y(avg[last]) + (gap ? -7 : 15), trendsMoney(avg[last]), { anchor: 'end' });
  const every = Math.max(1, Math.ceil(n / (w < 500 ? 5 : 10)));
  for (let i = 0; i < n; i += every) s += trTxt(x(i), h - 5, `R${i + 1}`, { anchor: 'middle', size: 10 });
  return trendsSvg(w, h, s, 'MM winnings by round, this season vs the average');
}

function trendsChartSeasons(t, w) {
  const seasons = t.comparison.bySeason, n = seasons.length, h = w < 500 ? 190 : 220;
  const maxMM = Math.max(...seasons.map(s => s.winningMMs), 1);
  const bw = Math.min(70, (w - 20) / n * 0.62), gap = (w - n * bw) / (n + 1);
  let s = '';
  seasons.forEach((ss, i) => {
    const x = gap + i * (bw + gap), bh = (h - 64) * ss.winningMMs / maxMM, isCur = i === n - 1;
    const per = ss.winningMMs ? ss.winnings / ss.winningMMs : 0;
    s += `<rect x="${x}" y="${h - 20 - bh}" width="${bw}" height="${bh}" rx="3" fill="${isCur ? TR.gold : TR.bar}"/>`;
    s += trTxt(x + bw / 2, h - 20 - bh - 18, trendsMoney(per), { anchor: 'middle', size: 12, weight: 600, fill: isCur ? TR.gold : '#fff' });
    s += trTxt(x + bw / 2, h - 20 - bh - 5, String(ss.winningMMs), { anchor: 'middle', size: 10 });
    s += trTxt(x + bw / 2, h - 5, w < 500 ? ss.season.slice(2) : ss.season, { anchor: 'middle', size: 10 });
  });
  return trendsSvg(w, h, s, 'Winning MMs and payout per winning MM by season');
}

function trendsChartForm(t, w) {
  const f = t.form, n = f.length;
  if (!n) return '';
  const h = w < 500 ? 210 : 240, l = 36, r = 12, top = 16, b = 20;
  const vals = f.flatMap(m => [m.change, m.swing, -m.swing]).map(v => v * 100);
  const lo = Math.floor(Math.min(...vals, 0) / 5) * 5 - 5, hi = Math.ceil(Math.max(...vals, 0) / 5) * 5 + 5;
  const y = v => top + (h - top - b) * (1 - (v - lo) / (hi - lo));
  const x = i => n === 1 ? (l + w - r) / 2 : l + (w - l - r) * i / (n - 1);
  let s = '';
  const band = f.map((m, i) => [x(i), y(m.swing * 100)]).concat(f.map((m, i) => [x(i), y(-m.swing * 100)]).reverse());
  s += `<path d="${trPath(band)}Z" fill="rgba(255,255,255,0.09)"/>`;
  const step = (hi - lo) > 40 ? 10 : 5;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) if (v % (step * 2) === 0 || v === 0) s += trTxt(l - 5, y(v) + 3, `${v > 0 ? '+' : ''}${v}`, { anchor: 'end', size: 10 });
  s += `<line x1="${l}" x2="${w - r}" y1="${y(0)}" y2="${y(0)}" stroke="${TR.muted}"/>`;
  s += `<path d="${trPath(f.map((m, i) => [x(i), y(m.change * 100)]))}" fill="none" stroke="${TR.gold}" stroke-width="2.5" stroke-linejoin="round"/>`;
  f.forEach((m, i) => {
    const v = m.change * 100, col = v >= 0 ? TR.good : TR.bad;
    s += `<circle cx="${x(i)}" cy="${y(v)}" r="5" fill="${col}" stroke="${TR.panel}" stroke-width="1.5"><title>${escapeHtml(m.member)}: ${trendsPct(m.seasonRate)} this season (${m.seasonPicks} picks) vs ${trendsPct(m.careerRate)} career</title></circle>`;
    if (w >= 500 || i === 0 || i === n - 1) s += trTxt(x(i) + (i === n - 1 && w < 500 ? -9 : 0), y(v) + (v >= 0 ? -9 : 17), `${v > 0 ? '+' : '−'}${Math.abs(Math.round(v))}`, { anchor: i === n - 1 && w < 500 ? 'end' : 'middle', size: 11, weight: 600, fill: col });
    s += trTxt(x(i), h - 5, m.member, { anchor: 'middle', size: 10.5, fill: '#fff' });
  });
  return trendsSvg(w, h, s, "Each member's change in win rate vs their career");
}

function trendsChartWhatIf(view, idx, w) {
  const steps = view.steps, n = steps.length, h = w < 500 ? 150 : 190, l = 52, r = 8, top = 8, b = 20;
  const all = steps.flatMap(s => [s.lo, s.hi]).concat(view.actual);
  const mx = Math.max(...all) * 1.05, mn = Math.min(...all) * 0.9;
  const y = v => top + (h - top - b) * (1 - (v - mn) / (mx - mn || 1));
  const x = i => l + (w - l - r) * i / (n - 1);
  let s = '';
  [mn, (mn + mx) / 2, mx].forEach(v => { s += `<line x1="${l}" x2="${w - r}" y1="${y(v)}" y2="${y(v)}" stroke="${TR.grid}"/>` + trTxt(l - 5, y(v) + 3, trendsMoney(v), { anchor: 'end', size: 10 }); });
  const area = steps.map((st, i) => [x(i), y(st.hi)]).concat(steps.map((st, i) => [x(i), y(st.lo)]).reverse());
  s += `<path d="${trPath(area)}Z" fill="rgba(169,147,240,0.45)"/>`;
  s += `<line x1="${l}" x2="${w - r}" y1="${y(view.actual)}" y2="${y(view.actual)}" stroke="${TR.muted}" stroke-dasharray="4 3"/>`;
  s += `<line x1="${x(idx)}" x2="${x(idx)}" y1="${y(steps[idx].hi)}" y2="${y(steps[idx].lo)}" stroke="${TR.gold}" stroke-width="5" stroke-linecap="round"/>`;
  const every = w < 500 ? 8 : 4;
  for (let i = 0; i < n; i += every) s += trTxt(x(i), h - 5, `$${steps[i].m.toFixed(2)}`, { anchor: i === n - 1 ? 'end' : 'middle', size: 10 });
  return trendsSvg(w, h, s, 'Estimated MM winnings by minimum odds');
}

function trendsChartWidth(id) {
  const el = $(id);
  return el ? Math.max(260, Math.floor(el.clientWidth)) : 320;
}

function trendsUpdateWhatIf(t) {
  const ws = state.trends;
  const view = (ws.scope === 'five' && t.whatIf.five) ? t.whatIf.five : t.whatIf.cur;
  const i = Math.max(0, TRENDS_MIN_ODDS_STEPS.findIndex(m => Math.abs(m - ws.minOdds) < 1e-6));
  const s = view.steps[i];
  const set = (id, text, cls) => { const el = $(id); if (!el) return; el.textContent = text; if (cls !== undefined) el.className = cls; };
  const range = (lo, hi, fmt) => Math.round(lo) === Math.round(hi) ? fmt(lo) : `${fmt(lo)}–${fmt(hi).replace('$', '')}`;
  set('trendsMinOddsOut', `$${ws.minOdds.toFixed(2)}`);
  set('twPct', `${Math.round(s.pctChanged * 100)}%`);
  set('twWins', range(s.winsLo, s.winsHi, v => String(Math.round(v))));
  set('twWinsAct', `actual ${view.actualWins}`);
  set('twMoney', range(s.lo, s.hi, trendsMoney));
  const dl = view.actual ? Math.round((s.lo - view.actual) / view.actual * 100) : 0;
  const dh = view.actual ? Math.round((s.hi - view.actual) / view.actual * 100) : 0;
  const sign = v => `${v > 0 ? '+' : ''}${v}%`;
  set('twMoneyDelta', dl === dh ? `${sign(dl)} vs actual` : `${sign(dl)} to ${sign(dh)} vs actual`, `c${dh < 0 ? ' tr-down' : dl > 0 ? ' tr-up' : ''}`);
  set('twFines', range(s.finesLo, s.finesHi, trendsMoney));
  set('trendsWhatIfFoot', `Estimate only, at a $${ws.minOdds.toFixed(2)} minimum. Shaded = range of estimates · dashed = actual (${view.label}, ${view.mmCount} MMs, ${view.actualWins} winning, ${trendsMoney(view.actual)}).`);
  document.querySelectorAll('#trendsPresets button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.odds - ws.minOdds) < 1e-6));
  document.querySelectorAll('#trendsScope button').forEach(b => b.classList.toggle('on', b.dataset.scope === ws.scope));
  const slider = $('trendsMinOdds'); if (slider) slider.value = ws.minOdds;
  const box = $('trChartWhatIf'); if (box) box.innerHTML = trendsChartWhatIf(view, i, trendsChartWidth('trChartWhatIf'));
}

let trendsResizeTimer = null;
let trendsLastWidth = 0;
let trendsResizeBound = false;
function trendsDrawCharts(t) {
  const put = (id, fn) => { const el = $(id); if (el) el.innerHTML = fn(t, trendsChartWidth(id)); };
  put('trChartPace', trendsChartPace);
  put('trChartSeasons', trendsChartSeasons);
  put('trChartForm', trendsChartForm);
  trendsUpdateWhatIf(t);
  trendsLastWidth = window.innerWidth;
}

function trendsMount(t) {
  if (!$('trendsWhatIf')) return; // navigated away before mounting
  const setOdds = v => { state.trends.minOdds = +(+v).toFixed(2); trendsUpdateWhatIf(t); };
  const slider = $('trendsMinOdds');
  if (slider) slider.oninput = () => setOdds(slider.value);
  document.querySelectorAll('#trendsPresets button').forEach(b => { b.onclick = () => setOdds(b.dataset.odds); });
  document.querySelectorAll('#trendsScope button').forEach(b => { b.onclick = () => { state.trends.scope = b.dataset.scope; trendsUpdateWhatIf(t); }; });
  trendsDrawCharts(t);
  if (!trendsResizeBound) {
    trendsResizeBound = true;
    window.addEventListener('resize', () => {
      clearTimeout(trendsResizeTimer);
      trendsResizeTimer = setTimeout(() => {
        if (!$('trendsWhatIf') || !trendsCache || window.innerWidth === trendsLastWidth) return;
        trendsDrawCharts(trendsCache);
      }, 150);
    });
  }
}

// ==========================================================================
// AGM Report (v7.5, Oct 2026)
// A temporary report page for AGM week. Every figure is calculated live
// from the Sheet with the Hub's own functions (Presidential race, teams,
// records, fines), so it always matches the rest of the Hub. Everything
// written - narratives, nicknames, highlights, the AGM date - comes from the
// "AGM Report" tab via the Drop a Pick Web App (AgmReport.gs); Code.gs is
// untouched.
//
// Members only see it during AGM week: from the "agm_start" date in the tab
// for "agm_days" days (default 7), via a gold banner on the Dashboard.
// Any time before that, the Hub address + #agm-preview opens a preview,
// where anything not yet written shows in red.
// ==========================================================================

state.agm = { loaded: false, loading: false, rows: [], error: null, preview: location.hash === '#agm-preview', presentIndex: 0 };

async function loadAgmReport() {
  if (state.agm.loading) return;
  state.agm.loading = true;
  try {
    const res = await fetch(`${PICK_ENTRY_API_URL}?action=agmReport&v=${Date.now()}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    state.agm.rows = Array.isArray(json.rows) ? json.rows : [];
    state.agm.error = null;
  } catch (error) {
    state.agm.error = error.message || String(error);
    console.warn('AGM report text could not be loaded:', error);
  }
  state.agm.loaded = true;
  state.agm.loading = false;
  if (state.page === 'dashboard' || state.page === 'agmreport') render();
}

// Tab rows: Type | Key | Title | Text | Who | Status
function agmContent() {
  const c = { settings: {}, sections: {}, highlights: [], moments: [], members: {}, actions: [], prizes: [] };
  state.agm.rows.forEach(row => {
    const type = clean(row.type).toLowerCase();
    const key = clean(row.key);
    const item = { key, title: clean(row.title), text: clean(row.text), who: clean(row.who), status: clean(row.status) };
    if (type === 'setting') c.settings[key.toLowerCase()] = item.text;
    else if (type === 'section') c.sections[key.toLowerCase()] = item;
    else if (type === 'highlight' && (item.title || item.text)) c.highlights.push(item);
    else if (type === 'moment' && (item.title || item.text)) c.moments.push(item);
    else if (type === 'member') c.members[key.toUpperCase()] = item;
    else if (type === 'action' && item.title) c.actions.push(item);
    else if (type === 'prize' && item.title) c.prizes.push(item);
  });
  return c;
}

function agmWindow(settings) {
  const start = parseDMY(settings.agm_start || '');
  if (!start) return null;
  const days = Number(settings.agm_days) || 7;
  const end = new Date(start.getTime() + days * 86400000);
  return { start, end, open: Date.now() >= start.getTime() && Date.now() < end.getTime() };
}

function agmVisible() {
  if (state.agm.preview) return true;
  const w = agmWindow(agmContent().settings);
  return Boolean(w && w.open);
}

function agmBannerHtml() {
  if (!state.agm.loaded || !agmVisible()) return '';
  const s = agmContent().settings;
  const label = state.agm.preview && !(agmWindow(s) || {}).open ? 'Preview: AGM report' : `AGM ${agmYear(s)} report is here`;
  const sub = [s.venue, state.agm.preview ? 'only you can see this preview' : 'available this week only'].filter(Boolean).join(' · ');
  return `<button type="button" class="agm-banner" id="agmBanner"><span><b>${escapeHtml(label)}</b><small>${escapeHtml(sub)}</small></span><span class="agm-banner-go">Open</span></button>`;
}

// AGM year: from the AGM date if set, otherwise the end year of the season
// being reported on (2026/27 -> 2027).
function agmYear(settings) {
  const w = agmWindow(settings);
  if (w) return w.start.getFullYear();
  const m = String(settings.season || currentYear(state.raw) || '').match(/^(\d{4})\/(\d{2})$/);
  return m ? Number(m[1]) + 1 : '';
}
function agmDate(dmy) {
  const d = parseDMY(dmy);
  return d ? d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' }) : dmy;
}

function openAgmReport() {
  state.page = 'agmreport';
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.page === 'dashboard'));
  history.pushState({ page: 'agmreport' }, '');
  render();
  window.scrollTo(0, 0);
}

// ---------- writing helpers ----------
// Text from the tab is plain text; blank lines start a new paragraph.
function agmParagraphs(text) {
  return String(text).split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}
function agmMissing(what) {
  return state.agm.preview ? `<p class="agm-stale">Not written yet: ${escapeHtml(what)} (AGM Report tab)</p>` : '';
}
function agmWriting(item, what, auto) {
  if (item && item.text) return agmParagraphs(item.text);
  if (auto) return agmAutoTag() + agmParagraphs(auto);
  return agmMissing(what);
}

// ---------- calculations ----------
const agmMoney = n => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const agmOdds = n => `$${Number(n).toFixed(2)}`;
function agmArrow(cur, prev, higherIsBetter = true) {
  if (prev == null || !Number.isFinite(prev) || cur === prev) return '';
  const up = cur > prev;
  return `<span class="${up === higherIsBetter ? 'agm-up' : 'agm-down'}">${up ? '▲' : '▼'}</span> `;
}
function agmMode(values) {
  const counts = {};
  values.forEach(v => { if (v) counts[v] = (counts[v] || 0) + 1; });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return top ? { value: top[0], count: top[1] } : null;
}
function agmDisplayName(code, presidentCode) {
  const nick = MEMBER_NICKNAMES[code];
  const base = nick ? `${code} ${nick === 'Te Pioneer' ? 'Te Pioneer' : 'the ' + nick}` : code;
  return code === presidentCode ? `President ${base}` : base;
}
function agmBlock(rows) {
  const resulted = rows.filter(r => r.win || r.loss);
  const wins = resulted.filter(r => r.win);
  const odds = resulted.filter(r => Number.isFinite(r.odds));
  const winOdds = wins.filter(r => Number.isFinite(r.odds));
  const mm = computeTeamMM(resulted);
  return {
    resulted, wins: wins.length, picks: resulted.length,
    sr: resulted.length ? wins.length / resulted.length : 0,
    revenue: resulted.reduce((s, r) => s + (r.mmReturn || 0), 0),
    mmDropped: mm.size, mmWon: [...mm.values()].filter(e => e.successful).length,
    avgOdds: odds.length ? odds.reduce((s, r) => s + r.odds, 0) / odds.length : 0,
    avgWinOdds: winOdds.length ? winOdds.reduce((s, r) => s + r.odds, 0) / winOdds.length : 0,
    rounds: roundDatesSorted(resulted),
  };
}

function agmData() {
  const content = agmContent();
  const s = content.settings;
  const season = s.season || currentYear(state.raw);
  const { current, previous } = seasonToDateComparison(season);
  const cur = agmBlock(current);
  const prev = previous ? agmBlock(previous) : null;
  const real = current.filter(isRealPick);
  const presidentCode = clean(s.president).toUpperCase();
  const race = presidentialRace(current);
  const teams = teamStats(current);
  const teamPickSuccess = name => {
    const rows = cur.resulted.filter(r => TEAM_MAP[r.member] === name);
    return rows.length ? rows.filter(r => r.win).length / rows.length : 0;
  };

  // Strike rate by syndicate year, every season in the data.
  const bySeason = {};
  state.raw.forEach(r => {
    if (!(r.win || r.loss)) return;
    const key = normalisedSeason(r.year);
    if (!bySeason[key]) bySeason[key] = { season: key, wins: 0, picks: 0 };
    bySeason[key].picks += 1;
    if (r.win) bySeason[key].wins += 1;
  });
  const history = Object.values(bySeason).filter(x => x.picks >= 20)
    .sort((a, b) => seasonStart(a.season) - seasonStart(b.season)).slice(-15)
    .map(x => ({ ...x, sr: x.wins / x.picks, current: seasonEqual(x.season, season) }));

  // Members, in ladder order.
  const members = race.map((row, i, arr) => {
    const picks = cur.resulted.filter(r => r.member === row.name).sort(comparePickOrder);
    const wins = picks.filter(r => r.win);
    let run = 0, best = 0;
    picks.forEach(r => { if (r.win) { run += 1; best = Math.max(best, run); } else run = 0; });
    const big = picks.filter(r => Number.isFinite(r.odds) && r.odds >= 2);
    const team = teams.find(t => t.name === TEAM_MAP[row.name]);
    const favPick = agmMode(picks.map(r => r.name));
    const tied = arr.filter(x => x.points === row.points).length > 1;
    const pos = arr.findIndex(x => x.points === row.points) + 1;
    return {
      code: row.name, name: agmDisplayName(row.name, presidentCode),
      pos: `${tied ? '=' : ''}${pos}${['th', 'st', 'nd', 'rd'][(pos % 100 > 10 && pos % 100 < 14) ? 0 : Math.min(pos % 10, 4) % 4] || 'th'}`,
      points: row.points, wins: wins.length, picks: picks.length,
      sr: picks.length ? wins.length / picks.length : 0,
      mmWon: team ? team.mmWon : 0, best,
      big: `${big.filter(r => r.win).length}-${big.filter(r => r.loss).length}`,
      avgOdds: picks.length ? picks.reduce((s2, r) => s2 + (r.odds || 0), 0) / picks.length : 0,
      bestWin: wins.length ? Math.max(...wins.map(r => r.odds || 0)) : 0,
      favSport: (agmMode(picks.map(r => r.sport)) || {}).value || '-',
      favPick: favPick && favPick.count > 1 ? `${favPick.value} (${favPick.count})` : `${picks.length} different picks`,
      writing: content.members[row.name] || null,
    };
  });

  // Finance (current season).
  const fines = currentSeasonFines(state.raw).members.flatMap(m => m.fines);
  const finesCollected = fines.filter(f => f.paid).reduce((x, f) => x + f.amount, 0);
  const owing = fines.filter(f => !f.paid);
  const mmCosts = cur.rounds.length * MM_COST_TEAM_COUNT * MM_COST_PER_TEAM_PER_WEEK;

  // Records.
  const fmtOddsRec = rec => {
    if (!rec) return '-';
    const who = [...new Set(rec.matches.map(r => r.member))].join(' and ');
    const one = rec.matches.length === 1 ? rec.matches[0] : null;
    return `${agmOdds(rec.odds)} · ${who}${one ? ` (${one.name}, ${agmDate(one.date)})` : ''}`;
  };
  const streakRec = rec => rec && rec.streak ? `${rec.streak} · ${rec.members.join(', ')}` : '-';
  const winPct = bestWinPercentRecord(real.filter(r => r.win || r.loss), 1);
  const mostWins = mostWinsRecord(real.filter(r => r.win || r.loss));
  const killers = memberFieldLeaderboard(current, 'mmKiller');
  const lonesome = fieldEventTotal(current, 'lonesomeLoser');
  const all = recordsPool(false);
  const annual = bestAnnualWinPercentRecord(all, 10);
  const seasonRecords = [
    ['Highest successful odds', fmtOddsRec(extremeOddsRecord(real, true, 'max'))],
    ['Lowest cracked odds', fmtOddsRec(extremeOddsRecord(real, false, 'min'))],
    ['Longest winning streak', streakRec(longestStreakRecord(real, true))],
    ['Most wins', mostWins ? `${mostWins.wins} · ${mostWins.names.join(', ')}` : '-'],
    ['Highest win %', winPct ? `${pct(winPct.success)} · ${winPct.names.join(', ')}` : '-'],
    ['Most MM Killers', killers.count ? `${killers.count} · ${killers.members.join(', ')}` : '0'],
    ['Lonesome Losers', lonesome.total ? `${lonesome.total} · ${lonesome.names.join(', ')}` : '0'],
    ['Tier Crashers', String(tierCrasherCount(real))],
    ['Perfect Rounds', String(perfectRoundCount(real))],
  ];
  const allTime = [
    ['Highest successful odds', fmtOddsRec(extremeOddsRecord(all, true, 'max'))],
    ['Longest winning streak', streakRec(longestStreakRecord(all, true))],
    ['Longest losing streak', streakRec(longestStreakRecord(all, false))],
    ['Highest annual win %', annual ? `${pct(annual.success)} · ${annual.member} (${annual.wins} of ${annual.picks}, ${annual.season})` : '-'],
    ['Highest IM winnings', '$2,595 · TP'],
  ];

  const data = { content, s, season, cur, prev, presidentCode, race, teams, teamPickSuccess, history, members, finesCollected, owing, mmCosts, seasonRecords, allTime };
  data.auto = agmAuto(data, current);
  return data;
}


// ---------- Auto-written text (v7.6) ----------
// Plain-English text built from the same figures the report shows. Used
// only where the matching AGM Report tab cell is empty - anything typed in
// the tab always wins. In the preview, auto text carries an "Auto-written"
// tag so it's clear what still could be personalised.
const AGM_ACT_WORDS = ['one', 'two', 'three', 'four'];
const AGM_QUARTER_MONTHS = { Q1: 'August to October', Q2: 'November to January', Q3: 'February to April', Q4: 'May to July' };

function agmQuarterOf(r) {
  const q = clean(r.row && r.row.Quarter).toUpperCase();
  if (/^Q[1-4]$/.test(q)) return q;
  const d = parseDMY(r.date);
  if (!d) return '';
  const m = d.getMonth() + 1; // syndicate year runs August to July
  return m >= 8 && m <= 10 ? 'Q1' : (m >= 11 || m === 1) ? 'Q2' : m <= 4 ? 'Q3' : 'Q4';
}
function agmJoin(list) {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
function agmPositions(race) {
  const pos = {};
  race.forEach(r => { pos[r.name] = race.findIndex(x => x.points === r.points) + 1; });
  return pos;
}
function agmLeaders(race, nameOf) {
  if (!race.length) return null;
  const top = race[0].points;
  const leaders = race.filter(r => r.points === top).map(r => nameOf(r.name));
  const nextPts = (race.find(r => r.points < top) || {}).points;
  const chasers = nextPts == null ? [] : race.filter(r => r.points === nextPts).map(r => nameOf(r.name));
  const bottomPts = race[race.length - 1].points;
  const bottom = race.filter(r => r.points === bottomPts).map(r => nameOf(r.name));
  return { leaders, top, chasers, nextPts, bottom, bottomPts };
}

function agmAuto(d, current) {
  const nameOf = code => agmDisplayName(code, d.presidentCode);
  const cur = d.cur;
  const out = { acts: [null, null, null, null], moments: [], highlights: [], why: {} };
  const ord = (a, b) => (parseDMY(a.date) || 0) - (parseDMY(b.date) || 0);
  const resulted = cur.resulted.slice().sort(ord);
  if (!resulted.length) return out;
  const lastDate = parseDMY(resulted[resulted.length - 1].date);
  const lead = agmLeaders(d.race, nameOf);
  const ytd = cur.revenue + d.finesCollected - d.mmCosts;

  // State of IQ2GQ
  out.state = `${cur.rounds.length} rounds into ${d.season}, the Syndicate has landed ${cur.wins} winners from ${cur.picks} picks (${pct(cur.sr)})`
    + (d.prev ? `, ${cur.sr >= d.prev.sr ? 'up on' : 'down on'} ${pct(d.prev.sr)} at the same point last year` : '') + '. '
    + `${cur.mmWon} of ${cur.mmDropped} MMs have landed, returning ${agmMoney(cur.revenue)}`
    + (d.prev ? ` against ${agmMoney(d.prev.revenue)} at this stage last season` : '') + '. '
    + `With ${agmMoney(d.finesCollected)} in fines collected and ${agmMoney(d.mmCosts)} spent on MM drops, the Syndicate is ${agmMoney(Math.abs(ytd))} ${ytd >= 0 ? 'in front' : 'behind'} for the year.`
    + (lead ? ` ${agmJoin(lead.leaders)} ${lead.leaders.length > 1 ? 'share' : 'leads'} the Presidency race on ${lead.top.toFixed(1)} points.` : '');

  // A season in four acts - one per quarter of the syndicate year
  let prevLeaders = null, prevQSr = null;
  ['Q1', 'Q2', 'Q3', 'Q4'].forEach((q, i) => {
    const rows = resulted.filter(r => agmQuarterOf(r) === q);
    if (!rows.length) return;
    const qLast = parseDMY(rows[rows.length - 1].date);
    const laterExists = resulted.some(r => ['Q1', 'Q2', 'Q3', 'Q4'].indexOf(agmQuarterOf(r)) > i);
    const finished = laterExists;
    const wins = rows.filter(r => r.win).length;
    const sr = wins / rows.length;
    const byMember = {};
    rows.forEach(r => { if (!byMember[r.member]) byMember[r.member] = { w: 0, n: 0 }; byMember[r.member].n += 1; if (r.win) byMember[r.member].w += 1; });
    const bestW = Math.max(...Object.values(byMember).map(x => x.w));
    const stars = Object.entries(byMember).filter(([, x]) => x.w === bestW);
    const qTeams = teamStats(rows).filter(t => t.mmDropped).sort((a, b) => b.mmWon - a.mmWon || b.winnings - a.winnings);
    const qMM = qTeams.reduce((s, t) => s + t.mmWon, 0);
    const rounds = {};
    rows.forEach(r => { if (!rounds[r.date]) rounds[r.date] = { w: 0, n: 0 }; rounds[r.date].n += 1; if (r.win) rounds[r.date].w += 1; });
    const roundList = Object.entries(rounds).sort((a, b) => b[1].w - a[1].w || (parseDMY(a[0]) - parseDMY(b[0])));
    const best = roundList[0], worst = roundList[roundList.length - 1];
    const bigWins = rows.filter(r => r.win && r.odds >= 2);
    const raceAt = presidentialRace(current.filter(r => { const dt = parseDMY(r.date); return dt && dt <= qLast; }));
    const qLead = agmLeaders(raceAt, nameOf);
    const leaderKey = qLead ? qLead.leaders.join('|') : '';
    const verb = !prevLeaders ? (qLead.leaders.length > 1 ? 'set the pace' : 'sets the pace') : prevLeaders === leaderKey ? 'hold on'.replace('hold', qLead.leaders.length > 1 ? 'hold' : 'holds') : (qLead.leaders.length > 1 ? 'take control' : 'takes control');
    const title = `Act ${AGM_ACT_WORDS[i]}: ${agmJoin(qLead.leaders)} ${verb}${finished ? '' : ' (so far)'}`;
    let text = `${finished ? '' : 'So far, '}${AGM_QUARTER_MONTHS[q]} ${finished ? 'produced' : 'has produced'} ${wins} winners from ${rows.length} picks (${pct(sr)})`
      + (prevQSr != null ? `, ${sr >= prevQSr ? 'up on' : 'down on'} ${pct(prevQSr)} the quarter before` : '') + '. ';
    text += `${agmJoin(stars.map(([m]) => nameOf(m)))} led the way with ${bestW} from ${stars[0][1].n}. `;
    if (qTeams.length && qTeams[0].mmWon) text += `${qTeams[0].name} landed ${qTeams[0].mmWon} of the quarter's ${qMM} winning MMs. `;
    text += `The best round was ${agmDate(best[0])} with ${best[1].w} from ${best[1].n}`;
    if (worst && worst[0] !== best[0]) text += `, the worst ${agmDate(worst[0])} with just ${worst[1].w}`;
    text += '. ';
    if (bigWins.length) text += `$2+ winners: ${agmJoin(bigWins.map(r => `${r.member} with ${r.name} @ ${agmOdds(r.odds)}`))}. `;
    text += `${finished ? 'At the end of the quarter' : 'Right now'}, ${agmJoin(qLead.leaders)} ${qLead.leaders.length > 1 ? 'shared' : 'led'} the Presidency race on ${qLead.top.toFixed(1)} points`
      + (qLead.chasers.length ? `, ahead of ${agmJoin(qLead.chasers)} (${qLead.nextPts.toFixed(1)})` : '')
      + `, while ${agmJoin(qLead.bottom)} ${qLead.bottom.length > 1 ? 'sat' : 'sat'} last on ${qLead.bottomPts.toFixed(1)}.`;
    if (!finished) text = text.replace(/ shared the Presidency/, ' share the Presidency').replace(/ led the Presidency/, ' leads the Presidency').replace(/ sat last/, ' sit last');
    out.acts[i] = { title, text };
    prevLeaders = leaderKey; prevQSr = sr;
  });

  // Moments that shaped the race
  const real = resulted.filter(isRealPick);
  const mmTop = real.filter(r => r.mmReturn > 0).sort((a, b) => b.mmReturn - a.mmReturn)[0];
  if (mmTop) out.moments.push({ date: mmTop.date, title: 'Biggest MM of the season', text: `${TEAM_MAP[mmTop.member] || mmTop.member} landed the season's biggest MM on ${agmDate(mmTop.date)}, returning ${agmMoney(mmTop.mmReturn)}.` });
  const hiWin = real.filter(r => r.win && Number.isFinite(r.odds)).sort((a, b) => b.odds - a.odds)[0];
  if (hiWin) out.moments.push({ date: hiWin.date, title: `${hiWin.member} lands ${agmOdds(hiWin.odds)}`, text: `${hiWin.name} ${hiWin.betType} @ ${agmOdds(hiWin.odds)} (${agmDate(hiWin.date)}) is the highest-priced winner of the season${hiWin.odds >= 2 ? ', worth 3 bonus Presidency points' : ''}.` });
  const bigMiss = real.filter(r => r.loss && r.odds >= 2).sort((a, b) => b.odds - a.odds)[0];
  if (bigMiss) out.moments.push({ date: bigMiss.date, title: `${bigMiss.member} goes big on ${bigMiss.name}`, text: `${bigMiss.name} ${bigMiss.betType} @ ${agmOdds(bigMiss.odds)} (${agmDate(bigMiss.date)}) missed, costing 3 Presidency points.` });
  const lowLoss = real.filter(r => r.loss && Number.isFinite(r.odds)).sort((a, b) => a.odds - b.odds)[0];
  if (lowLoss) {
    const same = real.filter(r => r.loss && r.odds === lowLoss.odds && r.date === lowLoss.date && r.name === lowLoss.name);
    const killer = same.find(r => r.mmKiller);
    out.moments.push({ date: lowLoss.date, title: `${lowLoss.name} crack at ${agmOdds(lowLoss.odds)}`, text: `${agmJoin(same.map(r => r.member))} backed ${lowLoss.name} @ ${agmOdds(lowLoss.odds)} (${agmDate(lowLoss.date)}) and ${same.length > 1 ? 'both went' : 'went'} down, the shortest odds to fail all season.${killer ? ` ${killer.member} was named MM Killer.` : ''}` });
  }
  // Biggest single-round climb in the Presidency race
  let jump = null, prevPos = null;
  cur.rounds.forEach(date => {
    const dt = parseDMY(date);
    const pos = agmPositions(presidentialRace(current.filter(r => { const x = parseDMY(r.date); return x && x <= dt; })));
    if (prevPos) Object.keys(pos).forEach(m => {
      const climb = (prevPos[m] || pos[m]) - pos[m];
      if (climb >= 3 && (!jump || climb > jump.climb)) jump = { member: m, climb, from: prevPos[m], to: pos[m], date };
    });
    prevPos = pos;
  });
  if (jump && out.moments.length < 5) out.moments.push({ date: jump.date, title: `${jump.member} climbs ${jump.climb} places`, text: `The round on ${agmDate(jump.date)} lifted ${nameOf(jump.member)} from ${jump.from}${agmSuffix(jump.from)} to ${jump.to}${agmSuffix(jump.to)} in the Presidency race, the biggest single-round climb of the season.` });
  out.moments = out.moments.slice(0, 4).sort((a, b) => (parseDMY(a.date) || 0) - (parseDMY(b.date) || 0));

  // Season highlights
  if (lead) out.highlights.push({ title: `${agmJoin(lead.leaders)} ${lead.leaders.length > 1 ? 'lead' : 'leads'} the way`, text: `Top of the Presidency race on ${lead.top.toFixed(1)} points` });
  const topTeam = d.teams.slice().sort((a, b) => b.mmWon - a.mmWon || b.winnings - a.winnings)[0];
  if (topTeam && topTeam.mmWon) out.highlights.push({ title: `${topTeam.name} out in front`, text: `${topTeam.mmWon} of ${cur.mmWon} winning MMs and ${agmMoney(topTeam.winnings)}` });
  const fav = agmMode(real.map(r => r.name.replace(/^New Zealand Warriors$/, 'NZ Warriors')));
  if (fav && fav.count > 2) {
    const favWins = real.filter(r => r.name.replace(/^New Zealand Warriors$/, 'NZ Warriors') === fav.value && r.win).length;
    out.highlights.push({ title: `${fav.value} the favourite`, text: `Picked ${fav.count} times, landing ${favWins}` });
  }
  const perfect = perfectRoundCount(real);
  if (perfect) out.highlights.push({ title: `${perfect} Perfect Round${perfect > 1 ? 's' : ''}`, text: 'Every member landed their pick' });
  else {
    const rounds = {};
    real.forEach(r => { if (!rounds[r.date]) rounds[r.date] = { w: 0, n: 0 }; rounds[r.date].n += 1; if (r.win) rounds[r.date].w += 1; });
    const closest = Object.entries(rounds).sort((a, b) => b[1].w - a[1].w)[0];
    if (closest) out.highlights.push({ title: 'Still no Perfect Round', text: `Closest so far: ${closest[1].w} from ${closest[1].n} on ${agmDate(closest[0])}` });
  }

  // Teams and finance comments
  const teamsSorted = d.teams.slice().sort((a, b) => b.mmWon - a.mmWon || b.winnings - a.winnings);
  if (teamsSorted.length) {
    const t1 = teamsSorted[0], t2 = teamsSorted[1], tl = teamsSorted[teamsSorted.length - 1];
    out.teams = `${t1.name} (${t1.members.join(', ')}) leads the team race, landing ${t1.mmWon} of ${t1.mmDropped} MMs for ${agmMoney(t1.winnings)}`
      + (t2 ? `, ahead of ${t2.name} on ${t2.mmWon} (${agmMoney(t2.winnings)})` : '') + '. '
      + (tl && tl !== t1 ? `${tl.name} (${tl.members.join(', ')}) has landed ${tl.mmWon}.` : '');
  }
  const ratio = d.mmCosts ? cur.revenue / d.mmCosts : 0;
  out.finance = `MM returns are covering ${agmMoney(ratio)} for every $1 spent on MM drops (${agmMoney(cur.revenue)} from ${agmMoney(d.mmCosts)}). `
    + `Fines collected (${agmMoney(d.finesCollected)}) leave the Syndicate ${agmMoney(Math.abs(ytd))} ${ytd >= 0 ? 'in front' : 'behind'}`
    + (d.owing.length ? `, with ${agmMoney(d.owing.reduce((s, f) => s + f.amount, 0))} still owing.` : '.');

  // Member "why" lines: this season against their career before it
  d.members.forEach(m => {
    const career = state.raw.filter(r => r.member === m.code && !seasonEqual(r.year, d.season) && (r.win || r.loss));
    const cWins = career.filter(r => r.win).length;
    const cOdds = career.filter(r => Number.isFinite(r.odds));
    const parts = [];
    parts.push(`${pct(m.sr)} this season${career.length >= 20 ? ` against a career ${pct(cWins / career.length)}` : ''}`
      + (cOdds.length >= 20 ? `, average odds ${agmOdds(m.avgOdds)} (career ${agmOdds(cOdds.reduce((s, r) => s + r.odds, 0) / cOdds.length)})` : '') + '.');
    const mine = real.filter(r => r.member === m.code);
    const favPick = agmMode(mine.map(r => r.name));
    if (favPick && favPick.count >= 2) parts.push(`${favPick.value} picked ${favPick.count === 2 ? 'twice' : favPick.count + ' times'} (${mine.filter(r => r.name === favPick.value && r.win).length} ${mine.filter(r => r.name === favPick.value && r.win).length === 1 ? 'win' : 'wins'}).`);
    const kills = current.filter(r => r.mmKiller === m.code).length;
    if (kills >= 2) parts.push(`${kills} MM Killers.`);
    if (m.best >= 5) parts.push(`Best run: ${m.best} in a row.`);
    if (m.big !== '0-0') parts.push(`$2+ picks ${m.big}.`);
    out.why[m.code] = parts.join(' ');
  });
  return out;
}
function agmSuffix(n) {
  const v = n % 100;
  if (v > 10 && v < 14) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
}
function agmAutoTag() {
  return state.agm.preview ? '<span class="agm-auto">Auto-written</span>' : '';
}

// ---------- rendering ----------
function agmStrikeChart(history) {
  const W = 640, H = 230, L = 34, R = 8, T = 22, B = 30;
  const n = history.length || 1, bw = (W - L - R) / n, y = v => T + (H - T - B) * (1 - v / 0.8);
  let s = `<svg class="agm-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Strike rate by syndicate year">`;
  [0, 0.2, 0.4, 0.6, 0.8].forEach(t => { s += `<line class="g-line" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="g-txt" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${Math.round(t * 100)}%</text>`; });
  history.forEach((h, i) => {
    const x = L + i * bw + bw * 0.16, w = bw * 0.68, v = Math.min(h.sr, 0.8);
    const lab = h.season.replace(/^20(\d\d)\/(\d\d)$/, '$1/$2');
    s += `<rect class="${h.current ? 'g-cur' : 'g-bar'}" x="${x}" y="${y(v)}" width="${w}" height="${y(0) - y(v)}" rx="3"/>`;
    s += `<text class="g-txt" x="${x + w / 2}" y="${y(v) - 5}" text-anchor="middle">${Math.round(h.sr * 100)}</text>`;
    s += `<text class="g-txt" x="${x + w / 2}" y="${H - 10}" text-anchor="middle">${lab}${h.current ? '*' : ''}</text>`;
  });
  return s + '</svg>';
}

function agmSections() {
  const d = agmData();
  const { content, s, cur, prev } = d;
  const sec = content.sections;
  const asAt = cur.rounds.length ? `As at round ${cur.rounds.length} · ${agmDate(cur.rounds[cur.rounds.length - 1])}` : '';
  const head = (eyebrow, title) => `<div class="agm-head"><span class="agm-eyebrow">${escapeHtml(eyebrow)}</span><h2>${escapeHtml(title)}</h2></div>`;
  const out = [];
  const w = agmWindow(s);
  const dateLabel = w ? w.start.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long', year: 'numeric' }) : 'dates TBC';
  const title = s.title ? escapeHtml(s.title) : (state.agm.preview ? '<span class="agm-stale">Season title not set</span>' : `${escapeHtml(d.season)} season`);
  out.push(['Cover', `<section class="agm-sec agm-cover">
    <span class="agm-eyebrow">AGM ${escapeHtml(agmYear(s) || '')}${s.venue ? ' · ' + escapeHtml(s.venue) : ''} · ${escapeHtml(dateLabel)}</span>
    <h2>${title}</h2>
    <span class="agm-sub">IQ2GQ ${escapeHtml(d.season)} Annual Performance Report${asAt ? ' · ' + escapeHtml(asAt) : ''}</span>
    <span class="agm-motto">${escapeHtml(s.motto || '"Where intellect meets style"')}</span>
    <div class="agm-cover-stats"><div><b>${agmMoney(cur.revenue)}</b><small>MM winnings</small></div><div><b>${pct(cur.sr)}</b><small>of all picks successful</small></div><div><b>${escapeHtml(d.presidentCode || '-')}</b><small>President ${escapeHtml(d.season)}</small></div></div>
  </section>`]);

  const vs = (label, curV, prevV, fmt, better = true) => prev ? `${agmArrow(curV, prevV, better)}${fmt(prevV)} ${label}` : '';
  const glance = [
    ['MM revenue', agmMoney(cur.revenue), vs('at the same point last year', cur.revenue, prev && prev.revenue, agmMoney)],
    ['Strike rate', pct(cur.sr), vs('at the same point last year', cur.sr, prev && prev.sr, pct)],
    ['Total picks', String(cur.picks), `${cur.rounds.length} rounds${cur.rounds[0] ? ' since ' + agmDate(cur.rounds[0]) : ''}`],
    ['Successful picks', String(cur.wins), prev ? `${prev.wins} at the same point last year` : ''],
    ['Successful MMs', `${cur.mmWon} of ${cur.mmDropped}`, prev ? `${prev.mmWon} of ${prev.mmDropped} at the same point last year` : ''],
    ['Avg odds / win odds', `${agmOdds(cur.avgOdds)} / ${agmOdds(cur.avgWinOdds)}`, prev ? `${agmOdds(prev.avgOdds)} / ${agmOdds(prev.avgWinOdds)} last year` : ''],
  ];
  out.push(['Season at a glance', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head(`${d.season} regular season${asAt ? ' · ' + asAt : ''}`, 'Season at a glance')}
    <div class="agm-stats">${glance.map(([k, v, c]) => `<div class="agm-stat"><span class="k">${k}</span><span class="v">${v}</span><span class="c">${c}</span></div>`).join('')}</div></section>`]);

  if ((sec.state_of_iq2gq && sec.state_of_iq2gq.text) || d.auto.state || state.agm.preview) {
    out.push(['State of IQ2GQ', `<section class="agm-sec"><span class="agm-src w">Your writing</span>${head('Executive summary', 'State of IQ2GQ')}
      <div class="agm-writing">${agmWriting(sec.state_of_iq2gq, 'state_of_iq2gq', d.auto.state)}</div></section>`]);
  }
  const highlights = content.highlights.length ? content.highlights : d.auto.highlights;
  if (highlights.length || state.agm.preview) {
    out.push(['Season highlights', `<section class="agm-sec"><span class="agm-src w">Your writing</span>${head(d.season, 'Season highlights')}
      ${!content.highlights.length && highlights.length ? agmAutoTag() : ''}${highlights.length ? `<div class="agm-cards">${highlights.map(h => `<div class="agm-card"><b>${escapeHtml(h.title)}</b><span>${escapeHtml(h.text)}</span></div>`).join('')}</div>` : agmMissing('highlight rows')}</section>`]);
  }
  out.push(['Strike rate history', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head('By syndicate year', 'Strike rate history')}
    ${agmStrikeChart(d.history)}<p class="agm-note">* ${escapeHtml(d.season)}${asAt ? ' (' + escapeHtml(asAt.toLowerCase()) + ')' : ''}</p></section>`]);
  const acts = ['act_1', 'act_2', 'act_3', 'act_4'];
  const actHtml = (k, i) => {
    if (sec[k] && sec[k].text) return `<p><b>${escapeHtml(sec[k].title || `Act ${AGM_ACT_WORDS[i]}`)}.</b> ${escapeHtml(sec[k].text)}</p>`;
    const a = d.auto.acts[i];
    if (a) return `<p>${agmAutoTag()}<b>${escapeHtml(a.title)}.</b> ${escapeHtml(a.text)}</p>`;
    return state.agm.preview ? `<p class="agm-muted-note">Act ${AGM_ACT_WORDS[i]} (${AGM_QUARTER_MONTHS['Q' + (i + 1)]}) writes itself once Q${i + 1} results are in.</p>` : '';
  };
  if (acts.some((k, i) => (sec[k] && sec[k].text) || d.auto.acts[i]) || state.agm.preview) {
    out.push(['A season in four acts', `<section class="agm-sec"><span class="agm-src w">Your writing</span>${head('The story of the season', 'A season in four acts')}
      <div class="agm-writing">${acts.map(actHtml).join('')}</div></section>`]);
  }
  const ladderRows = d.race.map((r, i, arr) => {
    const tied = arr.filter(x => x.points === r.points).length > 1;
    const pos = arr.findIndex(x => x.points === r.points) + 1;
    return `<tr${i === 6 ? ' class="agm-cut"' : ''}><td>${tied ? '=' : ''}${pos}</td><td>${escapeHtml(agmDisplayName(r.name, d.presidentCode))}</td><td class="r">${r.points.toFixed(1)}</td><td>${i < 6 ? '<span class="agm-pill">Top six</span>' : '<span class="agm-pill out">Chasing</span>'}</td></tr>`;
  }).join('');
  const momentList = content.moments.length ? content.moments : d.auto.moments;
  const moments = momentList.length
    ? `<div class="agm-moments"><p class="agm-label">Moments that shaped the race ${!content.moments.length ? agmAutoTag() : ''}</p>${momentList.map(m => `<div class="agm-moment"><b>${escapeHtml(m.title)}</b><span>${escapeHtml(m.text)}</span></div>`).join('')}</div>`
    : (state.agm.preview ? `<div class="agm-moments">${agmMissing('moment rows')}</div>` : '');
  out.push(['Presidency race', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head(`Race for the Presidency${asAt ? ' · ' + asAt : ''}`, 'Presidency standings')}
    <div class="agm-split"><div class="agm-tbl"><table><thead><tr><th>#</th><th>Member</th><th class="r">Points</th><th></th></tr></thead><tbody>${ladderRows}</tbody></table></div>${moments}</div></section>`]);
  out.push(['Teams', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head(`Team championship${asAt ? ' · ' + asAt : ''}`, `${d.season} teams`)}
    <div class="agm-tbl"><table><thead><tr><th>Team</th><th>Members</th><th class="r">MM wins</th><th class="r">MM winnings</th><th class="r">Pick success</th></tr></thead><tbody>
    ${d.teams.map(t => `<tr><td>${t.name}</td><td>${t.members.join(', ')}</td><td class="r">${t.mmWon} of ${t.mmDropped}</td><td class="r">${agmMoney(t.winnings)}</td><td class="r">${pct(d.teamPickSuccess(t.name))}</td></tr>`).join('')}</tbody></table></div>
    ${(sec.teams_comment && sec.teams_comment.text) || d.auto.teams || state.agm.preview ? `<div class="agm-writing">${agmWriting(sec.teams_comment, 'teams_comment', d.auto.teams)}</div>` : ''}</section>`]);

  const memberCard = m => {
    const team = DROP_PICK_TEAMS.find(t => t.members.includes(m.code));
    const col = team ? team.color : '#ffffff', dark = team ? team.dark : '#002a5e';
    const nick = m.writing && m.writing.title ? escapeHtml(m.writing.title) : (state.agm.preview ? '<span class="agm-stale">Nickname not set</span>' : '');
    const autoWhy = d.auto.why[m.code];
    const why = m.writing && m.writing.text ? `<div class="agm-why">${escapeHtml(m.writing.text)}</div>`
      : autoWhy ? `<div class="agm-why">${agmAutoTag()}${escapeHtml(autoWhy)}</div>`
      : (state.agm.preview ? '<div class="agm-why agm-stale">Why not written yet</div>' : '');
    return `<div class="agm-member">
      <div class="agm-m-top"><div class="agm-badge" style="color:${col};border-color:${col};background:${dark}">${m.code}</div>
        <div class="agm-m-name"><b>${escapeHtml(m.name)}</b><i>${nick}</i></div><span class="agm-m-pos">${m.pos}</span></div>
      <div class="agm-m-grid"><div><b>${m.wins}/${m.picks}</b><small>wins</small></div><div><b>${pct(m.sr)}</b><small>strike rate</small></div><div><b>${m.mmWon}</b><small>MM wins</small></div><div><b>${m.best}</b><small>best streak</small></div></div>
      <div class="agm-m-line">$2+ picks <b>${m.big}</b> · avg odds <b>${agmOdds(m.avgOdds)}</b> · best win <b>${m.bestWin ? agmOdds(m.bestWin) : '-'}</b></div>
      <div class="agm-m-line">Favourite sport <b>${escapeHtml(m.favSport)}</b> · <b>${escapeHtml(m.favPick)}</b></div>
      ${why}</div>`;
  };
  for (let i = 0; i < d.members.length; i += 4) {
    const part = i / 4 + 1, parts = Math.ceil(d.members.length / 4);
    out.push([`Members ${part} of ${parts}`, `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head(`Member profiles · ${part} of ${parts}`, i === 0 ? 'Member profiles' : 'Member profiles (continued)')}
      <div class="agm-members">${d.members.slice(i, i + 4).map(memberCard).join('')}</div></section>`]);
  }

  const ytd = cur.revenue + d.finesCollected - d.mmCosts;
  const prizes = content.prizes.length ? content.prizes : [];
  out.push(['Financial review', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head(`${d.season} financial review${asAt ? ' · ' + asAt : ''}`, 'Revenue, costs and prizes')}
    <div class="agm-money">
      <div class="agm-stat"><span class="k">MM winnings</span><span class="v">${agmMoney(cur.revenue)}</span><span class="c">${prev ? agmMoney(prev.revenue) + ' at this point last year' : ''}</span></div>
      <div class="agm-stat"><span class="k">Fines collected</span><span class="v">${agmMoney(d.finesCollected)}</span><span class="c">${d.owing.length ? `${agmMoney(d.owing.reduce((x, f) => x + f.amount, 0))} still owing (${d.owing.length})` : 'Nothing owing'}</span></div>
      <div class="agm-stat"><span class="k">MM costs</span><span class="v">${agmMoney(d.mmCosts)}</span><span class="c">${cur.rounds.length} rounds × ${MM_COST_TEAM_COUNT} teams × $${MM_COST_PER_TEAM_PER_WEEK}</span></div>
      <div class="agm-stat"><span class="k">YTD position</span><span class="v">${ytd >= 0 ? '+' : ''}${agmMoney(ytd)}</span><span class="c">MM winnings + fines − MM costs</span></div>
    </div>
    <div class="agm-split">${prizes.length ? `<div class="agm-tbl"><table><thead><tr><th>Prize (AGM-agreed rules)</th><th class="r">Cap</th></tr></thead><tbody>${prizes.map(p => `<tr><td>${escapeHtml(p.title)}</td><td class="r">${escapeHtml(p.text)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${(sec.finance_comment && sec.finance_comment.text) || d.auto.finance || state.agm.preview ? `<div class="agm-writing">${agmWriting(sec.finance_comment, 'finance_comment', d.auto.finance)}</div>` : ''}</div></section>`]);

  if (content.actions.length) {
    out.push(['Matters arising', `<section class="agm-sec"><span class="agm-src w">Your writing</span>${head('From the last AGM', 'Matters arising')}
      <div class="agm-tbl"><table><thead><tr><th>Action</th><th>Who</th><th>What</th><th>Status</th></tr></thead><tbody>
      ${content.actions.map(a => `<tr><td>${escapeHtml(a.title)}</td><td>${escapeHtml(a.who)}</td><td>${escapeHtml(a.text)}</td><td><span class="agm-pill${/done|complete/i.test(a.status) ? '' : ' out'}">${escapeHtml(a.status || 'To report')}</span></td></tr>`).join('')}</tbody></table></div></section>`]);
  }
  out.push(['Records', `<section class="agm-sec"><span class="agm-src">From the Sheet</span>${head('Records celebration', 'Syndicate records')}
    <div class="agm-records"><div><p class="agm-label">${escapeHtml(d.season)} season</p><ul class="agm-rec">${d.seasonRecords.map(([a, b]) => `<li><span>${a}</span><span>${escapeHtml(b)}</span></li>`).join('')}</ul></div>
    <div><p class="agm-label">All time</p><ul class="agm-rec">${d.allTime.map(([a, b]) => `<li><span>${a}</span><span>${escapeHtml(b)}</span></li>`).join('')}</ul></div></div></section>`]);
  return out;
}

function agmReportPage() {
  setTimeout(bindAgmReport, 0);
  if (!state.agm.loaded) {
    if (!state.agm.loading) loadAgmReport();
    return `<div class="agm agm-page"><p class="agm-loading">Loading the AGM report...</p></div>`;
  }
  if (!agmVisible()) {
    return `<div class="page-header"><h1>AGM report</h1></div><div class="panel"><p class="muted">The AGM report isn't available right now.</p>
      <button type="button" class="drop-pick-btn" id="agmBack">&larr; Back to Dashboard</button></div>`;
  }
  const sections = agmSections();
  const notice = state.agm.preview
    ? `<div class="agm-notice">Preview only. Members won't see this until AGM week${state.agm.error ? ` · Couldn't load the AGM Report tab (${escapeHtml(state.agm.error)}), so only calculated figures are shown` : ''}. Red text is still to write in the AGM Report tab.</div>`
    : '';
  return `<div class="agm agm-page">
    <div class="agm-toolbar">
      <button type="button" class="agm-btn" id="agmBack">&larr; Dashboard</button>
      <button type="button" class="agm-btn gold" id="agmPdf">Download PDF</button>
      <button type="button" class="agm-btn" id="agmPresent">Present</button>
    </div>
    ${notice}
    <div class="agm-report">${sections.map(([, html]) => html).join('')}</div>
  </div>`;
}

function bindAgmReport() {
  const back = document.getElementById('agmBack');
  if (back) back.onclick = () => { state.page = 'dashboard'; history.pushState({ page: 'dashboard' }, ''); render(); };
  const pdf = document.getElementById('agmPdf');
  if (pdf) pdf.onclick = () => {
    document.body.classList.add('agm-printing');
    const done = () => { document.body.classList.remove('agm-printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 50);
  };
  const present = document.getElementById('agmPresent');
  if (present) present.onclick = () => agmPresentOpen(0);
}

// ---------- Present mode: one section per screen ----------
function agmPresentOpen(index) {
  agmPresentClose();
  const sections = agmSections();
  const el = document.createElement('div');
  el.id = 'agmPresentLayer';
  el.className = 'agm agm-present';
  el.innerHTML = `<div class="agm-stage">${sections.map(([name, html], i) => `<div class="agm-slide${i === index ? ' on' : ''}" data-name="${escapeHtml(name)}">${html}</div>`).join('')}</div>
    <div class="agm-pbar"><button type="button" class="agm-btn" data-p="prev">&larr;</button><span class="agm-pcount"></span><button type="button" class="agm-btn" data-p="next">&rarr;</button><button type="button" class="agm-btn" data-p="close">Close</button></div>`;
  document.body.appendChild(el);
  document.body.classList.add('agm-presenting');
  state.agm.presentIndex = index;
  agmPresentShow(index);
  el.querySelector('[data-p="prev"]').onclick = () => agmPresentShow(state.agm.presentIndex - 1);
  el.querySelector('[data-p="next"]').onclick = () => agmPresentShow(state.agm.presentIndex + 1);
  el.querySelector('[data-p="close"]').onclick = agmPresentClose;
  let tx = null;
  el.addEventListener('touchstart', e => { tx = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', e => { if (tx === null) return; const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 40) agmPresentShow(state.agm.presentIndex + (dx < 0 ? 1 : -1)); tx = null; });
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
}
function agmPresentShow(i) {
  const slides = [...document.querySelectorAll('#agmPresentLayer .agm-slide')];
  if (!slides.length) return;
  const idx = Math.max(0, Math.min(slides.length - 1, i));
  state.agm.presentIndex = idx;
  slides.forEach((s, j) => s.classList.toggle('on', j === idx));
  const count = document.querySelector('#agmPresentLayer .agm-pcount');
  if (count) count.textContent = `${idx + 1} / ${slides.length} · ${slides[idx].dataset.name}`;
}
function agmPresentClose() {
  const el = document.getElementById('agmPresentLayer');
  if (el) el.remove();
  document.body.classList.remove('agm-presenting');
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}
document.addEventListener('keydown', e => {
  if (!document.getElementById('agmPresentLayer')) return;
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); agmPresentShow(state.agm.presentIndex + 1); }
  if (e.key === 'ArrowLeft') agmPresentShow(state.agm.presentIndex - 1);
  if (e.key === 'Escape') agmPresentClose();
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#agm-preview') { state.agm.preview = true; if (hubStarted) openAgmReport(); }
});

init();

// ---------- Dashboard: Current streaks + Did you know? (Nov 2026) ----------
//
// Two side-by-side Dashboard panels (stacking on phones via .two):
//   - Current streaks: every current member's live W/L run, carried across
//     seasons, with their best-ever winning run alongside.
//   - Did you know?: facts generated from the full history each time the
//     feed loads, so the "$1.09 picks are X from Y" style posts that used
//     to go to WhatsApp live in the Hub instead. Nothing is hand-entered.
// Streak rules: picks with no result yet (and N/A results) are skipped
// without breaking a run; a Stand Down row ends a losing run, matching the
// fine rule (the member forfeits the week and the loss count resets).

function shortDateLabel(dateStr, withYear) {
  const d = parseDMY(dateStr);
  if (!d) return dateStr || '';
  const opts = withYear ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' };
  return d.toLocaleDateString('en-NZ', opts);
}

// A new individual record only counts once the run is a real one - stops
// a newer member's first 2-3 wins being celebrated as a "record".
const IR_MIN = 5;

function memberStreakRows(all) {
  const grouped = groupBy(all, 'member');
  const runs = allWinRuns(all);
  return Object.keys(TEAM_MAP).map(member => {
    const picks = (grouped[member] || []).slice().sort(comparePickOrder);
    let type = '', count = 0, since = '';
    for (let i = picks.length - 1; i >= 0; i--) {
      const p = picks[i];
      if (!isRealPick(p)) { if (type === 'L') break; continue; }
      const res = p.win ? 'W' : p.loss ? 'L' : '';
      if (!res) continue;
      if (!type) type = res;
      if (res !== type) break;
      count += 1;
      since = p.date;
    }
    let best = 0, run = 0, priorBest = 0;
    picks.forEach(p => {
      if (!isRealPick(p)) return;
      if (p.win) { run += 1; best = Math.max(best, run); }
      else if (p.loss) { priorBest = Math.max(priorBest, run); run = 0; }
    });
    // priorBest: best COMPLETED run, so a live run can be compared with it.
    if (type !== 'W') priorBest = best;
    return { member, type, count, since, best, priorBest };
  }).map(r => {
    // IR: live run beats the member's own previous best. SR: live run beats
    // every other run in syndicate history (all members, past and present).
    const others = runs.filter(x => !(x.live && x.member === r.member));
    const syndicateBest = Math.max(0, ...others.map(x => x.length));
    const isWin = r.type === 'W';
    return { ...r, syndicateBest,
      sr: isWin && r.count > syndicateBest,
      ir: isWin && r.count > r.priorBest && r.count >= IR_MIN };
  }).sort((a, b) => {
    const score = r => r.type === 'W' ? r.count : r.type === 'L' ? -r.count : 0;
    return score(b) - score(a) || a.member.localeCompare(b.member);
  });
}

function streaksPanelHtml(all) {
  const rows = memberStreakRows(all);
  const warned = new Set(liveCelebrations(all).filter(c => celebrationKind(c) === 'crash').map(c => String(c.id).split('|')[1]));
  const chips = rows.map(r => {
    const cls = r.type === 'W' ? 'is-win' : r.type === 'L' ? 'is-loss' : '';
    const hot = r.type === 'W' && r.count >= 5 ? ' is-hot' : '';
    const badge = r.sr ? ' <span class="streak-badge sr" title="Syndicate record">SR</span>'
      : r.ir ? ' <span class="streak-badge ir" title="Individual record">IR</span>'
      : warned.has(r.member) ? ' <span class="streak-badge warn" title="3 crashes in a row - one more means a Stand Down">!</span>' : '';
    const best = badge;
    const when = !r.count ? '\u2013' : shortDateLabel(r.since);
    return `<div class="streak-chip ${cls}${hot}${r.sr ? ' is-sr' : r.ir ? ' is-ir' : warned.has(r.member) ? ' is-warn' : ''}"><div><b>${escapeHtml(r.member)}</b>${best}</div><div class="streak-val">${r.count ? r.type + r.count : '–'}</div><div class="streak-when">${escapeHtml(when)}</div></div>`;
  }).join('');
  const win = longestStreakRecord(all, true);
  const loss = longestStreakRecord(all, false);
  const holder = rec => rec.streak ? `<strong>${rec.streak}</strong> \u2013 ${escapeHtml(rec.ranges.join(', '))}` : '\u2013';
  return `<div class="panel streaks-panel"><h2>Current streaks</h2>
    <p class="muted small panel-sub">Live run and the date it started. IR = new individual record, SR = new syndicate record, ! = one crash from a Stand Down.</p>
    ${celebrationMirrorHtml(MIRROR.streaks, true)}<div class="streak-grid">${chips}</div>
    <div class="streak-holders"><div><span>Winning streak (longest)</span>${holder(win)}</div><div><span>Losing streak (longest)</span>${holder(loss)}</div></div></div>`;
}

// ----- Fact generators. Each returns [{ cat, tag, text, score }] -----
// Two kinds only, both forward-looking (Nov 2026 decision - commentary on
// last week's results is a waste):
//   1. This week: picks already dropped for a round that hasn't started
//      yet (round date today or later, no result), so members can still
//      change them. They appear the moment a pick is dropped and drop off
//      once the round date passes.
//   2. Trends: patterns that should shape the next pick - form, sports and
//      bet types running hot or cold, price ranges, MM conversion, streaks
//      and milestones in reach.
// Recomputed from the live feed on every page load, so nothing is stored.

function todayUtcMidnight(now = new Date()) {
  // Round dates are NZ calendar dates; compare in NZ time.
  const nz = new Date(now.toLocaleString('en-US', { timeZone: 'Pacific/Auckland' }));
  return new Date(Date.UTC(nz.getFullYear(), nz.getMonth(), nz.getDate()));
}

function upcomingRoundRows(all, now = new Date()) {
  const today = todayUtcMidnight(now);
  const open = all.filter(r => {
    if (!isRealPick(r) || r.win || r.loss) return false;
    const d = parseDMY(r.date);
    return d && d >= today;
  });
  if (!open.length) return { date: '', rows: [] };
  const first = open.slice().sort(comparePickOrder)[0].date;
  return { date: first, rows: open.filter(r => r.date === first).sort((x, y) => x.member.localeCompare(y.member)) };
}

function recordOf(rows) {
  const wins = rows.filter(r => r.win).length;
  const losses = rows.filter(r => r.loss).length;
  return { wins, losses, total: wins + losses, rate: wins + losses ? wins / (wins + losses) : 0 };
}

function resultedPicks(all) {
  return all.filter(r => isRealPick(r) && (r.win || r.loss));
}

// One fact per dropped pick, combining what matters for that decision:
// the exact price's history (the old "$1.09 picks" WhatsApp post), the
// pick's own syndicate history, and the member's record at that price
// range. Flagged "Heads up" when the history is weak.
function thisWeekFacts(all, round) {
  const resulted = resultedPicks(all);
  return round.rows.map(r => {
    const bits = [];
    let weak = false, strong = 0;
    if (Number.isFinite(r.odds)) {
      const same = resulted.filter(x => Number.isFinite(x.odds) && Math.abs(x.odds - r.odds) < 0.001);
      const rec = recordOf(same);
      if (rec.total >= 8) {
        const crashes = same.filter(x => x.loss).sort(comparePickOrder);
        const last = crashes[crashes.length - 1];
        bits.push(`Picks at $${oddsFmt(r.odds)} are ${rec.wins} from ${rec.total} all-time (${pct(rec.rate)})${last ? `, last crash ${last.member}'s ${last.name}, ${shortDateLabel(last.date, true)}` : ', never crashed'}.`);
        if (rec.rate < 0.65) weak = true; else if (rec.rate >= 0.85) strong += 1;
      }
      const band = ODDS.find(b => r.odds >= b[2] && r.odds <= b[3]);
      if (band) {
        const mine = recordOf(resulted.filter(x => x.member === r.member && x.odds >= band[2] && x.odds <= band[3]));
        if (mine.total >= 8) {
          bits.push(`${r.member} is ${mine.wins} from ${mine.total} in the ${band[1]} range.`);
          if (mine.rate < 0.6) weak = true;
        }
      }
    }
    const opt = resulted.filter(x => lower(x.name) === lower(r.name));
    const orec = recordOf(opt);
    if (orec.total >= 5) {
      const mrec = recordOf(opt.filter(x => x.member === r.member));
      bits.push(`${r.name} have gone ${orec.wins} from ${orec.total} for the syndicate${mrec.total >= 2 ? ` (${r.member} ${mrec.wins} from ${mrec.total})` : ''}.`);
      if (orec.rate < 0.6) weak = true; else if (orec.rate >= 0.85) strong += 1;
    } else {
      bits.push(`${r.name} ${orec.total ? `has only ${orec.total} previous syndicate pick${orec.total === 1 ? '' : 's'}` : 'is a first-time pick for the syndicate'}.`);
    }
    const head = `${r.member}: ${r.name}${r.betType ? ` (${r.betType})` : ''}${Number.isFinite(r.odds) ? ` at $${oddsFmt(r.odds)}` : ''}.`;
    return {
      cat: weak ? 'warn' : 'week',
      tag: `${weak ? 'Heads up' : strong >= 2 ? 'Looks solid' : 'This week'} · ${r.member}`,
      text: `${head} ${bits.join(' ')}`,
      score: weak ? 2 : 1,
    };
  }).sort((x, y) => y.score - x.score);
}

// Recent window used for "running hot/cold" trends: the last N rounds.
function recentRoundRows(all, rounds = 8) {
  const real = resultedPicks(all);
  const dates = uniq(real.map(r => r.date)).sort((x, y) => (parseDMY(x) || 0) - (parseDMY(y) || 0)).slice(-rounds);
  const keep = new Set(dates);
  return { rows: real.filter(r => keep.has(r.date)), from: dates[0] };
}

function formTrendFacts(all, cy) {
  const out = [];
  const real = resultedPicks(all);
  const season = real.filter(r => seasonEqual(r.year, cy));
  Object.keys(TEAM_MAP).forEach(m => {
    const career = recordOf(real.filter(r => r.member === m));
    const now = recordOf(season.filter(r => r.member === m));
    if (now.total >= 10 && career.total >= 50 && now.rate - career.rate >= 0.08) {
      out.push({ cat: 'member', tag: `Form · ${m}`, text: `${m} is hitting ${pct(now.rate)} this season (${now.wins} from ${now.total}), well up on a career rate of ${pct(career.rate)}.`, score: now.rate - career.rate });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

// Sports and bet types running hot or cold over the last 8 rounds,
// compared with their own all-time rate.
function hotColdFacts(all) {
  const out = [];
  const real = resultedPicks(all);
  const recent = recentRoundRows(all, 8);
  [['group', 'Sport'], ['betTypeGroup', 'Bet type']].forEach(([field, label]) => {
    const recentBy = groupBy(recent.rows.filter(r => r[field]), field);
    Object.entries(recentBy).forEach(([name, rows]) => {
      if (name === 'Unknown') return;
      const now = recordOf(rows);
      const ever = recordOf(real.filter(r => r[field] === name));
      if (now.total < 6 || ever.total < 30) return;
      const diff = now.rate - ever.rate;
      if (Math.abs(diff) < 0.12) return;
      const hot = diff > 0;
      out.push({
        cat: hot ? 'trend' : 'warn',
        tag: `${hot ? 'Running hot' : 'Running cold'} · ${label}`,
        text: `${name} picks are ${now.wins} from ${now.total} over the last 8 rounds (${pct(now.rate)}), against ${pct(ever.rate)} all-time.`,
        score: Math.abs(diff) + (hot ? 0 : 0.1),
      });
    });
  });
  return out.sort((a, b) => b.score - a.score);
}

// Price ranges doing better or worse this season than their long-run rate.
function priceTrendFacts(all, cy) {
  const out = [];
  const real = resultedPicks(all).filter(r => Number.isFinite(r.odds));
  const season = real.filter(r => seasonEqual(r.year, cy));
  ODDS.forEach(band => {
    const inBand = r => r.odds >= band[2] && r.odds <= band[3];
    const now = recordOf(season.filter(inBand));
    const ever = recordOf(real.filter(inBand));
    if (now.total < 8 || ever.total < 30) return;
    const diff = now.rate - ever.rate;
    if (Math.abs(diff) < 0.08) return;
    out.push({
      cat: diff > 0 ? 'trend' : 'warn', tag: `Price range · ${band[1]}`,
      text: `Picks in the ${band[1]} range are ${now.wins} from ${now.total} this season (${pct(now.rate)}), ${diff > 0 ? 'up on' : 'down on'} ${pct(ever.rate)} all-time.`,
      score: Math.abs(diff),
    });
  });
  return out.sort((a, b) => b.score - a.score);
}

function mmTrendFacts(all, cy) {
  const out = [];
  const season = all.filter(r => seasonEqual(r.year, cy));
  const mms = [...computeTeamMM(season).values()]
    .filter(e => e.memberRows.every(r => r.win || r.loss))
    .sort((a, b) => (parseDMY(a.date) || 0) - (parseDMY(b.date) || 0));
  if (mms.length < 4) return out;
  const landed = mms.filter(e => e.successful).length;
  const oneAway = mms.filter(e => !e.successful && e.memberRows.filter(r => r.loss).length === 1).length;
  out.push({ cat: 'mm', tag: 'MM conversion', text: `${landed} of ${mms.length} team MMs have landed this season (${pct(landed / mms.length)}). Another ${oneAway} (${pct(oneAway / mms.length)}) were lost by a single pick.`, score: 0.6 });
  TEAM_ORDER.forEach(team => {
    const tm = mms.filter(e => e.team === team);
    let run = 0;
    for (let i = tm.length - 1; i >= 0 && !tm[i].successful; i--) run += 1;
    if (run >= 4) {
      const lastWin = [...tm].reverse().find(e => e.successful);
      out.push({ cat: 'mm', tag: `MM drought · ${team}`, text: `${team} have missed their last ${run} MMs${lastWin ? ` (last landed ${shortDateLabel(lastWin.date)})` : ' and are yet to land one this season'}.`, score: run / 10 });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

// Long winning runs (13+). Every run in syndicate history, all members
// past and present, as { member, length, start, end, live }.
const STREAK_RECORD_MIN = 13;

function allWinRuns(all) {
  const runs = [];
  Object.entries(groupBy(all.filter(isRealPick), 'member')).forEach(([member, picks]) => {
    picks.sort(comparePickOrder);
    let len = 0, start = '';
    picks.forEach(p => {
      if (p.win) { if (!len) start = p.date; len += 1; }
      else if (p.loss) { if (len) runs.push({ member, length: len, start, live: false }); len = 0; }
    });
    if (len) runs.push({ member, length: len, start, live: true });
  });
  return runs;
}

function streakRecordFacts(all) {
  const out = [];
  const runs = allWinRuns(all);
  const streaks = memberStreakRows(all);
  const fmtRun = r => `${r.member}'s ${r.length} (${shortDateLabel(r.start, true)})`;
  streaks.filter(s => s.type === 'W' && (s.count >= STREAK_RECORD_MIN || s.ir)).forEach(s => {
    const n = s.count;
    const others = runs.filter(r => !(r.live && r.member === s.member));
    const syndicateBest = s.syndicateBest;
    // SR and IR are the headlines - pinned to the top of the facts.
    if (s.sr) {
      out.push({ cat: 'sr', tag: `Syndicate record (SR) \u00b7 ${s.member}`, text: `${s.member} is on ${n} straight wins, the longest run in IQ2GQ history. The previous syndicate record was ${syndicateBest}. Every win from here extends it.`, score: 20 });
    } else if (s.ir) {
      out.push({ cat: 'record', tag: `Individual record (IR) \u00b7 ${s.member}`, text: `${s.member} is on ${n} straight wins, beating their previous best of ${s.priorBest}. Every win from here extends a new personal record.${n === syndicateBest ? ' One more win breaks the syndicate record.' : ''}`, score: 10 });
    } else if (n === syndicateBest) {
      out.push({ cat: 'record', tag: `Syndicate record watch \u00b7 ${s.member}`, text: `${s.member} is on ${n} straight wins, equal to the syndicate record. One more win sets a new one.`, score: 9.8 });
    } else if (n === s.priorBest) {
      out.push({ cat: 'record', tag: `Record watch \u00b7 ${s.member}`, text: `${s.member} is on ${n} straight wins, equal to their individual record. One more win sets a new one.`, score: 9 });
    }
    if (n < STREAK_RECORD_MIN) return;
    // What happened next, every other time a member got to n straight.
    const reached = others.filter(r => r.length >= n);
    const nextWon = reached.filter(r => r.length > n).length;
    const nextLost = reached.filter(r => r.length === n).length;
    if (reached.length) {
      out.push({ cat: 'streak', tag: `Streak history \u00b7 ${n} straight`, text: `${s.member} is on ${n} straight wins. Members have reached ${n} straight ${reached.length} time${reached.length === 1 ? '' : 's'} before, and the next pick won ${nextWon} and lost ${nextLost}.`, score: 3 });
    } else if (!s.sr) {
      out.push({ cat: 'record', tag: `Uncharted \u00b7 ${n} straight`, text: `No member has ever won ${n} picks in a row before ${s.member}.`, score: 9.5 });
    }
    // What's on the line: their own best, then the longest runs ever.
    const top3 = runs.filter(r => r.length > n).sort((x, y) => y.length - x.length).slice(0, 3);
    if (n < s.priorBest) {
      const toMatch = s.priorBest - n;
      out.push({ cat: 'streak', tag: `Record watch \u00b7 ${s.member}`, text: `${s.member}'s individual record is ${s.priorBest}: ${toMatch} more win${toMatch === 1 ? '' : 's'} to match it, ${toMatch + 1} to beat it.${top3.length ? ` Longest runs on record: ${top3.map(fmtRun).join(', ')}.` : ''}`, score: 2.5 });
    }
  });
  return out.sort((a, b) => b.score - a.score);
}

function streakAndMilestoneFacts(all, cy) {
  const out = [];
  const real = all.filter(isRealPick);
  Object.keys(TEAM_MAP).forEach(m => {
    const wins = real.filter(r => r.member === m && r.win).length;
    const next = Math.ceil((wins + 1) / 50) * 50;
    if (next - wins <= 3) out.push({ cat: 'streak', tag: `Milestone · ${m}`, text: `${m} is on ${wins} career wins, ${next - wins} away from ${next}.`, score: 1 + (next % 100 === 0 ? 0.5 : 0) });
  });
  const season = all.filter(r => isRealPick(r) && seasonEqual(r.year, cy));
  const counts = Object.entries(groupBy(season, 'name')).sort((a, b) => b[1].length - a[1].length);
  if (counts.length && counts[0][1].length >= 4) {
    const rec = recordOf(counts[0][1]);
    out.push({ cat: 'trend', tag: 'Most backed', text: `${counts[0][0]} is the syndicate's most-backed pick this season: ${rec.wins} from ${rec.total} so far.`, score: 0.4 });
  }
  return out.sort((a, b) => b.score - a.score);
}

function dashboardFacts(all, now = new Date()) {
  const cy = currentYear(all);
  const round = upcomingRoundRows(all, now);
  const week = thisWeekFacts(all, round);
  const buckets = [hotColdFacts(all), mmTrendFacts(all, cy), formTrendFacts(all, cy), priceTrendFacts(all, cy), streakAndMilestoneFacts(all, cy)];
  // Trends round-robin across categories so every batch is a mix.
  const trends = [];
  for (let i = 0; buckets.some(b => i < b.length); i++) buckets.forEach(b => { if (b[i]) trends.push(b[i]); });
  // Alternate this week's picks with trends, so each pair of facts shown
  // is one pick plus one trend (falling back to whichever is left).
  const out = [];
  let w = 0, t = 0;
  while (w < week.length || t < trends.length) {
    if (w < week.length) out.push(week[w++]);
    if (t < trends.length) out.push(trends[t++]);
  }
  // Streak records (13+): a personal best, record-equalling or
  // never-before-seen run is pinned first - it's the headline of the week.
  const streakRecs = streakRecordFacts(all);
  const pinned = streakRecs.filter(f => f.cat === 'record' || f.cat === 'sr');
  // Other 13+ streak facts are slotted in as the first trends.
  const rest = streakRecs.filter(f => f.cat !== 'record' && f.cat !== 'sr');
  const merged = [];
  let w2 = 0, t2 = 0;
  const trendQ = rest.concat(trends);
  while (w2 < week.length || t2 < trendQ.length) {
    if (w2 < week.length) merged.push(week[w2++]);
    if (t2 < trendQ.length) merged.push(trendQ[t2++]);
  }
  return { facts: pinned.concat(merged), round, weekCount: week.length };
}

const FACTS_PER_PAGE = 2;

function factsListHtml(facts, page) {
  if (!facts.length) return '<p class="muted">Facts will appear once this season has a few results in.</p>';
  const start = (page * FACTS_PER_PAGE) % facts.length;
  const shown = [];
  for (let i = 0; i < Math.min(FACTS_PER_PAGE, facts.length); i++) shown.push(facts[(start + i) % facts.length]);
  return shown.map(f => `<div class="fact-card fact-${f.cat}"><div class="fact-tag">${escapeHtml(f.tag)}</div><p>${escapeHtml(f.text)}</p></div>`).join('');
}

function factsPanelHtml(all) {
  const { facts, round, weekCount } = dashboardFacts(all);
  state.factsPage = state.factsPage || 0;
  setTimeout(() => {
    const btn = document.getElementById('factsMore');
    if (!btn) return;
    btn.onclick = (e) => {
      e.stopPropagation();
      state.factsPage += 1;
      const list = document.getElementById('factsList');
      if (list) list.innerHTML = factsListHtml(facts, state.factsPage);
    };
  }, 0);
  const sub = weekCount
    ? `${weekCount} pick${weekCount === 1 ? '' : 's'} dropped for ${shortDateLabel(round.date)} so far, plus trends. Updates as picks are dropped or changed.`
    : 'No picks dropped for this week yet. Facts on each pick appear here as soon as it\u2019s dropped. Trends in the meantime:';
  const more = facts.length > FACTS_PER_PAGE ? `<button type="button" class="facts-more" id="factsMore">Show other insights</button>` : '';
  return `<div class="panel facts-panel"><h2>Did you know?</h2>
    <p class="muted small panel-sub">${sub}</p>
    <div id="factsList">${factsListHtml(facts, state.factsPage)}</div>${more}</div>`;
}

function streaksAndFactsSection(all) {
  return `<section class="two standings-row streaks-facts-row">${streaksPanelHtml(all)}${factsPanelHtml(all)}</section>`;
}

// ---------- Celebrations strip (v8.4, Dec 2026) ----------
// One place for every celebration message, shown on the Dashboard between
// the page title and the "season | President" line. Replaces the $2+
// banner (which stayed up until the next round was resulted) and the SR/IR
// banners inside Current streaks (which stayed up for the whole streak).
//
// Each message is worked out from the feed on every load - nothing is
// hand-entered. A message belongs to one resulted pick, team MM or round,
// and has a fixed id. It shows for at most 24 hours:
//   - the clock starts the first time this device sees the message (saved
//     in the browser's localStorage), and
//   - as a backstop, nothing shows for a round dated more than 5 days ago,
//     so a member who opens the Hub after a long break doesn't see old news.
// The Sheet has no "time the result was entered" stamp, so a shared clock
// across all devices isn't possible without a change to Results.gs.
const CELEBRATION_HOURS = 24;
const CELEBRATION_ROUND_DAYS = 5;
const CELEBRATION_SHOW = 3;          // more than this folds behind "Show N more"
const CELEBRATION_COMPACT_FROM = 3;  // 3+ messages switch to compact one-line rows
const CELEBRATION_SHOW_COMPACT = 4;  // compact rows shown before "Show N more"
const CELEBRATION_STORE = 'iq2gq-celebrations-v1';
const CAREER_WINS_STEP = 100;        // 100, 200, 300 ... career wins
const CAREER_PICKS_STEP = 250;       // 250, 500, 750 ... career picks
const SYNDICATE_WINS_STEP = 1000;    // 1,000, 2,000 ... syndicate wins
const STREAK_MILESTONE_STEP = 5;     // 10, 15, 20 ... in a row
const STREAK_MILESTONE_MIN = 10;
const SEASON_BEST_MIN = 10;          // previous best season must be 10+ wins
const PB_ODDS_MIN_WINS = 20;         // personal-best price needs a real history
const CRASH_WARNING_RUN = 3;         // warning on the 3rd crash in a row (4 = Stand Down)

function celebrationRecentDates(all, now) {
  const dayMs = 86400000;
  const dates = new Set();
  all.forEach(r => {
    if (!r.win && !r.loss) return;
    const d = parseDMY(r.date);
    if (!d) return;
    const ageDays = (now - d.getTime()) / dayMs;
    if (ageDays <= CELEBRATION_ROUND_DAYS + 1 && ageDays >= -2) dates.add(r.date);
  });
  return dates;
}

function celebrationMoney(n) {
  return `$${Number(n).toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Every celebration the feed supports for recent rounds, before the 24-hour
// clock is applied. Returns [{ id, score, tone, icon, title, text, sub }].
function celebrationCandidates(all, now = Date.now()) {
  const recent = celebrationRecentDates(all, now);
  if (!recent.size) return [];
  const out = [];
  const real = all.filter(isRealPick);
  const cy = currentYear(all);
  const name = code => `\u0001${code}\u0002`; // filled in by celebrationNames()
  const roundLabel = date => escapeHtml(shortDateLabel(date));

  // --- Syndicate-wide walk: total wins milestone and biggest price ever ---
  const allSorted = real.slice().sort(comparePickOrder);
  let syndicateWins = 0, syndicateBestOdds = 0;
  const oddsByPick = new Map(); // key -> { kind, ... } (one banner per pick)
  allSorted.forEach(p => {
    if (!p.win) return;
    syndicateWins += 1;
    const isRecent = recent.has(p.date);
    if (isRecent && syndicateWins % SYNDICATE_WINS_STEP === 0) {
      out.push({ id: `syndwins|${syndicateWins}`, score: 80, tone: 'syndicate', icon: '\u{1F389}',
        title: `${syndicateWins.toLocaleString()} syndicate wins`,
        text: `All-time milestone, reached in the round of ${roundLabel(p.date)}.` });
    }
    if (Number.isFinite(p.odds)) {
      if (isRecent && syndicateBestOdds > 0 && p.odds > syndicateBestOdds) {
        oddsByPick.set(p.key, { score: 85, tone: 'syndicate', icon: '\u{1F451}',
          title: `Record price \u00b7 ${name(p.member)}`,
          text: `${escapeHtml(p.name)} @${p.odds.toFixed(2)}, biggest win in IQ2GQ history (was @${syndicateBestOdds.toFixed(2)}).` });
      }
      syndicateBestOdds = Math.max(syndicateBestOdds, p.odds);
    }
  });

  // --- Member walks: career milestones, streaks, season best, best price ---
  const runs = allWinRuns(all);
  Object.entries(groupBy(all, 'member')).forEach(([member, rows]) => {
    if (!TEAM_MAP[member]) return;
    const picks = rows.slice().sort(comparePickOrder);
    let wins = 0, resulted = 0, run = 0, runStart = '', bestDone = 0, bestOdds = 0, lossRun = 0;
    const seasonWins = {};
    let seasonBestFired = false;
    picks.forEach(p => {
      // A Stand Down row ends a losing run (same rule as Current streaks).
      if (!isRealPick(p)) { lossRun = 0; return; }
      if (!p.win && !p.loss) return;
      resulted += 1;
      const isRecent = recent.has(p.date);
      const season = normalisedSeason(p.year);
      if (isRecent && resulted % CAREER_PICKS_STEP === 0) {
        out.push({ id: `picks|${member}|${resulted}`, score: 40, tone: 'gold', icon: '\u{1F3AF}',
          title: `${name(member)} \u00b7 ${ordinal(resulted)} pick`,
          text: `${resulted.toLocaleString()} picks for IQ2GQ.` });
      }
      if (p.loss) {
        bestDone = Math.max(bestDone, run); run = 0;
        lossRun += 1;
        // Warning, not a celebration: 3 crashes in a row, one away from
        // the 4-loss Stand Down.
        if (isRecent && lossRun === CRASH_WARNING_RUN) {
          out.push({ id: `crash|${member}|${p.date}`, score: 95, tone: 'warning', icon: '\u26A0\uFE0F',
            title: `Heads up \u00b7 ${name(member)} ${lossRun} crashes in a row`,
            text: `One more means a Stand Down.` });
        }
        return;
      }
      lossRun = 0;
      // --- a win ---
      wins += 1;
      if (!run) runStart = p.date;
      run += 1;
      seasonWins[season] = (seasonWins[season] || 0) + 1;
      if (!isRecent) {
        if (Number.isFinite(p.odds)) bestOdds = Math.max(bestOdds, p.odds);
        return;
      }
      if (wins % CAREER_WINS_STEP === 0) {
        out.push({ id: `wins|${member}|${wins}`, score: 70, tone: 'gold', icon: '\u{1F4AF}',
          title: `${name(member)} \u00b7 ${wins.toLocaleString()} career wins`,
          text: `Brought up with ${escapeHtml(p.name)}${Number.isFinite(p.odds) ? ` @${p.odds.toFixed(2)}` : ''}.` });
      }
      // Winning streaks: SR beats every other run in syndicate history, IR
      // beats the member's own best completed run (same rules as the
      // Current streaks panel). Milestones of 10, 15, 20 ... otherwise.
      const others = runs.filter(x => !(x.member === member && x.start === runStart));
      const syndicateBest = Math.max(0, ...others.map(x => x.length));
      if (run > syndicateBest) {
        out.push({ id: `sr|${member}|${run}`, score: 100, tone: 'syndicate', icon: '\u{1F451}',
          title: `SR \u00b7 ${name(member)} ${run} straight`,
          text: `Longest winning run in IQ2GQ history (was ${syndicateBest}).` });
      } else if (run > bestDone && run >= IR_MIN) {
        out.push({ id: `ir|${member}|${run}`, score: 60, tone: 'gold', icon: '⭐',
          title: `IR \u00b7 ${name(member)} ${run} straight`,
          text: `New personal best (was ${bestDone}).` });
      } else if (run >= STREAK_MILESTONE_MIN && run % STREAK_MILESTONE_STEP === 0) {
        out.push({ id: `run|${member}|${run}`, score: 50, tone: 'gold', icon: '\u{1F525}',
          title: `${name(member)} \u00b7 ${run} in a row`,
          text: `${run} straight wins.` });
      }
      // Best-ever season: this season's wins just passed the member's best
      // previous season (only once per season, on the win that passes it).
      if (!seasonBestFired && seasonEqual(season, cy)) {
        const prev = Object.entries(seasonWins).filter(([s]) => s !== season).map(([, n]) => n);
        const prevBest = prev.length ? Math.max(...prev) : 0;
        if (prevBest >= SEASON_BEST_MIN && seasonWins[season] === prevBest + 1) {
          seasonBestFired = true;
          out.push({ id: `season|${member}|${season}`, score: 55, tone: 'gold', icon: '\u{1F4C8}',
            title: `${name(member)} \u00b7 best season ever`,
            text: `${seasonWins[season]} wins in ${escapeHtml(season)} (was ${prevBest}).` });
        }
      }
      // Price: personal best (with a real history behind it), else $2+.
      if (Number.isFinite(p.odds)) {
        if (!oddsByPick.has(p.key)) {
          if (wins > PB_ODDS_MIN_WINS && p.odds >= TWO_PLUS_ODDS && p.odds > bestOdds) {
            oddsByPick.set(p.key, { score: 45, tone: 'gold', icon: '\u{1F4B0}',
              title: `${name(member)} \u00b7 personal best price`,
              text: `${escapeHtml(p.name)} @${p.odds.toFixed(2)} (was @${bestOdds.toFixed(2)}). +3 Presidency points.` });
          } else if (p.odds >= TWO_PLUS_ODDS) {
            const nth = twoPlusWins(all.filter(r => r.member === member && seasonEqual(r.year, cy)))
              .sort(comparePickOrder).filter(x => comparePickOrder(x, p) <= 0).length;
            oddsByPick.set(p.key, { score: 30, tone: 'gold', icon: '\u{1F3C6}',
              group: `twoplus|${p.date}`, date: p.date,
              item: `${name(member)} ${escapeHtml(p.name)} @${p.odds.toFixed(2)}${seasonEqual(season, cy) && nth ? ` (${ordinal(nth)} this season)` : ''}` });
          }
        }
        bestOdds = Math.max(bestOdds, p.odds);
      }
    });
  });
  oddsByPick.forEach((c, key) => out.push({ id: `odds|${key}`, ...c }));

  // --- Team MMs landed (current season - teams change every year) ---
  const seasonRows = all.filter(r => seasonEqual(r.year, cy));
  const teamMM = [...computeTeamMM(seasonRows).values()];
  const payoutOf = e => e.memberRows.reduce((s, r) => s + (r.mmReturn || 0), 0);
  teamMM.filter(e => e.successful && recent.has(e.date)).forEach(e => {
    const payout = payoutOf(e);
    // Payouts are entered on one (captain's) row, so the single biggest
    // MM Return on any row is the biggest payout on record.
    const otherRows = all.filter(r => !(r.date === e.date && TEAM_MAP[r.member] === e.team));
    const everBest = Math.max(0, ...otherRows.map(r => r.mmReturn || 0));
    const seasonBest = Math.max(0, ...otherRows.filter(r => seasonEqual(r.year, cy)).map(r => r.mmReturn || 0));
    const history = teamMM.filter(x => x.team === e.team).sort((a, b) => parseDMY(a.date) - parseDMY(b.date));
    let inARow = 0;
    for (let i = history.findIndex(x => x.date === e.date); i >= 0 && history[i].successful; i--) inARow += 1;
    const legs = e.memberRows.map(r => `${escapeHtml(r.member)} ${escapeHtml(r.name)}`).join(' · ');
    // A record payout (biggest in IQ2GQ history) gets its own message.
    if (payout > 0 && payout > everBest && everBest > 0) {
      out.push({ id: `mmrecord|${e.date}|${e.team}`, score: 75, tone: 'syndicate', icon: '\u{1F4B8}',
        title: `Record MM payout · ${escapeHtml(e.team)}`,
        text: `${celebrationMoney(payout)} back, ${roundLabel(e.date)} (was ${celebrationMoney(everBest)}).`, sub: legs });
      return;
    }
    // Every other MM win in the round shares one message, with each team's
    // note (season's biggest payout, back-to-back ...) shown inline.
    let score = 35;
    const notes = [];
    if (payout > 0 && payout > seasonBest && seasonBest > 0) { score = 48; notes.push('season best'); }
    if (inARow >= 2) { score = Math.max(score, 46); notes.push(inARow === 2 ? 'back-to-back' : `${inARow} in a row`); }
    out.push({ id: `mm|${e.date}|${e.team}`, score, tone: 'team', icon: '\u{1F389}', group: `mm|${e.date}`, date: e.date,
      team: e.team, payout, legs, notes });
  });

  // --- Perfect Round: every real pick in the round won ---
  const roster = new Set(seasonRows.map(r => r.member).filter(m => TEAM_MAP[m]));
  let perfectThisSeason = 0;
  roundDatesSorted(seasonRows).forEach(date => {
    const rows = seasonRows.filter(r => r.date === date);
    const realRows = rows.filter(isRealPick);
    const present = new Set(rows.map(r => r.member));
    const perfect = realRows.length > 0 && [...roster].every(m => present.has(m)) && realRows.every(r => r.win);
    if (!perfect) return;
    perfectThisSeason += 1;
    if (!recent.has(date)) return;
    out.push({ id: `perfect|${date}`, score: 90, tone: 'team', icon: '\u{1F31F}',
      title: 'Perfect Round',
      text: `Every pick won, ${roundLabel(date)} \u00b7 ${ordinal(perfectThisSeason)} of ${escapeHtml(cy)}.` });
  });

  return out.sort((a, b) => b.score - a.score);
}

// The 24-hour clock. Reads and updates this device's "first seen" times;
// if storage isn't available (private browsing etc.) the 5-day backstop
// still applies.
function celebrationsLive(candidates, now = Date.now()) {
  let store = {};
  try { store = JSON.parse(localStorage.getItem(CELEBRATION_STORE) || '{}') || {}; } catch (e) { store = {}; }
  const limit = CELEBRATION_HOURS * 3600000;
  const live = candidates.filter(c => {
    if (!store[c.id]) store[c.id] = now;
    return now - store[c.id] < limit;
  });
  // Forget anything older than the backstop so the store stays small.
  Object.keys(store).forEach(id => { if (now - store[id] > (CELEBRATION_ROUND_DAYS + 3) * 86400000) delete store[id]; });
  try { localStorage.setItem(CELEBRATION_STORE, JSON.stringify(store)); } catch (e) { /* nothing to do */ }
  return live;
}

// Merges grouped messages (a round's $2+ winners, a round's plain MM wins)
// into one banner each. Done after the 24-hour clock, so every pick or MM
// keeps its own clock and drops out of the banner on its own.
function celebrationsMerge(live) {
  const out = [], groups = new Map();
  live.forEach(c => {
    if (!c.group) { out.push(c); return; }
    if (!groups.has(c.group)) { groups.set(c.group, []); out.push({ groupKey: c.group }); }
    groups.get(c.group).push(c);
  });
  const back = x => `${x.payout > 0 ? `${celebrationMoney(x.payout)} back` : 'payout to come'}${x.notes && x.notes.length ? ` (${x.notes.join(', ')})` : ''}`;
  return out.map(c => {
    if (!c.groupKey) return c;
    const list = groups.get(c.groupKey), first = list[0];
    const round = escapeHtml(shortDateLabel(first.date));
    if (c.groupKey.startsWith('twoplus|')) {
      return { ...first, title: `$2+ winner${list.length === 1 ? '' : 's'} · ${round}`,
        text: list.map(x => x.item).join(' · '), sub: `+3 Presidency points${list.length === 1 ? '' : ' each'}` };
    }
    if (list.length === 1) {
      const t = back(first);
      return { ...first, title: `${escapeHtml(first.team)} MM landed · ${round}`, text: t.charAt(0).toUpperCase() + t.slice(1), sub: first.legs };
    }
    return { ...first, score: Math.max(...list.map(x => x.score)), title: `${list.length} MMs landed · ${round}`, text: list.map(x => `${escapeHtml(x.team)} ${back(x)}`).join(' · ') };
  }).sort((a, b) => b.score - a.score);
}

// Live, merged messages for this load. Worked out once per minute per feed
// (the strip and every section copy share it), rather than on each call.
let celebrationsMemo = { raw: null, minute: -1, live: [] };
function liveCelebrations(all = state.raw) {
  const minute = Math.floor(Date.now() / 60000);
  if (celebrationsMemo.raw !== all || celebrationsMemo.minute !== minute) {
    celebrationsMemo = { raw: all, minute, live: celebrationsMerge(celebrationsLive(celebrationCandidates(all))) };
  }
  return celebrationsMemo.live;
}

// Dashboard: member initials (AF), to keep messages tight. Records, Stats
// and Drop a Pick have more room, so they show full names.
function celebrationNames(html, initials) {
  return String(html || '').replace(/\u0001([A-Z]{2})\u0002/g, (m, code) => initials ? code : escapeHtml(fullName(code)));
}

function celebrationKind(c) {
  return String(c.id || '').split('|')[0];
}

// Full size for one or two messages. Three or more switch to compact
// one-line rows (tap a row to read it in full), so the strip stays small.
function celebrationsHtml(all) {
  const live = liveCelebrations(all);
  if (!live.length) return '';
  const compact = live.length >= CELEBRATION_COMPACT_FROM;
  const n = h => celebrationNames(h, true);
  const item = (c, i) => `<div class="celebration tone-${c.tone}"${compact ? ` data-celebration-row="${i}" role="button" tabindex="0"` : ''}><span class="celebration-icon" aria-hidden="true">${c.icon}</span><div><b>${n(c.title)}</b><span>${n(c.text)}</span>${c.sub ? `<small>${n(c.sub)}</small>` : ''}</div></div>`;
  const limit = compact ? CELEBRATION_SHOW_COMPACT : CELEBRATION_SHOW;
  const open = !!state.celebrationsOpen;
  const shown = open ? live : live.slice(0, limit);
  const hidden = live.length - limit;
  setTimeout(() => {
    const b = document.getElementById('celebrationsMore');
    if (b) b.onclick = () => { state.celebrationsOpen = !state.celebrationsOpen; render(); };
    document.querySelectorAll('[data-celebration-row]').forEach(row => {
      const toggle = () => row.classList.toggle('is-open');
      row.onclick = toggle;
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
    });
  }, 0);
  return `<div class="celebrations${compact ? ' is-compact' : ''}" aria-label="Celebrations and warnings">${shown.map(item).join('')}${hidden > 0
    ? `<button type="button" class="celebrations-more" id="celebrationsMore">${open ? 'Show fewer' : `Show ${hidden} more`}</button>` : ''}</div>`;
}

// Small copies of the live messages inside the section they relate to
// (like the IR/SR badges on Current streaks). Same 24-hour clock as the
// Dashboard strip, so a copy disappears at the same time.
function celebrationMirrorHtml(test, initials = false) {
  const list = liveCelebrations().filter(test);
  if (!list.length) return '';
  const n = h => celebrationNames(h, initials);
  return `<div class="celebration-mirror${initials ? ' is-tight' : ''}">${list.map(c => `<div class="celebration-mirror-item tone-${c.tone}"><span aria-hidden="true">${c.icon}</span><span><b>${n(c.title)}</b> ${n(c.text)}</span></div>`).join('')}</div>`;
}

const MIRROR = {
  streaks: c => ['sr', 'ir', 'run', 'crash'].includes(celebrationKind(c)),
  winStreaks: c => ['sr', 'ir', 'run'].includes(celebrationKind(c)),
  odds: c => celebrationKind(c) === 'odds',
  recordOdds: c => celebrationKind(c) === 'odds' && c.tone === 'syndicate',
  teams: c => ['mm', 'mmrecord', 'perfect'].includes(celebrationKind(c)),
  members: c => ['wins', 'picks', 'season', 'syndwins'].includes(celebrationKind(c)),
  crashFor: member => c => celebrationKind(c) === 'crash' && String(c.id).split('|')[1] === member,
};
