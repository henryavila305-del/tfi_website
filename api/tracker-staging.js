import { summary, csvText } from '../tracker-reporting.mjs';

const supportedMarkets = new Set(['Moneyline', 'Spread', 'Total', 'Player prop']);
const grades = new Set(['pending', 'win', 'loss', 'push']);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fields = 'id,game_id,game_date,market,selection,odds,units,status';
const unpack = ({ game_id, game_date, ...row }) => ({ ...row, gameId: game_id, date: game_date });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (code, body) => res.status(code).json(body);
  const { VERCEL_ENV, VERCEL_GIT_COMMIT_REF } = process.env;
  // This publishable key is scoped to the isolated staging project.
  const reviewBranch = VERCEL_ENV === 'preview' && VERCEL_GIT_COMMIT_REF === 'feature/unified-tfi-phase-3';
  const ref = process.env.TFI_STAGING_SUPABASE_REF || (reviewBranch ? 'jvdalcujfbdqydyotdfo' : '');
  const key = process.env.TFI_STAGING_SUPABASE_KEY || (reviewBranch ? 'sb_publishable_BCvnwOOpgToynuGmpyYO_g_D-M2xN-R' : '');
  if (VERCEL_ENV !== 'preview' || !/^[a-z]{20}$/.test(ref || '') ||
      ['tksgilnmlhkcxgawdlzu', 'tvpxojxcysnxievxqzmx'].includes(ref) || !key?.startsWith('sb_publishable_')) {
    return send(503, { error: 'Hosted tracker test access is closed.' });
  }
  const origin = 'https://' + ref + '.supabase.co';
  const request = async (path, { token, method = 'GET', body, prefer } = {}) => {
    const response = await fetch(origin + path, {
      method,
      headers: { apikey: key, ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    return [response.status, await response.json()];
  };
  const body = req.body;
  try {
    if (req.method === 'POST' && req.query.action === 'login') {
      if (typeof body?.email !== 'string' || body.email.length > 254 ||
          typeof body.password !== 'string' || body.password.length > 256) return send(400, { error: 'Invalid credentials.' });
      const [code, data] = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: body.email, password: body.password } });
      if (code !== 200) return send(401, { error: 'Test sign-in failed.' });
      if (data.user?.app_metadata?.tfi_tracker_staging !== true) return send(403, { error: 'Test access required.' });
      return send(200, { token: data.access_token });
    }
    const token = /^Bearer ([\w.-]+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return send(401, { error: 'Sign in to access your tracker.' });
    const [authCode, user] = await request('/auth/v1/user', { token });
    if (authCode !== 200) return send(401, { error: 'Sign in to access your tracker.' });
    if (user.app_metadata?.tfi_tracker_staging !== true) return send(403, { error: 'Test access required.' });
    const table = '/rest/v1/tracker_beta_bets';
    const scoped = 'owner_id=eq.' + encodeURIComponent(user.id) + '&select=' + fields;
    if (req.method === 'GET') {
      const bets = [];
      for (let offset = 0; ; offset += 250) {
        const [code, rows] = await request(table + '?' + scoped + '&order=id&limit=250&offset=' + offset, { token });
        if (code !== 200 || !Array.isArray(rows)) throw Error('Read failed');
        bets.push(...rows.map(unpack));
        if (rows.length < 250) break;
      }
      if (req.query.action === 'export') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        return res.status(200).send(csvText(['Matchup ID','Date CT','Market','Selection','Odds','Units','Grade'],
          bets.map(b => [b.gameId,b.date,b.market,b.selection,b.odds,b.units,b.status])));
      }
      return send(200, { owner: 'Staging tester', bets, performance: summary(bets) });
    }
    if (req.method === 'PATCH') {
      if (typeof body?.id !== 'string' || !uuid.test(body.id) || !grades.has(body.status)) return send(400, { error: 'Invalid grade.' });
      const [code, rows] = await request(table + '?' + scoped + '&id=eq.' + body.id,
        { token, method: 'PATCH', body: { status: body.status }, prefer: 'return=representation' });
      if (code !== 200) throw Error('Grade failed');
      return rows.length ? send(200, unpack(rows[0])) : send(404, { error: 'Bet not found.' });
    }
    if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
    const { gameId, date, market, odds, units, requestId } = body ?? {};
    const selection = typeof body?.selection === 'string' ? body.selection.trim() : '';
    if (typeof gameId !== 'string' || !/^\d{1,12}$/.test(gameId) || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
        !(new Date(date + 'T00:00:00Z').toJSON() ?? '').startsWith(date) || !supportedMarkets.has(market) ||
        !selection || selection.length > 120 || !Number.isInteger(odds) || Math.abs(odds) < 100 ||
        Math.abs(odds) > 100000 || !Number.isFinite(units) || units <= 0 || units > 10000 ||
        typeof requestId !== 'string' || !uuid.test(requestId)) return send(400, { error: 'Invalid bet.' });
    const row = { request_id: requestId, game_id: gameId, game_date: date, market, selection, odds, units };
    const [code, created] = await request(table + '?select=' + fields, { token, method: 'POST', body: row, prefer: 'return=representation' });
    if (code === 201) return send(201, unpack(created[0]));
    if (code !== 409) throw Error('Insert failed');
    const [readCode, existing] = await request(table + '?' + scoped + '&request_id=eq.' + requestId, { token });
    if (readCode !== 200) throw Error('Retry lookup failed');
    const match = existing[0];
    const same = match && Object.entries(row).every(([field, value]) => field === 'request_id' || match[field] === value);
    return same ? send(200, unpack(match)) : send(409, { error: 'This submission ID is already in use.' });
  } catch {
    return send(503, { error: 'Tracker staging is temporarily unavailable.' });
  }
}
