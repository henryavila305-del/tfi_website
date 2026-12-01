import { randomUUID } from 'node:crypto';
import { summary, csvText } from '../tracker-reporting.mjs';

const grades = new Set(['pending', 'win', 'loss', 'push']);
const markets = new Set(['Moneyline', 'Spread', 'Total', 'Player prop']);

async function readBody(req) {
  if (req.headers['content-type'] !== 'application/json') throw Error('Expected JSON.');
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 4096) throw Error('Request too large.');
  }
  return JSON.parse(data);
}

// Local preview only. Each issued test credential maps to its own in-memory ledger.
export function createTrackerBeta(accounts) {
  const ledgers = new Map([...accounts.values()].map(owner => [owner, new Map()]));
  return async function tracker(req, res, path) {
    res.setHeader('Cache-Control', 'no-store');
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const token = /^Bearer ([\w-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    const owner = accounts.get(token);
    if (!owner) return json(401, { error: 'A valid local test credential is required.' });
    const ledger = ledgers.get(owner);
    if (path === '/api/tracker-beta/export' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="tfi-bets.csv"' });
      return res.end(csvText(['Matchup ID', 'Date CT', 'Market', 'Selection', 'Odds', 'Units', 'Grade'],
        [...ledger.values()].map(bet => [bet.gameId, bet.date, bet.market, bet.selection, bet.odds, bet.units, bet.status])));
    }
    if (path !== '/api/tracker-beta') return json(404, { error: 'Not found.' });
    if (req.method === 'GET') {
      const bets = [...ledger.values()];
      return json(200, { owner, bets, performance: summary(bets) });
    }
    if (!['POST', 'PATCH'].includes(req.method)) return json(405, { error: 'Method not allowed.' });
    let input;
    try { input = await readBody(req); } catch { return json(400, { error: 'Invalid request.' }); }
    if (!input || typeof input !== 'object') return json(400, { error: 'Invalid request.' });
    if (req.method === 'PATCH') {
      const bet = [...ledger.values()].find(item => item.id === input.id);
      if (!bet) return json(404, { error: 'Bet not found.' });
      if (!grades.has(input.status)) return json(400, { error: 'Invalid grade.' });
      bet.status = input.status;
      return json(200, bet);
    }
    const { gameId, date, market, odds, units, requestId } = input;
    const selection = typeof input.selection === 'string' ? input.selection.trim() : '';
    if (!/^\d{1,12}$/.test(gameId ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
        !(new Date(date + 'T00:00:00Z').toJSON() ?? '').startsWith(date) ||
        !markets.has(market) || !selection || selection.length > 120 ||
        !Number.isInteger(odds) || Math.abs(odds) < 100 || Math.abs(odds) > 100000 ||
        !Number.isFinite(units) || units <= 0 || units > 10000 ||
        typeof requestId !== 'string' || !/^[\w-]{16,64}$/.test(requestId)) {
      return json(400, { error: 'Enter a valid NFL matchup, selection, American odds, and stake.' });
    }
    const existing = ledger.get(requestId);
    if (existing) {
      const same = Object.entries({ gameId, date, market, selection, odds, units }).every(([key, value]) => existing[key] === value);
      return same ? json(200, existing) : json(409, { error: 'This submission ID is already in use.' });
    }
    const bet = { id: randomUUID(), gameId, date, market, selection, odds, units, status: 'pending' };
    ledger.set(requestId, bet);
    return json(201, bet);
  };
}
