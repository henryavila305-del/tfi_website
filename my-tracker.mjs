const status = document.querySelector('#tracker-status');
const login = document.querySelector('#tracker-login');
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
let accountBets = [];

function filterBets(bets, query, grade) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return bets.filter(bet => {
    const text = [bet.selection, bet.market, bet.date].join(' ').toLowerCase();
    return (!grade || bet.status === grade) && terms.every(term => text.includes(term));
  });
}

async function request({ path = '', method = 'GET', data } = {}) {
  const response = await fetch(local ? '/api/tracker-beta' + path : '/api/tracker-staging' + (path === '/export' ? '?action=export' : ''), {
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
  const { bets, performance } = await request();
  if (current !== revision || version !== loadVersion) return;
  account.hidden = false;
  login.hidden = true;
  const { net, roi, wins, losses, pushes } = performance;
  const metrics = [wins + '–' + losses + '–' + pushes, net.toFixed(2) + 'u', roi === null ? '—' : roi.toFixed(2) + '%'];
  metricIds.forEach((id, index) => { document.querySelector(id).textContent = metrics[index]; });
  accountBets = bets.sort((a, b) => b.date.localeCompare(a.date));
  renderBets();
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
    return item;
  }));
}

function clearAccount(message) {
  revision++;
  token = '';
  requestId = undefined;
  accountBets = [];
  search.value = '';
  gradeFilter.value = '';
  list.replaceChildren();
  metricIds.forEach(id => { document.querySelector(id).textContent = ''; });
  empty.hidden = true;
  entry.reset();
  account.hidden = true;
  login.hidden = false;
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
  document.querySelector('#tracker-local-fields').hidden = !local;
  document.querySelector('#tracker-hosted-fields').hidden = local;
  login.elements.token.required = local;
  login.elements.email.required = !local;
  login.elements.password.required = !local;
  search.addEventListener('input', renderBets);
  gradeFilter.addEventListener('change', renderBets);
  login.hidden = false;
  status.textContent = local ? 'Enter a test access key from the local preview server.' : 'Sign in with your staging test account.';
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
