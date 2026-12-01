import { summary, csvText, betDetails } from '../tracker-reporting.mjs';

const grades = new Set(['pending', 'win', 'loss', 'push']);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fields = 'id,game_id,game_date,market,selection,odds,units,status';
const unpack = ({ game_id, game_date, ...row }) => ({ ...row, gameId: game_id, date: game_date });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const send = (code, body) => res.status(code).json(body);
  const { VERCEL_ENV, VERCEL_GIT_COMMIT_REF } = process.env;
  // This publishable key is scoped to the isolated staging project.
  const reviewBranch = VERCEL_ENV === 'preview' && ['feature/unified-tfi-phase-3', 'feature/tracker-free-accounts'].includes(VERCEL_GIT_COMMIT_REF);
  const ref = process.env.TFI_STAGING_SUPABASE_REF || (reviewBranch ? 'jvdalcujfbdqydyotdfo' : '');
  const key = process.env.TFI_STAGING_SUPABASE_KEY || (reviewBranch ? 'sb_publishable_BCvnwOOpgToynuGmpyYO_g_D-M2xN-R' : '');
  if (VERCEL_ENV !== 'preview' || !/^[a-z]{20}$/.test(ref || '') ||
      ['tksgilnmlhkcxgawdlzu', 'tvpxojxcysnxievxqzmx'].includes(ref) || !key?.startsWith('sb_publishable_')) {
    return send(503, { error: 'Hosted tracker test access is closed.' });
  }
  const freeAccounts = process.env.TFI_STAGING_FREE_ACCOUNTS === 'true';
  const allowed = user => user?.app_metadata?.tfi_tracker_staging === true ||
    (freeAccounts && user?.app_metadata?.provider === 'email' && !!user.email_confirmed_at && !user.is_anonymous);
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
    const action = req.query.action;
    if (req.method === 'GET' && action === 'capabilities') return send(200, { freeAccounts });
    if (req.method === 'POST' && ['signup', 'confirm', 'recover', 'reset'].includes(action)) {
      if (!freeAccounts) return send(404, { error: 'Account registration is closed in this preview.' });
      const email = typeof body?.email === 'string' ? body.email.trim() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return send(400, { error: 'Enter a valid email address.' });
      }
      if (['signup', 'reset'].includes(action) &&
          (typeof body.password !== 'string' || body.password.length < 12 ||
            Buffer.byteLength(body.password, 'utf8') > 72)) {
        return send(400, { error: 'Use a password between 12 characters and 72 bytes.' });
      }
      if (action === 'signup' || action === 'recover') {
        const payload = action === 'signup' ? { email, password: body.password } : { email };
        const [code] = await request('/auth/v1/' + action, { method: 'POST', body: payload });
        if (code === 429) return send(429, { error: 'Too many email requests. Try again later.' });
        if (code >= 500) return send(503, { error: 'Email delivery is temporarily unavailable.' });
        // Keep the response the same for existing and unknown email addresses.
        return send(200, { ok: true });
      }
      if (typeof body.token !== 'string' || !/^\d{6,10}$/.test(body.token)) {
        return send(400, { error: 'Enter the code from your email.' });
      }
      const [code, data] = await request('/auth/v1/verify', {
        method: 'POST', body: { type: action === 'confirm' ? 'signup' : 'recovery', email, token: body.token },
      });
      if (code !== 200 || !data.access_token) return send(400, { error: 'That code is invalid or expired.' });
      if (action === 'reset') {
        const [updated] = await request('/auth/v1/user', {
          method: 'PUT', token: data.access_token, body: { password: body.password },
        });
        if (updated !== 200) return send(400, { error: 'Password update failed. Request a new reset code and try a different password.' });
      }
      return send(200, { ok: true });
    }
    if (req.method === 'POST' && req.query.action === 'login') {
      if (typeof body?.email !== 'string' || body.email.length > 254 ||
          typeof body.password !== 'string' || body.password.length > 256) return send(400, { error: 'Invalid credentials.' });
      const [code, data] = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: body.email, password: body.password } });
      if (code !== 200) return send(401, { error: 'Sign-in failed. Check your email and password.' });
      if (!allowed(data.user)) return send(403, { error: 'This account cannot access the tracker.' });
      return send(200, { token: data.access_token });
    }
    const token = /^Bearer ([\w.-]+)$/.exec(req.headers.authorization || '')?.[1];
    if (!token) return send(401, { error: 'Sign in to access your tracker.' });
    const [authCode, user] = await request('/auth/v1/user', { token });
    if (authCode !== 200) return send(401, { error: 'Sign in to access your tracker.' });
    if (!allowed(user)) return send(403, { error: 'This account cannot access the tracker.' });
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
      const editing = req.query.action === 'edit';
      const details = editing && betDetails(body);
      if (typeof body?.id !== 'string' || !uuid.test(body.id) ||
          (editing ? !details : !grades.has(body.status))) {
        return send(400, { error: editing ? 'Invalid bet details.' : 'Invalid grade.' });
      }
      const { date, ...changes } = details || {};
      const patch = editing ? { ...changes, game_date: date } : { status: body.status };
      const [code, rows] = await request(table + '?' + scoped + '&id=eq.' + body.id,
        { token, method: 'PATCH', body: patch, prefer: 'return=representation' });
      if (code !== 200) throw Error('Bet update failed');
      return rows.length ? send(200, unpack(rows[0])) : send(404, { error: 'Bet not found.' });
    }
    if (req.method !== 'POST') return send(405, { error: 'Method not allowed.' });
    const { gameId, requestId } = body ?? {};
    const details = betDetails(body);
    if (typeof gameId !== 'string' || !/^\d{1,12}$/.test(gameId) || !details ||
        typeof requestId !== 'string' || !uuid.test(requestId)) return send(400, { error: 'Invalid bet.' });
    const { date, ...changes } = details;
    const row = { request_id: requestId, game_id: gameId, game_date: date, ...changes };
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
