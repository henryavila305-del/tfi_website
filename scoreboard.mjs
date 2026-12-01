import { sports } from './live-score-core.mjs';

const zone = 'America/Chicago';
const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' });

function centralDate(date) {
  const parts = Object.fromEntries(dayFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}
const displayDate = new Intl.DateTimeFormat('en-US', { timeZone: zone, dateStyle: 'full' });
const displayTime = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeStyle: 'short' });
const sportLabels = [
  ['', 'All Sports'], ['NFL', 'NFL'], ['NBA', 'NBA'], ['NHL', 'NHL'],
  ['NCAAF', 'College Football'], ['NCAAB', 'College Basketball'], ['MLB', 'MLB'], ['SOCCER', 'Soccer'],
];
const sections = [['in', 'Live now'], ['pre', 'Upcoming'], ['post', 'Final'], ['other', 'Other game statuses']];
const clock = document.querySelector('#scoreboard-date');
const controls = document.querySelector('.scoreboard-controls');
const status = document.querySelector('#scoreboard-status');
const board = document.querySelector('#scoreboard-games');
const feeds = new Map();
const pageUrl = new URL(location.href);
const broadcast = pageUrl.searchParams.get('view') === 'broadcast';
const leagues = Object.keys(sports).filter(sport => !broadcast || sport !== 'SOCCER');
const tablet = pageUrl.searchParams.get('view') === 'tablet';
const requestedSport = pageUrl.searchParams.get('sport')?.toUpperCase();
const selectedSport = leagues.includes(requestedSport) ? requestedSport : '';
const soccerCompetition = selectedSport === 'SOCCER' ? (pageUrl.searchParams.get('competition') || '').slice(0, 100) : '';
let competitionSelect;
const selectedLeagues = selectedSport ? [selectedSport] : leagues;
const followingOnly = broadcast && pageUrl.searchParams.get('following') === '1';
const fromTablet = broadcast && pageUrl.searchParams.get('return') === 'tablet';
const followingKey = 'tfi-scoreboard-following-' + (tablet || fromTablet ? 'tablet' : 'public');
const following = new Map();
try {
  const shared = followingOnly ? new URLSearchParams(pageUrl.hash.slice(1)).get('games') : null;
  const saved = JSON.parse(shared ?? sessionStorage.getItem(followingKey) ?? '[]');
  for (const entry of Array.isArray(saved) ? saved.slice(0, 100) : []) {
    if (!Array.isArray(entry)) continue;
    const [id, date] = entry;
    if (typeof id !== 'string' || !/^[A-Z]+:[\w-]+$/.test(id)) continue;
    if (leagues.includes(id.split(':')[0]) && /^\d{4}-\d{2}-\d{2}$/.test(date)) following.set(id, date);
  }
} catch {
  // The scoreboard remains available without session storage.
}
function saveFollowing() {
  try {
    sessionStorage.setItem(followingKey, JSON.stringify([...following]));
  } catch {
    // Keep the in-memory selection for this page.
  }
}

const gamesPerPage = 6;
const staleAfterMs = 45000;
let broadcastPage = 0;
let broadcastPageCount = 1;
let broadcastState = '';
let refreshing = false;
let searchInput;
let searchTerms = [];
let previousScores = new Map();
let focusedGameId = '';
let gameDialog;
let gameDialogBody;
let gameDialogStatus;
let gameBoxScore;
let gameResearch;
let oddsToggle;
let oddsPanel;
let oddsGame;
let oddsRequest;
let oddsTimer;

function showOddsUnavailable(message) {
  const link = element('a', 'View live football odds on DraftKings ↗', 'button small outline');
  link.href = 'https://sportsbook.draftkings.com/?category=live-in-game&subcategory=football';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  oddsPanel.replaceChildren(element('p', message), link);
}

function closeOdds() {
  clearInterval(oddsTimer);
  oddsRequest?.abort();
  oddsRequest = undefined;
  oddsPanel.hidden = true;
  oddsToggle.setAttribute('aria-expanded', 'false');
}

async function refreshOdds() {
  if (oddsRequest || !oddsGame || oddsPanel.hidden || !gameDialog.open) return;
  const request = new AbortController();
  oddsRequest = request;
  try {
    const response = await fetch('/api/nfl-live-odds?' + new URLSearchParams(oddsGame), { signal: request.signal });
    const data = await response.json();
    if (request.signal.aborted) return;
    if (!response.ok) throw Error(data.error || 'Live odds unavailable.');
    const list = element('ul');
    for (const row of data.rows) {
      list.append(element('li', row.book + ' · ' + row.label + ' · ' + row.lines.join(' / ') +
        ' · Updated ' + displayTime.format(row.updated) + ' CT'));
    }
    if (data.rows.length) oddsPanel.replaceChildren(list);
    else showOddsUnavailable('No current in-game lines available inside TFI.');
  } catch (error) {
    if (!request.signal.aborted) showOddsUnavailable('Live prices are currently unavailable inside TFI.');
  } finally {
    if (oddsRequest === request) oddsRequest = undefined;
  }
}

let playerStats;
let statsTimer;
let statsRequest;

function stopStats() {
  clearInterval(statsTimer);
  statsRequest?.abort();
  statsRequest = undefined;
}

async function refreshStats() {
  if (statsRequest || !playerStats.open || !gameDialog.open) return;
  const [sport, gameId] = focusedGameId.split(':');
  const request = new AbortController();
  statsRequest = request;
  const body = playerStats.querySelector('div');
  try {
    const response = await fetch('/api/football-boxscore?' + new URLSearchParams({ sport, gameId }), { signal: request.signal });
    if (!response.ok) throw new Error('Stats unavailable');
    const { teams } = await response.json();
    if (request.signal.aborted) return;
    const fragment = document.createDocumentFragment();
    for (const team of teams) {
      fragment.append(element('h3', team.name));
      for (const group of team.groups) {
        const scroll = element('div');
        scroll.style.overflowX = 'auto';
        const table = element('table');
        table.style.borderSpacing = '12px 6px';
        const caption = element('caption', group.name);
        caption.style.textTransform = 'capitalize';
        caption.style.textAlign = 'left';
        const head = table.createTHead().insertRow();
        for (const label of ['Player', ...group.columns]) {
          const cell = element('th', label);
          cell.scope = 'col';
          head.append(cell);
        }
        const rows = table.createTBody();
        for (const player of group.players) {
          const row = rows.insertRow();
          const name = element('th', player.name);
          name.scope = 'row';
          row.append(name);
          group.columns.forEach((_, i) => { row.insertCell().textContent = String(player.stats[i] ?? '—'); });
        }
        table.prepend(caption);
        scroll.append(table);
        fragment.append(scroll);
      }
    }
    if (!teams.length) fragment.append(element('p', 'Player stats aren’t available yet.'));
    body.replaceChildren(fragment);
  } catch {
    if (!request.signal.aborted) body.textContent = 'Player stats temporarily unavailable. Retrying shortly.';
  } finally {
    if (statsRequest === request) statsRequest = undefined;
  }
}

if (broadcast) document.body.classList.add('score-broadcast');

if (selectedSport) {
  const title = sportLabels.find(([sport]) => sport === selectedSport)[1] + ' Live Scores';
  document.querySelector('.score-title').textContent = title;
  document.title = title + ' | The Favorite Index';
}

if (!broadcast) {
  const navigation = element('nav');
  navigation.setAttribute('aria-label', 'Scores by sport');
  Object.assign(navigation.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' });
  for (const [sport, label] of sportLabels) {
    const url = new URL(pageUrl);
    if (sport) url.searchParams.set('sport', sport.toLowerCase());
    else url.searchParams.delete('sport');
    if (sport !== 'SOCCER') url.searchParams.delete('competition');
    const link = element('a', label, 'button small outline');
    link.href = url.href;
    if (sport === selectedSport) {
      link.setAttribute('aria-current', 'page');
      Object.assign(link.style, { background: '#baff19', color: '#101610', borderColor: '#baff19' });
    }
    navigation.append(link);
  }
  controls.querySelector('label').replaceWith(navigation);
  if (tablet) controls.append(resetForNextGuest());

  const search = element('label', '', 'scoreboard-meta');
  Object.assign(search.style, {
    display: 'grid', gap: '6px', width: 'min(100%, 440px)', marginBottom: '12px',
  });
  search.append(element('strong', 'Search teams'));
  searchInput = element('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Team name or abbreviation';
  searchInput.maxLength = 80;
  Object.assign(searchInput.style, {
    minHeight: '44px', padding: '8px 12px', border: '1px solid #627655',
    borderRadius: '5px', color: '#fff', background: '#151c14', font: 'inherit',
  });
  searchInput.addEventListener('input', () => {
    const wasSearching = Boolean(searchTerms.length);
    searchTerms = normalizeTeamSearch(searchInput.value).split(' ').filter(Boolean);
    render();
    if (!wasSearching && searchTerms.length) refresh();
  });
  search.append(searchInput);
  status.before(search);
  if (selectedSport === 'SOCCER') {
    const filter = element('label', '', 'scoreboard-meta');
    filter.append(element('strong', 'Competition'));
    competitionSelect = element('select');
    competitionSelect.style.minHeight = '44px';
    competitionSelect.append(new Option('All competitions', ''));
    competitionSelect.addEventListener('change', () => {
      const url = new URL(pageUrl);
      if (competitionSelect.value) url.searchParams.set('competition', competitionSelect.value);
      else url.searchParams.delete('competition');
      location.assign(url.href);
    });
    filter.append(competitionSelect);
    controls.append(filter);
  }

  const broadcastLink = controls.querySelector('a[href*="view=broadcast"]');
  const broadcastUrl = new URL(pageUrl);
  broadcastUrl.searchParams.set('view', 'broadcast');
  broadcastLink.href = broadcastUrl.href;
}

async function makeFollowingTvLink(entries, venueName, venueImage) {
  const url = new URL(pageUrl.pathname, pageUrl.origin);
  url.searchParams.set('view', 'broadcast');
  url.searchParams.set('following', '1');
  url.searchParams.set('controls', '0');
  const payload = new URLSearchParams({ games: JSON.stringify(entries) });
  if (venueName) payload.set('venue', venueName);
  if (venueImage) {
    let logo = venueImage.getAttribute('src');
    if (logo.length > 12000) {
      await venueImage.decode();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      for (const size of [224, 160, 112, 80, 48]) {
        const scale = Math.min(1, size / Math.max(venueImage.naturalWidth, venueImage.naturalHeight));
        canvas.width = Math.max(1, Math.round(venueImage.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(venueImage.naturalHeight * scale));
        context.drawImage(venueImage, 0, 0, canvas.width, canvas.height);
        logo = canvas.toDataURL('image/webp', 0.82);
        if (logo.length <= 12000) break;
      }
    }
    if (logo.length > 12000) throw new Error('This logo is too large to share by link.');
    payload.set('logo', logo);
  }
  url.hash = payload.toString();
  return url.href;
}

function normalizeTeamSearch(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matchesTeamSearch(game, terms) {
  return game.competitions[0].competitors.some(({ team }) => {
    const name = normalizeTeamSearch([
      team?.displayName, team?.shortDisplayName, team?.name, team?.abbreviation,
    ].filter(Boolean).join(' '));
    return terms.every(term => name.includes(term));
  });
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function updateScoreStatus(node, feedsToCheck, now = Date.now()) {
  const timestamps = [];
  const delayed = new Set();
  for (const [key, feed] of feedsToCheck) {
    const time = Date.parse(feed.updatedAt);
    if (Number.isFinite(time)) timestamps.push(time);
    if (feed.failed || now - time > staleAfterMs) delayed.add(key.split(':')[0]);
  }
  const offline = navigator.onLine === false;
  const warning = offline ? 'Offline. Reconnecting automatically.'
    : delayed.size ? 'Score updates delayed for ' + [...delayed].join(', ') + '. Retrying automatically.' : '';
  const checked = timestamps.length
    ? 'Scores last checked at ' + displayTime.format(Math.min(...timestamps)) + ' CT.'
    : warning ? 'Waiting for scores.' : 'Loading scores…';
  const message = [warning, checked].filter(Boolean).join(' ');
  if (node.textContent !== message) node.textContent = message;
  node.style.color = warning ? '#ffcf70' : '';
  node.style.fontWeight = warning ? '700' : '';
}

function footballBoxScoreUrl(sport, gameId) {
  const route = sport === 'NFL' ? 'nfl' : sport === 'NCAAF' ? 'college-football' : '';
  return route && /^\d+$/.test(String(gameId)) ? 'https://www.espn.com/' + route + '/boxscore/_/gameId/' + gameId : '';
}

function showGame(match, increases) {
  const canResearch = !tablet && match?.sport === 'NFL' && /^\d{1,12}$/.test(String(match.game.id));
  if (gameResearch) {
    gameResearch.hidden = !canResearch;
    gameResearch.style.display = canResearch ? '' : 'none';
    if (canResearch) {
      const params = new URLSearchParams({ gameId: match.game.id, date: centralDate(new Date(match.game.date)) });
      gameResearch.href = './research.html?' + params;
    } else gameResearch.removeAttribute('href');
  }
  const teams = match?.game.competitions[0]?.competitors;
  const home = teams?.find(team => team.homeAway === 'home')?.team?.displayName;
  const away = teams?.find(team => team.homeAway === 'away')?.team?.displayName;
  oddsGame = match?.sport === 'NFL' && match.state === 'in' && home && away
    ? { home, away, start: match.game.date } : undefined;
  oddsToggle.hidden = !oddsGame;
  oddsToggle.style.display = oddsGame ? '' : 'none';
  if (!oddsGame) closeOdds();
  const boxScoreUrl = match && match.state !== 'pre' ? footballBoxScoreUrl(match.sport, match.game.id) : '';
  const statsToggle = gameDialog.querySelector('button[aria-controls="football-player-stats"]');
  statsToggle.hidden = !boxScoreUrl;
  statsToggle.style.display = boxScoreUrl ? '' : 'none';
  playerStats.hidden = !boxScoreUrl;
  if (!boxScoreUrl) {
    playerStats.open = false;
    stopStats();
  }
  gameBoxScore.hidden = !boxScoreUrl;
  gameBoxScore.style.display = boxScoreUrl ? '' : 'none';
  if (boxScoreUrl) gameBoxScore.href = boxScoreUrl;
  else gameBoxScore.removeAttribute('href');
  const sportKey = focusedGameId.split(':')[0] + ':';
  updateScoreStatus(gameDialogStatus, [...feeds].filter(([key]) => key.startsWith(sportKey)));
  if (!match) {
    gameDialogBody.replaceChildren(element('li', 'This game is no longer on the current scoreboard.'));
    return;
  }
  const { sport, game, state } = match;
  const card = gameCard(sport, game, state, increases, false);
  card.style.width = '100%';
  card.querySelector('.score-game-status').style.fontSize = 'clamp(15px, 3vw, 28px)';
  for (const row of card.querySelectorAll('.scoreboard-team')) {
    Object.assign(row.style, {
      minHeight: 'clamp(76px, 22vh, 190px)',
      padding: 'clamp(10px, 2.5vw, 36px)',
      gap: 'clamp(8px, 2vw, 28px)',
      fontSize: 'clamp(18px, 4.5vw, 64px)',
    });
    const score = row.querySelector('strong');
    if (score) score.style.fontSize = 'clamp(36px, 10vw, 140px)';
    const logo = row.querySelector('img');
    if (logo) {
      logo.style.width = 'clamp(32px, 9vw, 120px)';
      logo.style.height = 'auto';
    }
  }
  gameDialogBody.replaceChildren(card);
}

function openGame(id, match, increases) {
  if (!gameDialog) {
    gameDialog = element('dialog');
    gameDialog.setAttribute('aria-label', 'Single game scoreboard');
    Object.assign(gameDialog.style, {
      boxSizing: 'border-box', width: '100%', height: '100%', maxWidth: 'none',
      maxHeight: 'none', margin: '0', border: '0', padding: 'clamp(12px, 4vw, 48px)',
      background: '#090c09', color: '#f4f7f0',
    });
    const close = element('button', 'Back to scores', 'button small outline');
    close.type = 'button';
    close.style.minHeight = '48px';
    close.addEventListener('click', () => gameDialog.close());
    const venue = document.querySelector('#score-venue-heading')?.textContent;
    const title = element('h2', venue || 'The Favorite Index');
    title.style.textAlign = 'center';
    gameDialogBody = element('ul');
    Object.assign(gameDialogBody.style, {
      listStyle: 'none', padding: '0', width: '100%', maxWidth: '1200px', margin: '24px auto',
    });
    gameDialogStatus = element('p', '', 'scoreboard-meta');
    gameDialogStatus.setAttribute('role', 'status');
    const actions = element('div');
    Object.assign(actions.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' });
    gameBoxScore = element('a', 'Box score on ESPN ↗', 'button small outline');
    gameBoxScore.target = '_blank';
    gameBoxScore.rel = 'noopener noreferrer';
    gameBoxScore.style.minHeight = '48px';
    actions.append(close, gameBoxScore);
    if (!tablet) {
      gameResearch = element('a', 'Research matchup', 'button small outline');
      gameResearch.style.minHeight = '48px';
      actions.append(gameResearch);
    }
    if (tablet) actions.append(resetForNextGuest());
    playerStats = element('details');
    playerStats.style.maxWidth = '1200px';
    playerStats.style.margin = '16px auto';
    const summary = element('summary', 'Player stats');
    const statsToggle = element('button', 'View player stats', 'button small outline');
    statsToggle.type = 'button';
    statsToggle.setAttribute('aria-expanded', 'false');
    statsToggle.setAttribute('aria-controls', 'football-player-stats');
    statsToggle.style.minHeight = '48px';
    statsToggle.addEventListener('click', () => { playerStats.open = !playerStats.open; });
    summary.hidden = true;
    playerStats.id = 'football-player-stats';
    actions.insertBefore(statsToggle, gameBoxScore);
    oddsToggle = element('button', 'Live odds', 'button small outline');
    oddsToggle.type = 'button';
    oddsToggle.style.minHeight = '48px';
    oddsToggle.setAttribute('aria-controls', 'game-live-odds');
    oddsPanel = element('section');
    oddsPanel.id = 'game-live-odds';
    oddsPanel.setAttribute('aria-label', 'Live odds');
    oddsPanel.setAttribute('aria-live', 'polite');
    oddsPanel.style.maxWidth = '1200px';
    oddsPanel.style.margin = '16px auto';
    closeOdds();
    oddsToggle.addEventListener('click', () => {
      if (!oddsPanel.hidden) return closeOdds();
      oddsPanel.hidden = false;
      oddsToggle.setAttribute('aria-expanded', 'true');
      oddsPanel.textContent = 'Loading live odds…';
      refreshOdds();
      oddsTimer = setInterval(refreshOdds, 30000);
    });
    actions.insertBefore(oddsToggle, gameBoxScore);
    const statsBody = element('div');
    playerStats.append(summary, statsBody);
    playerStats.addEventListener('toggle', () => {
      stopStats();
      statsToggle.textContent = playerStats.open ? 'Hide player stats' : 'View player stats';
      statsToggle.setAttribute('aria-expanded', String(playerStats.open));
      if (!playerStats.open || !gameDialog.open) return;
      statsBody.textContent = 'Loading player stats…';
      refreshStats();
      statsTimer = setInterval(refreshStats, 20000);
    });
    gameDialog.append(actions, title, gameDialogStatus, oddsPanel, playerStats, gameDialogBody);
    gameDialog.addEventListener('close', () => {
      const trigger = [...board.querySelectorAll('[data-game-id]')]
        .find(button => button.dataset.gameId === focusedGameId);
      stopStats();
      playerStats.open = false;
      closeOdds();
      focusedGameId = '';
      (trigger ?? controls.querySelector('nav a'))?.focus({ preventScroll: true });
    });
    document.body.append(gameDialog);
  }
  focusedGameId = id;
  showGame(match, increases);
  gameDialog.showModal();
}

function resetForNextGuest() {
  const reset = element('a', 'Reset to All Sports', 'button small outline');
  const destination = new URL(pageUrl);
  destination.searchParams.delete('sport');
  destination.searchParams.delete('competition');
  destination.searchParams.delete('return');
  destination.hash = '';
  reset.href = destination.href;
  reset.style.minHeight = '48px';
  reset.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    following.clear();
    saveFollowing();
    if (selectedSport) return;
    event.preventDefault();
    searchTerms = [];
    if (searchInput) searchInput.value = '';
    if (gameDialog?.open) gameDialog.close();
    window.scrollTo(0, 0);
    render();
  });
  return reset;
}

function gameCard(sport, game, state, increases, clickable = !broadcast) {
  const card = element('li', '', 'scoreboard-game');
  card.dataset.state = state;
  const gameStatus = game.status ?? game.competitions[0].status;
  const footballLive = state === 'in' && (sport === 'NFL' || sport === 'NCAAF') &&
    gameStatus?.type?.name !== 'STATUS_HALFTIME';
  const redZone = footballLive && game.competitions[0].isRedZone === true;
  if (redZone) card.dataset.redZone = 'true';
  const detail = gameStatus?.type?.shortDetail || gameStatus?.type?.description || gameStatus?.displayClock;
  const start = displayTime.format(new Date(game.date)) + ' CT';
  const scheduled = state === 'pre';
  const header = element('div', '', 'score-game-status');
  const clockDetails = element('span');
  clockDetails.append(element('span', scheduled ? start : detail || start));
  const situation = footballLive ? game.competitions[0].downAndDistance : '';
  if (situation) {
    const down = element('strong', situation);
    Object.assign(down.style, {
      display: 'block', marginTop: '2px', fontSize: '.82em',
      color: '#dfffad', overflowWrap: 'anywhere',
    });
    clockDetails.append(down);
  }
  header.append(element('b', sport === 'SOCCER' ? game.competition || 'Soccer' : sport + (redZone ? ' · RED ZONE' : '')), clockDetails);
  card.append(header);
  const teams = game.competitions[0].competitors;
  const possessionSide = footballLive ? game.competitions[0].possessionSide : undefined;
  const hasBall = team => (possessionSide === 'home' || possessionSide === 'away') && team.homeAway === possessionSide;
  for (const team of [...teams].sort((a, b) => Number(a.homeAway === 'home') - Number(b.homeAway === 'home'))) {
    const row = element('div', '', 'scoreboard-team');
    const tag = element('span', team.team?.abbreviation || (team.homeAway === 'home' ? 'HOME' : 'AWAY'), 'score-team-tag');
    tag.setAttribute('aria-hidden', 'true');
    const teamName = element('span', team.team?.displayName || team.team?.name || 'Team TBD', 'score-team-name');
    if (hasBall(team)) {
      const badge = element('span', '🏈');
      badge.setAttribute('aria-label', 'Has possession');
      Object.assign(badge.style, {
        display: 'inline-block', marginInlineStart: '.5em', padding: '.2em .4em',
        borderRadius: '4px', color: '#dfffad', background: '#263519',
        fontSize: '.66em', verticalAlign: 'middle', whiteSpace: 'nowrap',
      });
      teamName.append(badge);
    }
    row.append(tag, teamName);
    if (team.team?.logo) {
      const logo = element('img', '', 'score-team-logo');
      logo.alt = '';
      const logoSize = pageUrl.searchParams.get('view') === 'tablet' ? 40 : 34;
      logo.width = logoSize;
      logo.height = logoSize;
      logo.style.objectFit = 'contain';
      logo.hidden = true;
      logo.addEventListener('load', () => {
        tag.hidden = true;
        logo.hidden = false;
      }, { once: true });
      row.prepend(logo);
      logo.src = team.team.logo;
    }
    if (state !== 'pre' && /^\d+$/.test(String(team.score))) {
      const score = element('strong', String(team.score));
      if (increases.has(sport + ':' + game.id + ':' + team.homeAway)) score.classList.add('score-just-updated');
      row.append(score);
    }
    card.append(row);
  }
  const lastPlay = footballLive ? game.competitions[0].lastPlay : '';
  if (lastPlay) {
    const play = element('p');
    Object.assign(play.style, {
      margin: '0', padding: '8px 14px', borderTop: '1px solid #68758555',
      color: '#dce6ee', fontSize: 'clamp(12px, 1.5vh, 18px)', lineHeight: '1.35',
      overflowWrap: 'anywhere',
    });
    const description = element('span', 'Last play: ' + lastPlay);
    if (broadcast) Object.assign(description.style, {
      display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: '2',
      overflow: 'hidden', maxHeight: '2.7em',
    });
    play.append(description);
    card.append(play);
  }
  if (clickable && game.id != null) {
    const id = sport + ':' + game.id;
    const button = element('button');
    button.type = 'button';
    button.dataset.gameId = id;
    const names = teams.map(team => team.team?.displayName || team.team?.name || 'Team TBD');
    const possessionIndex = teams.findIndex(hasBall);
    button.setAttribute('aria-label', 'Open game: ' + names.join(' vs. ') + (possessionIndex >= 0 ? '. ' + names[possessionIndex] + ' has possession.' : ''));
    card.style.position = 'relative';
    Object.assign(button.style, {
      position: 'absolute', inset: '0', border: '0', background: 'transparent',
      cursor: 'pointer', outlineOffset: '-3px',
    });
    button.addEventListener('click', () => openGame(id, { sport, game, state }, increases));
    const hint = element('div', 'View game ↗');
    hint.setAttribute('aria-hidden', 'true');
    Object.assign(hint.style, {
      padding: '6px 14px', textAlign: 'right', color: '#baff19', fontSize: '12px',
    });
    const follow = element('button', following.has(id) ? 'Unfollow' : 'Follow', 'button small outline');
    follow.type = 'button';
    follow.dataset.followId = id;
    follow.setAttribute('aria-label', follow.textContent + ': ' + names.join(' vs. '));
    Object.assign(follow.style, {
      position: 'relative', zIndex: '1', minHeight: '44px', margin: '6px 0 8px 12px',
    });
    follow.addEventListener('click', () => {
      if (following.has(id)) following.delete(id);
      else following.set(id, centralDate(new Date(game.date)));
      saveFollowing();
      render();
      refresh();
    });
    hint.style.float = 'right';
    card.append(hint, button, follow);
  }
  return card;
}

function render() {
  const now = new Date();
  const today = centralDate(now);
  clock.dateTime = today;
  clock.textContent = displayDate.format(now);
  const searching = Boolean(searchTerms.length);
  const visibleLeagues = searching ? leagues : selectedLeagues;
  const games = new Map();
  const missing = new Set();
  const timestamps = [];
  for (const [key, feed] of feeds) {
    const [sport] = key.split(':');
    if (feed.failed) missing.add(sport);
    if (feed.updatedAt) timestamps.push(Date.parse(feed.updatedAt));
    for (const game of feed.events ?? []) {
      const date = new Date(game.date);
      if (!Number.isFinite(date.valueOf()) || !Array.isArray(game.competitions?.[0]?.competitors)) continue;
      const type = (game.status ?? game.competitions[0].status)?.type;
      const state = type?.state === 'in' ? 'in' : type?.completed ? 'post'
        : type?.name === 'STATUS_SCHEDULED' || (type?.state === 'pre' && !type.name) ? 'pre' : 'other';
      const id = sport + ':' + game.id;
      const onSlate = centralDate(date) === today || state === 'in';
      if ((!onSlate || !visibleLeagues.includes(sport)) && !following.has(id)) continue;
      const previous = games.get(id);
      if (!previous || Date.parse(feed.updatedAt) >= previous.updatedAt) {
        games.set(id, { sport, game, state, onSlate, updatedAt: Date.parse(feed.updatedAt) });
      }
    }
  }

  const increases = new Set();
  if (broadcast) {
    const currentScores = new Map();
    for (const [id, { game, state, updatedAt }] of games) {
      if (state !== 'in' && state !== 'pre') continue;
      for (const team of game.competitions[0].competitors) {
        if (team.homeAway !== 'home' && team.homeAway !== 'away') continue;
        const key = id + ':' + team.homeAway;
        const previous = previousScores.get(key);
        if (!/^\d+$/.test(String(team.score)) || (previous && updatedAt <= previous.updatedAt)) {
          if (previous) currentScores.set(key, previous);
          continue;
        }
        const score = Number(team.score);
        if (state === 'in' && previous && score > previous.score) increases.add(key);
        currentScores.set(key, { score, updatedAt });
      }
    }
    previousScores = currentScores;
  }
  const slate = [...games.values()].filter(({ sport, onSlate }) => onSlate && visibleLeagues.includes(sport));
  if (competitionSelect) {
    const names = [...new Set(slate.filter(({ sport }) => sport === 'SOCCER')
      .map(({ game }) => game.competition).concat(soccerCompetition).filter(Boolean))].sort();
    const current = [...competitionSelect.options].slice(1).map(option => option.value);
    if (JSON.stringify(current) !== JSON.stringify(names)) {
      competitionSelect.replaceChildren(new Option('All competitions', ''), ...names.map(name => new Option(name, name)));
      competitionSelect.value = soccerCompetition;
    }
  }
  const allGames = slate.filter(({ game }) => searching ? matchesTeamSearch(game, searchTerms)
    : !soccerCompetition || game.competition === soccerCompetition);
  const groups = sections.map(([state, label]) => ({
    state, label,
    matches: allGames.filter(game => game.state === state)
      .sort((a, b) => Date.parse(a.game.date) - Date.parse(b.game.date)),
  }));
  const noGamesToday = selectedSport && !allGames.length && !missing.size && timestamps.length;
  let visibleGroups = groups.filter(group => group.matches.length || group.state === 'in');
  if (broadcast) {
    const followMatches = [...following.keys()].map(id => games.get(id)).filter(Boolean);
    const slateMode = groups[0].matches.length ? 'live' : 'schedule';
    const mode = followingOnly ? 'following-only' : followMatches.length ? 'following:' + slateMode : slateMode;
    if (mode !== broadcastState) {
      broadcastState = mode;
      broadcastPage = 0;
    }
    const activeGroups = followingOnly ? [] : slateMode === 'live' ? [groups[0]] : groups.filter(group => group.matches.length);
    if (followMatches.length) activeGroups.unshift({ state: 'following', label: 'Following', matches: followMatches });
    const pages = activeGroups.flatMap(group =>
      Array.from({ length: Math.ceil(group.matches.length / gamesPerPage) }, (_, page) => ({
        ...group,
        matches: group.matches.slice(page * gamesPerPage, (page + 1) * gamesPerPage),
      })));
    broadcastPageCount = Math.max(1, pages.length);
    broadcastPage %= broadcastPageCount;
    const emptyFollowing = { state: 'following', label: 'Following', matches: [] };
    visibleGroups = [pages[broadcastPage] ?? (followingOnly ? emptyFollowing : groups[0])];
  }
  const fragment = document.createDocumentFragment();
  if (!broadcast && !searching && following.size) {
    const section = element('section', '', 'scoreboard-group');
    const heading = element('h2', 'Following');
    heading.style.flex = '1';
    heading.style.margin = '0';
    const clear = element('button', 'Clear favorites', 'button small outline');
    clear.type = 'button';
    clear.style.minHeight = '44px';
    clear.addEventListener('click', () => {
      following.clear();
      saveFollowing();
      render();
      controls.querySelector('nav [aria-current="page"]')?.focus({ preventScroll: true });
      refresh();
    });
    const header = element('div');
    Object.assign(header.style, {
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', marginBottom: '12px',
    });
    const tvUrl = new URL(pageUrl);
    tvUrl.searchParams.set('view', 'broadcast');
    tvUrl.searchParams.set('following', '1');
    if (tablet) tvUrl.searchParams.set('return', 'tablet');
    const tvLink = element('a', 'Following-only TV', 'button small outline');
    tvLink.style.minHeight = '44px';
    tvLink.href = tvUrl.href;
    const copyTv = element('button', 'Copy TV link', 'button small outline');
    copyTv.type = 'button';
    copyTv.style.minHeight = '44px';
    copyTv.addEventListener('click', async () => {
      try {
        const tvGames = [...following].filter(([id]) => !id.startsWith('SOCCER:'));
        if (!tvGames.length) throw new Error('Follow a game from another sport to share a TV link.');
        if (tvGames.length > 100) throw new Error('Follow up to 100 games to share a TV link.');
        const venueName = document.querySelector('#score-venue-heading:not([hidden])')?.textContent;
        const venueImage = document.querySelector('#score-venue-logo:not([hidden])');
        const link = await makeFollowingTvLink(tvGames, venueName, venueImage);
        try {
          await navigator.clipboard.writeText(link);
          if (copyTv.isConnected) copyTv.textContent = 'TV link copied';
        } catch {
          window.prompt('Copy this TV link', link);
        }
      } catch (error) {
        window.alert(error.message);
      }
    });
    header.append(heading, tvLink, copyTv, clear);
    section.append(header);
    const list = element('ul', '', 'scoreboard-grid');
    for (const id of following.keys()) {
      const match = games.get(id);
      if (match) {
        list.append(gameCard(match.sport, match.game, match.state, increases));
      } else {
        const item = element('li', 'Waiting for followed game scores. ', 'scoreboard-game');
        const remove = element('button', 'Unfollow', 'button small outline');
        remove.type = 'button';
        remove.dataset.followId = id;
        remove.addEventListener('click', () => {
          following.delete(id);
          saveFollowing();
          render();
        });
        item.append(remove);
        list.append(item);
      }
    }
    section.append(list);
    fragment.append(section);
  }
  if (searching) {
    const heading = element('p', 'Search results across all sports', 'scoreboard-meta');
    fragment.append(heading);
    visibleGroups = visibleGroups.filter(group => group.matches.length);
    if (!visibleGroups.length) {
      const checkedLeagues = new Set([...feeds.keys()].map(key => key.split(':')[0]));
      const message = checkedLeagues.size < leagues.length ? 'Checking scores across sports…'
        : 'No matching games on the available slate.';
      fragment.append(element('p', message));
    }
  }
  for (const { state, label, matches } of visibleGroups) {
    const section = element('section', '', 'scoreboard-group');
    const pageLabel = broadcast && broadcastPageCount > 1 ? ' · ' + (broadcastPage + 1) + ' / ' + broadcastPageCount : '';
    section.append(element('h2', label + pageLabel));
    if (matches.length) {
      const list = element('ul', '', 'scoreboard-grid');
      for (const match of matches) list.append(gameCard(match.sport, match.game, match.state, increases));
      section.append(list);
    } else {
      const emptyMessage = followingOnly
        ? (following.size ? 'Waiting for followed game scores.' : 'Follow games on Live Scores to see them here.')
        : (missing.size ? 'No live games in the available scores.' : noGamesToday ? 'No games scheduled today.' : 'No games live right now.');
      section.append(element('p', emptyMessage));
    }
    fragment.append(section);
  }
  const selectedCardId = document.activeElement?.dataset.gameId;
  const selectedFollowId = document.activeElement?.dataset.followId;
  board.replaceChildren(fragment);
  if (selectedCardId) {
    [...board.querySelectorAll('[data-game-id]')]
      .find(button => button.dataset.gameId === selectedCardId)?.focus({ preventScroll: true });
  }
  if (selectedFollowId) {
    const replacement = [...board.querySelectorAll('[data-follow-id]')]
      .find(button => button.dataset.followId === selectedFollowId);
    (replacement ?? controls.querySelector('nav a'))?.focus({ preventScroll: true });
  }
  if (gameDialog?.open) showGame(games.get(focusedGameId), increases);
  updateScoreStatus(status, feeds, now.valueOf());
}

async function refresh() {
  if (refreshing || document.hidden) return;
  refreshing = true;
  const searching = Boolean(searchTerms.length);
  try {
    const now = new Date();
    const centralDay = centralDate(now);
    const midnight = Date.parse(centralDay + 'T00:00:00Z');
    const dateKeys = [centralDay];
    const hour = Number(hourFormat.format(now));
    if (hour < 6) dateKeys.unshift(new Date(midnight - 86400000).toISOString().slice(0, 10));
    if (hour >= 23) dateKeys.push(new Date(midnight + 86400000).toISOString().slice(0, 10));
    const requested = new Set((searching ? leagues : selectedLeagues).flatMap(sport => dateKeys.map(date => sport + ':' + date)));
    for (const [id, date] of following) requested.add(id.split(':')[0] + ':' + date);
    const keys = [...requested].map(key => key.split(':'));
    await Promise.all(keys.map(async ([sport, date]) => {
      const key = sport + ':' + date;
      try {
        const response = await fetch('/api/scores?' + new URLSearchParams({ sport, date, coverage: 'full' }), { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error('Scores unavailable');
        const data = await response.json();
        if (!Array.isArray(data.events) || !Number.isFinite(Date.parse(data.updatedAt))) throw new Error('Invalid response');
        feeds.set(key, data);
      } catch {
        feeds.set(key, { ...feeds.get(key), failed: true });
      }
    }));
    const current = new Set(keys.map(parts => parts.join(':')));
    for (const key of feeds.keys()) if (!current.has(key)) feeds.delete(key);
    render();
  } finally {
    refreshing = false;
    if (!searching && searchTerms.length) refresh();
  }
}

function startTicker(selector, endpoint, upcomingOnly = false) {
  const ticker = document.querySelector(selector);
  if (!ticker) return;
  const track = ticker.querySelector('.score-headlines-track');
  const button = ticker.querySelector('button');
  let previous = '';
  let lastSuccess = 0;

  button.addEventListener('click', () => {
    const paused = ticker.classList.toggle('is-paused');
    button.setAttribute('aria-pressed', String(paused));
    button.textContent = paused ? 'Resume' : 'Pause';
  });

  function renderItems(headlines) {
    const incoming = JSON.stringify(headlines);
    if (incoming === previous) {
      ticker.hidden = !headlines.length;
      return;
    }
    previous = incoming;
    ticker.hidden = !headlines.length;
    if (!headlines.length) {
      track.replaceChildren();
      return;
    }
    const strip = element('ul', '', 'score-headlines-strip');
    let characters = 0;
    for (const { headline, league } of headlines) {
      const item = element('li');
      item.append(element('b', league), document.createTextNode(headline));
      strip.append(item);
      characters += headline.length + league.length + 8;
    }
    if (headlines.length === 1) {
      track.replaceChildren(strip);
    } else {
      const copy = strip.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      track.replaceChildren(strip, copy);
      track.style.setProperty('--headlines-duration', Math.max(24, characters / 14) + 's');
    }
  }

  let items = [];
  let expiryTimer;
  function renderUpcoming() {
    clearTimeout(expiryTimer);
    items = items.filter(item => item.startsAt > Date.now());
    renderItems(items);
    if (items.length) {
      const nextStart = Math.min(...items.map(item => item.startsAt));
      expiryTimer = setTimeout(renderUpcoming, Math.max(1, nextStart - Date.now()));
    }
  }

  async function refreshItems() {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Ticker data unavailable');
      const { headlines } = await response.json();
      if (!Array.isArray(headlines)) throw new Error('Invalid ticker data');
      lastSuccess = Date.now();
      items = headlines.filter(({ league }) => String(league).trim().toUpperCase() !== 'SOCCER');
      if (upcomingOnly) renderUpcoming();
      else renderItems(items);
    } catch {
      if (upcomingOnly) {
        items = [];
        renderUpcoming();
      } else if (Date.now() - lastSuccess > 30 * 60 * 1000) ticker.hidden = true;
    }
  }

  refreshItems();
  setInterval(refreshItems, upcomingOnly ? 2 * 60 * 1000 : 5 * 60 * 1000);
}

refresh();
setInterval(refresh, 10000);
if (broadcast) {
  startTicker('#score-headlines', '/api/headlines');
  startTicker('#score-player-props', '/api/player-props', true);
  setInterval(() => {
    if (document.hidden || broadcastPageCount < 2) return;
    broadcastPage = (broadcastPage + 1) % broadcastPageCount;
    render();
  }, 12000);
}
document.addEventListener('visibilitychange', refresh);
window.addEventListener('offline', render);
window.addEventListener('online', refresh);
