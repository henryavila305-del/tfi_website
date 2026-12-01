import { summary, validProfit } from './tracker-reporting.mjs';

const status = document.querySelector('#tracker-status');
const login = document.querySelector('#tracker-login');
const accountHelp = document.querySelector('#tracker-account-help');
let freeAccounts = false;
const account = document.querySelector('#tracker-account');
const entry = document.querySelector('#tracker-entry');
const list = document.querySelector('#tracker-bets');
const query = new URLSearchParams(location.search);
const gameId = query.get('gameId'), date = query.get('date');
const local = location.hostname === '127.0.0.1';
let token = '';
let revision = 0;
let requestId;
let loadVersion = 0;
const metricIds = ['#tracker-record', '#tracker-net', '#tracker-roi'];
const empty = document.querySelector('#tracker-empty');
const search = document.querySelector('#tracker-search');
const gradeFilter = document.querySelector('#tracker-grade-filter');
const performanceRange = document.querySelector('#tracker-performance-range');
let accountBets = [];

const centralDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
});

function betsInRange(bets, days, now = new Date()) {
  if (!days) return bets;
  const parts = centralDate.formatToParts(now);
  const part = type => Number(parts.find(p => p.type === type).value);
  const today = new Date(Date.UTC(part('year'), part('month') - 1, part('day')));
  const end = today.toISOString().slice(0, 10);
  today.setUTCDate(today.getUTCDate() - days + 1);
  const start = today.toISOString().slice(0, 10);
  return bets.filter(bet => bet.date >= start && bet.date <= end);
}

function filterBets(bets, query, grade) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return bets.filter(bet => {
    const text = [bet.selection, bet.market, bet.date].join(' ').toLowerCase();
    return (!grade || bet.status === grade) && terms.every(term => text.includes(term));
  });
}

function performanceByMarket(bets) {
  return ['Moneyline', 'Spread', 'Total', 'Player prop'].map(market => ({
    market, ...summary(bets.filter(bet => bet.market === market)),
  }));
}

function renderMarkets(bets) {
  const rows = document.createDocumentFragment();
  for (const { market, wins, losses, pushes, net, roi } of performanceByMarket(bets)) {
    const row = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = market;
    row.append(label);
    for (const value of [wins + '–' + losses + '–' + pushes, net.toFixed(2) + 'u', roi === null ? '—' : roi.toFixed(2) + '%']) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    rows.append(row);
  }
  document.querySelector('#tracker-market-results').replaceChildren(rows);
}

function profitByDate(bets) {
  const daily = new Map();
  for (const bet of bets) {
    const profit = validProfit(bet);
    if (profit !== null) daily.set(bet.date, (daily.get(bet.date) || 0) + profit);
  }
  let total = 0;
  return [...daily].sort(([a], [b]) => a.localeCompare(b))
    .map(([date, profit]) => ({ date, total: total += profit }));
}

function renderProfitChart(bets) {
  const points = profitByDate(bets);
  const chart = document.querySelector('#tracker-profit-chart');
  chart.replaceChildren();
  if (!points.length) {
    const message = document.createElement('p');
    message.textContent = 'No settled bets in this date range.';
    chart.append(message);
    return;
  }
  const figure = document.createElement('figure');
  const caption = document.createElement('figcaption');
  const svg = (tag, attributes) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };
  const final = points.at(-1).total;
  const plot = svg('svg', { viewBox: '0 0 640 180', role: 'img',
    'aria-label': 'Cumulative net profit by game date, ending at ' + final.toFixed(2) + ' units' });
  const low = Math.min(0, ...points.map(point => point.total));
  const high = Math.max(0, ...points.map(point => point.total));
  const y = value => high === low ? 90 : 164 - ((value - low) / (high - low)) * 148;
  const start = Date.parse(points[0].date);
  const duration = Date.parse(points.at(-1).date) - start;
  const coords = points.map(point => [duration ? 12 + 616 * (Date.parse(point.date) - start) / duration : 320, y(point.total)]);
  plot.append(svg('line', { x1: 12, x2: 628, y1: y(0), y2: y(0), stroke: '#62745e', 'stroke-dasharray': '5 5' }));
  if (coords.length > 1) plot.append(svg('polyline', { points: coords.map(pair => pair.join(',')).join(' '), fill: 'none', stroke: '#c0ff59', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
  const [cx, cy] = coords.at(-1);
  plot.append(svg('circle', { cx, cy, r: 5, fill: '#c0ff59' }));
  const dates = document.createElement('span');
  dates.textContent = points.length === 1 ? points[0].date : points[0].date + ' to ' + points.at(-1).date;
  const amount = document.createElement('strong');
  amount.textContent = final.toFixed(2) + 'u net';
  caption.append(dates, amount);
  figure.append(plot, caption);
  chart.append(figure);
}

async function request({ path = '', method = 'GET', data, action } = {}) {
  const response = await fetch((local ? '/api/tracker-beta' + path : '/api/tracker-staging') +
    (action ? '?action=' + action : !local && path === '/export' ? '?action=export' : ''), {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = Error(data.error || 'The tracker request failed. Try again.');
    error.status = response.status;
    throw error;
  }
  return path === '/export' ? response.blob() : response.json();
}

async function loadBets() {
  const current = revision;
  const version = ++loadVersion;
  const { bets } = await request();
  if (current !== revision || version !== loadVersion) return;
  account.hidden = false;
  login.hidden = true;
  if (accountHelp) {
    accountHelp.hidden = true;
    accountHelp.querySelectorAll('form').forEach(form => form.reset());
  }
  accountBets = bets.sort((a, b) => b.date.localeCompare(a.date));
  renderBets();
  renderPerformance();
}

function renderPerformance() {
  const bets = betsInRange(accountBets, Number(performanceRange?.value));
  const { net, roi, wins, losses, pushes } = summary(bets);
  const metrics = [wins + '–' + losses + '–' + pushes, net.toFixed(2) + 'u', roi === null ? '—' : roi.toFixed(2) + '%'];
  metricIds.forEach((id, index) => { document.querySelector(id).textContent = metrics[index]; });
  renderProfitChart(bets);
  renderMarkets(bets);
}

function renderBets() {
  const visible = filterBets(accountBets, search.value, gradeFilter.value);
  empty.hidden = visible.length > 0;
  empty.textContent = accountBets.length ? 'No bets match these filters.' : 'No bets logged yet.';
  list.replaceChildren(...visible.map(bet => {
    const item = document.createElement('li');
    const label = document.createElement('label');
    label.textContent = bet.date + ' · ' + bet.market + ' · ' + bet.selection + ' · ' + bet.odds + ' · ' + bet.units + 'u ';
    const select = document.createElement('select');
    for (const grade of ['pending', 'win', 'loss', 'push']) select.add(new Option(grade, grade));
    select.value = bet.status;
    select.addEventListener('change', async () => {
      select.disabled = true;
      const current = revision;
      await run(async () => {
        await request({ method: 'PATCH', data: { id: bet.id, status: select.value } });
        if (current === revision) await loadBets();
      });
      if (select.isConnected) { select.value = bet.status; select.disabled = false; }
    });
    label.append(select);
    item.append(label);
    const template = document.querySelector('#tracker-edit-template');
    if (template) item.append(...betEditor(template, bet));
    return item;
  }));
}

function betEditor(template, bet) {
  const form = template.content.firstElementChild.cloneNode(true);
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'button small outline';
  edit.textContent = 'Edit bet';
  edit.setAttribute('aria-label', 'Edit bet: ' + bet.selection);
  edit.setAttribute('aria-expanded', 'false');
  const feedback = form.querySelector('[role="status"]');
  edit.addEventListener('click', () => {
    for (const field of ['date', 'market', 'selection', 'odds', 'units']) {
      form.elements[field].value = bet[field];
    }
    feedback.textContent = '';
    form.hidden = false;
    edit.setAttribute('aria-expanded', 'true');
    form.elements.selection.focus();
  });
  form.querySelector('[data-cancel]').addEventListener('click', () => {
    form.hidden = true;
    edit.setAttribute('aria-expanded', 'false');
    edit.focus();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    feedback.textContent = '';
    const current = revision;
    const data = Object.fromEntries(new FormData(form));
    try {
      await request({ method: 'PATCH', action: 'edit', data: {
        ...data, id: bet.id, odds: Number(data.odds), units: Number(data.units),
      } });
      if (current !== revision) return;
      await loadBets();
      if (current === revision) {
        status.textContent = 'Bet corrections saved.';
        search.focus();
      }
    } catch (error) {
      if (current !== revision) return;
      if (error.status === 401 || error.status === 403) clearAccount('Sign in again to open your tracker.');
      else feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  return [edit, form];
}

function clearAccount(message) {
  revision++;
  token = '';
  requestId = undefined;
  accountBets = [];
  document.querySelector('#tracker-profit-chart').replaceChildren();
  document.querySelector('#tracker-market-results').replaceChildren();
  search.value = '';
  gradeFilter.value = '';
  if (performanceRange) performanceRange.value = '0';
  list.replaceChildren();
  metricIds.forEach(id => { document.querySelector(id).textContent = ''; });
  empty.hidden = true;
  entry.reset();
  account.hidden = true;
  login.hidden = false;
  if (accountHelp) accountHelp.hidden = !freeAccounts;
  status.textContent = message;
}

async function run(action) {
  const current = revision;
  status.textContent = '';
  try { await action(); } catch (error) {
    if (current !== revision) return;
    if (error.status === 401 || error.status === 403) clearAccount('Sign in again to open your tracker.');
    else status.textContent = error.message;
  }
}

async function stagingAvailable() {
  try {
    return (await fetch('/api/tracker-staging', { cache: 'no-store' })).status === 401;
  } catch {
    return false;
  }
}

if (local || await stagingAvailable()) {
  if (!local && accountHelp) {
    try {
      const response = await fetch('/api/tracker-staging?action=capabilities', { cache: 'no-store' });
      freeAccounts = response.ok && (await response.json()).freeAccounts === true;
    } catch {
      freeAccounts = false;
    }
    accountHelp.hidden = !freeAccounts;
    if (freeAccounts) {
      for (const field of ['email', 'password']) {
        login.elements[field].labels[0].firstChild.textContent = field === 'email' ? 'Email ' : 'Password ';
      }
      accountHelp.addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.target;
        const button = event.submitter;
        const feedback = form.querySelector('[role="status"]');
        const action = form.dataset.action;
        const data = Object.fromEntries(new FormData(form));
        button.disabled = true;
        feedback.textContent = '';
        try {
          const response = await fetch('/api/tracker-staging?action=' + action, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
          });
          const result = await response.json();
          if (!response.ok) throw Error(result.error || 'Try again.');
          const next = form.nextElementSibling;
          if (next?.tagName === 'FORM') {
            next.elements.email.value = data.email;
            next.elements.token.focus();
          } else {
            login.elements.email.value = data.email;
            login.elements.password.focus();
          }
          feedback.textContent = action === 'confirm' ? 'Email verified. You can now sign in.'
            : action === 'reset' ? 'Password changed. Sign in with your new password.'
            : 'If this email can receive an account code, check your inbox.';
          form.reset();
        } catch (error) {
          feedback.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      });
    }
  }
  document.querySelector('#tracker-local-fields').hidden = !local;
  document.querySelector('#tracker-hosted-fields').hidden = local;
  login.elements.token.required = local;
  login.elements.email.required = !local;
  login.elements.password.required = !local;
  search.addEventListener('input', renderBets);
  gradeFilter.addEventListener('change', renderBets);
  performanceRange?.addEventListener('change', renderPerformance);
  login.hidden = false;
  status.textContent = local ? 'Enter a test access key from the local preview server.' : freeAccounts ? 'Sign in or create a free account.' : 'Sign in with your staging test account.';
  entry.hidden = !/^\d{1,12}$/.test(gameId ?? '') || !date;
  document.querySelector('#tracker-no-match').hidden = !entry.hidden;
  document.querySelector('#tracker-matchup').textContent = (query.get('matchup') || 'NFL game ' + gameId).slice(0, 160);
  login.addEventListener('submit', async event => {
    event.preventDefault();
    revision++;
    const current = revision;
    const submit = event.submitter;
    submit.disabled = true;
    const fields = new FormData(login);
    login.reset();
    await run(async () => {
      if (local) token = fields.get('token').trim();
      else {
        const response = await fetch('/api/tracker-staging?action=login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: fields.get('email'), password: fields.get('password') }),
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        if (current !== revision) return;
        token = data.token;
      }
      await loadBets();
    });
    submit.disabled = false;
  });
  document.querySelector('#tracker-signout').addEventListener('click', () => {
    clearAccount('Signed out.');
    (local ? login.elements.token : login.elements.email).focus();
  });
  entry.addEventListener('input', () => { requestId = undefined; });
  entry.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    const current = revision;
    const data = Object.fromEntries(new FormData(entry));
    data.odds = Number(data.odds);
    data.units = Number(data.units);
    await run(async () => {
      await request({ method: 'POST', data: { ...data, gameId, date, requestId: requestId ??= crypto.randomUUID() } });
      if (current !== revision) return;
      requestId = undefined;
      entry.reset();
      await loadBets();
    });
    submit.disabled = false;
  });
  document.querySelector('#tracker-export').addEventListener('click', () => run(async () => {
    const current = revision;
    const file = await request({ path: '/export' });
    if (current !== revision) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tfi-bets.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }));
} else {
  status.textContent = 'Hosted tracker test access is closed.';
}
