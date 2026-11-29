const normalize = name => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const { home, away, start } = req.query;
  const kickoff = typeof start === 'string' ? Date.parse(start) : NaN;
  if (![home, away].every(name => typeof name === 'string' && name.length <= 80 && normalize(name)) ||
      !Number.isFinite(kickoff) || kickoff > Date.now() || Date.now() - kickoff > 8 * 3600000) {
    return res.status(400).json({ error: 'Live matchup unavailable.' });
  }
  const apiKey = process.env.ODDS_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Live odds feed isn’t connected yet.' });
  try {
    const params = new URLSearchParams({ apiKey, regions: 'us', markets: 'h2h,spreads,totals', oddsFormat: 'american' });
    const upstream = await fetch('https://api.the-odds-api.com/v4/sports/americanfootball_nfl/odds/?' + params, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) throw Error('Feed unavailable');
    const events = await upstream.json();
    const matches = events.filter(event => normalize(event.home_team) === normalize(home) &&
      normalize(event.away_team) === normalize(away) && Math.abs(Date.parse(event.commence_time) - kickoff) <= 1800000);
    const now = Date.now();
    const rows = matches.length === 1 ? matches[0].bookmakers.flatMap(book => book.markets.flatMap(market => {
      const updated = Date.parse(market.last_update || book.last_update);
      if (!(updated > Math.max(kickoff, Date.parse(matches[0].commence_time)) && updated <= now && now - updated <= 120000)) return [];
      const label = { h2h: 'Moneyline', spreads: 'Spread', totals: 'Total' }[market.key];
      if (!label || market.outcomes.length < 2 || !market.outcomes.every(outcome => Number.isFinite(outcome.price))) return [];
      const lines = market.outcomes.map(({ name, price, point }) => name +
        (Number.isFinite(point) ? ' ' + (market.key === 'spreads' && point > 0 ? '+' : '') + point : '') +
        ' (' + (price > 0 ? '+' : '') + price + ')');
      return [{ book: book.title, label, updated, lines }];
    })) : [];
    res.setHeader('Cache-Control', 'public, s-maxage=30');
    return res.status(200).json({ rows });
  } catch {
    return res.status(503).json({ error: 'Live odds feed temporarily unavailable.' });
  }
}
