const seasonPill = document.getElementById('season-pill');
const currentRoundEl = document.getElementById('current-round');
const nextRaceEl = document.getElementById('next-race');
const leaderDriverEl = document.getElementById('leader-driver');
const raceCalendarEl = document.getElementById('race-calendar');
const completedRacesEl = document.getElementById('completed-races');
const driverStandingsEl = document.getElementById('driver-standings');
const constructorStandingsEl = document.getElementById('constructor-standings');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// Race dates are plain calendar days; parse them as local dates so the
// shown day never shifts with the visitor's timezone.
function raceMoment(race) {
  const [year, month, day] = race.date.split('-').map(Number);
  if (race.time) {
    return new Date(`${race.date}T${race.time}`);
  }
  return new Date(year, month - 1, day, 23, 59, 59);
}

function isPastRace(race) {
  const [year, month, day] = race.date.split('-').map(Number);
  const endOfRaceDay = new Date(year, month - 1, day, 23, 59, 59);
  return endOfRaceDay < new Date();
}

function formatDateShort(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat('cs-CZ', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(year, month - 1, day));
}

function formatRaceTime(race) {
  if (!race.time) return '—';
  return new Intl.DateTimeFormat('cs-CZ', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(raceMoment(race));
}

function formatCountdown(race) {
  const difference = raceMoment(race).getTime() - Date.now();
  if (difference <= 0) return 'teď';
  const totalHours = Math.floor(difference / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `za ${days}d ${hours}h`;
  if (hours > 0) return `za ${hours}h`;
  const minutes = Math.max(1, Math.floor(difference / (1000 * 60)));
  return `za ${minutes} min`;
}

function renderRaceCalendar(races) {
  raceCalendarEl.innerHTML = '';
  const upcomingRaces = races.filter((race) => !isPastRace(race));

  if (!upcomingRaces.length) {
    raceCalendarEl.innerHTML = '<p class="muted">Sezóna skončila. Další kalendář se objeví, jakmile bude venku.</p>';
    return;
  }

  upcomingRaces.forEach((race, index) => {
    const card = document.createElement('article');
    card.className = 'race-card';

    const round = document.createElement('div');
    round.className = 'race-round';
    round.textContent = `R${race.round}`;

    const meta = document.createElement('div');
    meta.className = 'race-meta';
    const status = index === 0 ? 'Příští' : 'Naplánováno';
    const sprint = race.sprint ? ' · Sprint' : '';
    meta.innerHTML = `
      <h4>${escapeHtml(race.name)}</h4>
      <p>${escapeHtml(race.location || race.circuit || 'F1 závod')}${sprint}</p>
      <span class="status-pill upcoming">${status}</span>
    `;

    const dateWrap = document.createElement('div');
    dateWrap.className = 'race-date';
    dateWrap.innerHTML = `
      <span>${formatDateShort(race.date)}</span>
      <strong>${formatRaceTime(race)}</strong>
    `;

    card.append(round, meta, dateWrap);
    raceCalendarEl.appendChild(card);
  });
}

function renderCompletedRaces(races) {
  completedRacesEl.innerHTML = '';
  const pastRaces = races.filter((race) => isPastRace(race));

  if (!pastRaces.length) {
    completedRacesEl.innerHTML = '<p class="muted">Ještě nebyl žádný závod odjetý.</p>';
    return;
  }

  pastRaces
    .slice()
    .reverse()
    .forEach((race) => {
      const item = document.createElement('div');
      item.className = 'completed-race-item';
      item.innerHTML = `
        <span class="mini-round">R${race.round}</span>
        <div class="mini-race-info">
          <strong>${escapeHtml(race.name)}</strong>
          <span>${escapeHtml(race.location || '')}</span>
        </div>
        <span class="mini-date">${formatDateShort(race.date)}</span>
      `;
      completedRacesEl.appendChild(item);
    });
}

function renderDriverStandings(standings) {
  driverStandingsEl.innerHTML = '';
  if (!standings.length) {
    driverStandingsEl.innerHTML = '<tr><td colspan="4">Tabulka zatím není k dispozici.</td></tr>';
    return;
  }
  standings.forEach((entry) => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><span class="rank-badge">${entry.position}</span></td>
      <td><span class="driver-name">${escapeHtml(entry.givenName)} ${escapeHtml(entry.familyName)}</span></td>
      <td><span class="team-name">${escapeHtml(entry.team)}</span></td>
      <td>${entry.points}</td>
    `;
    driverStandingsEl.appendChild(row);
  });
}

function renderConstructorStandings(standings) {
  constructorStandingsEl.innerHTML = '';
  if (!standings.length) {
    constructorStandingsEl.innerHTML = '<tr><td colspan="3">Tabulka zatím není k dispozici.</td></tr>';
    return;
  }
  standings.forEach((entry) => {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td><span class="rank-badge">${entry.position}</span></td>
      <td><span class="team-name">${escapeHtml(entry.name)}</span></td>
      <td>${entry.points}</td>
    `;
    constructorStandingsEl.appendChild(row);
  });
}

function findNextRace(races) {
  return races.find((race) => !isPastRace(race)) || null;
}

async function fetchF1Data() {
  if (window.location.protocol === 'file:') {
    throw new Error('Open the page through a web server, not as a local file. Use http://localhost:8000 or the GitHub Pages URL.');
  }

  const candidates = [
    './data/f1-data.json',
    'data/f1-data.json',
    './api/f1-data',
    '/api/f1-data',
  ];

  let lastError = null;
  for (const url of candidates) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || !Array.isArray(data.races) || !data.races.length) {
        throw new Error('F1 data is empty');
      }
      return data;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('F1 data unavailable');
}

async function loadF1Data() {
  try {
    const data = await fetchF1Data();
    const races = data.races || [];
    const driverStandings = data.driverStandings || [];
    const constructorStandings = data.constructorStandings || [];
    const nextRace = findNextRace(races);
    const completedCount = races.filter((race) => isPastRace(race)).length;

    seasonPill.textContent = `${data.season} F1 sezóna`;
    currentRoundEl.textContent = nextRace
      ? `${nextRace.round} / ${races.length}`
      : `${races.length} / ${races.length}`;

    if (nextRace) {
      const nextRaceName = nextRace.location || nextRace.name;
      nextRaceEl.innerHTML = `${escapeHtml(nextRaceName)}<span class="countdown-pill">${formatCountdown(nextRace)}</span>`;
    } else {
      nextRaceEl.textContent = 'Sezóna skončila';
    }

    if (data.preseason || completedCount === 0 || !driverStandings.length) {
      leaderDriverEl.textContent = 'Sezóna ještě nezačala';
    } else {
      leaderDriverEl.textContent = `${driverStandings[0].givenName} ${driverStandings[0].familyName}`;
    }

    renderRaceCalendar(races);
    renderCompletedRaces(races);
    renderDriverStandings(driverStandings);
    renderConstructorStandings(constructorStandings);
  } catch (error) {
    console.error(error);
    seasonPill.textContent = 'Nepodařilo se načíst data';
    currentRoundEl.textContent = 'Chyba';
    nextRaceEl.textContent = 'Chyba';
    leaderDriverEl.textContent = 'Chyba';
    raceCalendarEl.innerHTML = '<p class="muted">Data se nepodařilo načíst. Zkus obnovit stránku později.</p>';
    completedRacesEl.innerHTML = '<p class="muted">Data se nepodařilo načíst.</p>';
    driverStandingsEl.innerHTML = '<tr><td colspan="4">Chyba načtení</td></tr>';
    constructorStandingsEl.innerHTML = '<tr><td colspan="3">Chyba načtení</td></tr>';
  }
}

loadF1Data();
