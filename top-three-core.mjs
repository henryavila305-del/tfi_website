export function latestCard(rows) {
  if (!Array.isArray(rows)) throw new Error('Invalid public feed');
  const valid = rows.filter(p => /^Top 3 #[123]$/.test(p.category) && /^\d{4}-\d{2}-\d{2}$/.test(p.game_date) && typeof p.pick_team === 'string' && typeof p.opponent === 'string' && /^(moneyline|ml)$/i.test(p.bet_type) && Number.isInteger(p.odds) && Math.abs(p.odds)>=100 && ['pending','win','loss','push','void'].includes(p.status));
  const date = valid.map(p=>p.game_date).sort().at(-1);
  if (!date) return null;
  const picks = valid.filter(p=>p.game_date===date);
  return {date,picks:[3,2,1].map(rank=>{
    const ranked=picks.filter(p=>p.category===`Top 3 #${rank}`);
    const active=ranked.filter(p=>p.status!=='void');
    if(active.length>1) throw new Error('Duplicate active ranks');
    return active[0]||ranked[0]||null;
  })};
}
export function cardSummary(picks) {
  const wins=picks.filter(p=>p?.status==='win').length;
  const losses=picks.filter(p=>p?.status==='loss').length;
  const pushes=picks.filter(p=>p?.status==='push').length;
  const published=picks.filter(Boolean);
  const complete=published.length>0 && published.every(p=>p.status!=='pending');
  return {complete,text:complete ? `${wins}–${losses}${pushes?`–${pushes}`:''}${wins===3?' SWEEP.':' FINAL.'}` : `${wins}–${losses} · IN PROGRESS`};
}
