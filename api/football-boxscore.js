const leagues = { NFL: 'nfl', NCAAF: 'college-football' };
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const { sport, gameId } = req.query;
  if (typeof sport !== 'string' || !Object.hasOwn(leagues, sport) || typeof gameId !== 'string' || !/^\d{1,12}$/.test(gameId)) {
    return res.status(400).json({ error: 'Invalid football matchup' });
  }
  try {
    const response = await fetch('https://site.api.espn.com/apis/site/v2/sports/football/' + leagues[sport] + '/summary?event=' + gameId, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Stats unavailable');
    const { boxscore } = await response.json();
    const teams = (boxscore?.players ?? []).map(({ team, statistics }) => ({
      name: team?.displayName || 'Team',
      groups: (statistics ?? []).filter(group => ['passing', 'rushing', 'receiving'].includes(group.name)).map(group => ({
        name: group.name,
        columns: group.labels ?? [],
        players: (group.athletes ?? []).map(({ athlete, stats }) => ({
          name: athlete?.displayName || 'Player',
          stats: stats ?? [],
        })),
      })).filter(group => group.columns.length && group.players.length),
    })).filter(team => team.groups.length);
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=5');
    return res.status(200).json({ teams });
  } catch {
    return res.status(503).json({ error: 'Stats temporarily unavailable' });
  }
}
