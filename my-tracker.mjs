const status = document.querySelector('#tracker-status');
const login = document.querySelector('#tracker-login');
const account = document.querySelector('#tracker-account');
const entry = document.querySelector('#tracker-entry');
const list = document.querySelector('#tracker-bets');
const query = new URLSearchParams(location.search);
const gameId = query.get('gameId'), date = query.get('date');
let token = '';
let revision = 0;
let requestId;

async function request({ path = '', method = 'GET', data } = {}) {
  const response = await fetch('/api/tracker-beta' + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
  });
  if (!response.ok) throw Error((await response.json()).error);
  return path === '/export' ? response.blob() : response.json();
}

async function loadBets() {
  const current = revision;
  const { owner, bets, performance } = await request();
  if (current !== revision) return;
  account.hidden = false;
  login.hidden = true;
  const { net, roi, wins, losses, pushes } = performance;
  document.querySelector('#tracker-report').textContent = owner + ' · ' + wins + '–' + losses + '–' + pushes +
    ' · Net ' + net.toFixed(2) + 'u · ROI ' + (roi === null ? '—' : roi.toFixed(2) + '%');
  list.replaceChildren(...bets.map(bet => {
    const item = document.createElement('li');
    const label = document.createElement('label');
    label.textContent = bet.date + ' · ' + bet.market + ' · ' + bet.selection + ' · ' + bet.odds + ' · ' + bet.units + 'u ';
    const select = document.createElement('select');
    for (const grade of ['pending', 'win', 'loss', 'push']) select.add(new Option(grade, grade));
    select.value = bet.status;
    select.addEventListener('change', async () => {
      select.disabled = true;
      await run(async () => {
        await request({ method: 'PATCH', data: { id: bet.id, status: select.value } });
        await loadBets();
      });
      if (select.isConnected) { select.value = bet.status; select.disabled = false; }
    });
    label.append(select);
    item.append(label);
    return item;
  }));
}

async function run(action) {
  const current = revision;
  status.textContent = '';
  try { await action(); } catch (error) { if (current === revision) status.textContent = error.message; }
}

if (location.hostname === '127.0.0.1') {
  login.hidden = false;
  status.textContent = 'Enter a test access key from the local preview server.';
  entry.hidden = !/^\d{1,12}$/.test(gameId ?? '') || !date;
  document.querySelector('#tracker-no-match').hidden = !entry.hidden;
  document.querySelector('#tracker-matchup').textContent = (query.get('matchup') || 'NFL game ' + gameId).slice(0, 160);
  login.addEventListener('submit', async event => {
    event.preventDefault();
    revision++;
    token = new FormData(login).get('token').trim();
    login.reset();
    await run(loadBets);
  });
  document.querySelector('#tracker-signout').addEventListener('click', () => {
    revision++;
    token = '';
    requestId = undefined;
    list.replaceChildren();
    document.querySelector('#tracker-report').textContent = '';
    entry.reset();
    account.hidden = true;
    login.hidden = false;
    status.textContent = 'Tracker closed.';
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
}
