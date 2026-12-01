// Adapted from tfi-live-tracker/admin/reporting-core.mjs at 48f9516.
export function validProfit(pick) {
  const stake = Number(pick.units), odds = Number(pick.odds);
  if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(odds) ||
      (odds > -100 && odds < 100)) return null;
  if (pick.status === "loss") return -stake;
  if (pick.status === "push") return 0;
  if (pick.status !== "win") return null;
  return odds > 0 ? stake * odds / 100 : stake * 100 / Math.abs(odds);
}
export function summary(rows) {
  const wins = rows.filter(p => p.status === "win").length;
  const losses = rows.filter(p => p.status === "loss").length;
  const pushes = rows.filter(p => p.status === "push").length;
  const financial = rows.map(p => ({ stake: Number(p.units), profit: validProfit(p) }))
    .filter(p => Number.isFinite(p.stake) && p.stake > 0 && p.profit !== null);
  const staked = financial.reduce((sum,p) => sum + p.stake, 0);
  const net = financial.reduce((sum,p) => sum + p.profit, 0);
  return { wins, losses, pushes, staked, net,
    roi: staked ? net / staked * 100 : null,
    winRate: wins + losses ? wins / (wins + losses) * 100 : null };
}
export function csvCell(value) {
  const str = String(value ?? "");
  const safe = typeof value === "number" ? str :
    (/^[\s]*[=+@-]/.test(str) ? "'" + str : str);
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function csvText(headers, rows) {
  return "\uFEFF" + [headers,...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}


const betMarkets = new Set(['Moneyline', 'Spread', 'Total', 'Player prop']);

export function betDetails(input) {
  const { date, market, odds, units } = input ?? {};
  const selection = typeof input?.selection === 'string' ? input.selection.trim() : '';
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !(new Date(date + 'T00:00:00Z').toJSON() ?? '').startsWith(date) ||
      !betMarkets.has(market) || !selection || selection.length > 120 ||
      !Number.isInteger(odds) || Math.abs(odds) < 100 || Math.abs(odds) > 100000 ||
      !Number.isFinite(units) || units <= 0 || units > 10000) return null;
  return { date, market, selection, odds, units };
}
