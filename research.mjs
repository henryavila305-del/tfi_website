const params = new URLSearchParams(location.search);
const gameId = params.get('gameId');
const date = params.get('date');
const status = document.querySelector('#matchup-status');
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short',
});

if (gameId || date) {
  if (!/^\d{1,12}$/.test(gameId ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
      !(new Date(date + 'T00:00:00Z').toJSON() ?? '').startsWith(date)) {
    status.textContent = 'This matchup link is invalid. Open a game from NFL Live Scores.';
  } else {
    status.textContent = 'Loading matchup from ESPN…';
    loadMatchup();
  }
}

async function loadMatchup() {
  try {
    const query = new URLSearchParams({ sport: 'NFL', date, coverage: 'full' });
    const response = await fetch('./api/scores?' + query, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Score feed unavailable');
    const { events, updatedAt } = await response.json();
    const matches = events.filter(event => String(event.id) === gameId);
    const game = matches.length === 1 ? matches[0] : undefined;
    const competition = game?.competitions?.[0];
    const teams = competition?.competitors ?? [];
    const home = teams.filter(team => team.homeAway === 'home');
    const away = teams.filter(team => team.homeAway === 'away');
    const name = team => team?.team?.displayName;
    if (home.length !== 1 || away.length !== 1 || !name(home[0]) || !name(away[0]) ||
        !Number.isFinite(Date.parse(game.date)) || !Number.isFinite(Date.parse(updatedAt))) {
      status.textContent = 'ESPN doesn’t have a verified matchup for this link.';
      return;
    }

    const type = (game.status ?? competition.status)?.type;
    document.querySelector('#matchup-title').textContent = name(away[0]) + ' at ' + name(home[0]);
    document.querySelector('#matchup-details').textContent = [time.format(new Date(game.date)) + ' CT', type?.shortDetail || type?.description].filter(Boolean).join(' · ');
    const scores = [away[0].score, home[0].score];
    if ((type?.state === 'in' || type?.completed === true) && scores.every(score => /^\d+$/.test(String(score)))) {
      const score = document.querySelector('#matchup-score');
      score.hidden = false;
      score.textContent = name(away[0]) + ' ' + scores[0] + ' · ' + name(home[0]) + ' ' + scores[1];
    }
    const records = [away[0], home[0]]
      .filter(team => /^\d{1,2}-\d{1,2}(?:-\d{1,2})?$/.test(team.overallRecord ?? ''))
      .map(team => name(team) + ' ' + team.overallRecord);
    if (records.length) {
      const record = document.querySelector('#matchup-records');
      record.textContent = 'Season record: ' + records.join(' · ');
      record.hidden = false;
    }
    document.querySelector('#matchup-source').textContent = 'Source: ESPN scoreboard · Feed checked ' + time.format(new Date(updatedAt)) + ' CT';
    document.querySelector('#matchup').hidden = false;
    status.textContent = '';
  } catch {
    status.textContent = 'Matchup data is temporarily unavailable. Try again from NFL Live Scores.';
  }
}

const examplePrice = document.querySelector('#example-price');
const exampleVerdict = document.querySelector('#example-verdict');
const exampleDecision = document.querySelector('#example-decision');
const exampleExplanation = document.querySelector('#example-explanation');
const exampleCutoff = 150;

function updatePriceExample() {
  const price = Number(examplePrice.value);
  const eligible = price <= exampleCutoff;
  const breakEven = (100 * price / (price + 100)).toFixed(1);
  const reason = eligible ? 'The quote clears the example cutoff.' : 'The quote is worse than the example cutoff.';
  exampleVerdict.dataset.decision = eligible ? 'eligible' : 'pass';
  exampleDecision.textContent = eligible ? 'Eligible for ranking' : 'Pass at this price';
  exampleExplanation.textContent = `${breakEven}% break-even at −${price}. ${reason}`;
}

examplePrice.disabled = false;
examplePrice.addEventListener('change', updatePriceExample);
updatePriceExample();
