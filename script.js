const seasonPill = document.getElementById('season-pill');
const currentRoundEl = document.getElementById('current-round');
const nextRaceEl = document.getElementById('next-race');
const leaderDriverEl = document.getElementById('leader-driver');
const raceCalendarEl = document.getElementById('race-calendar');
const completedRacesEl = document.getElementById('completed-races');
const driverStandingsEl = document.getElementById('driver-standings');
const constructorStandingsEl = document.getElementById('constructor-standings');
const testingPanelEl = document.getElementById('testing-panel');
const testingListEl = document.getElementById('testing-list');
const heroKickerEl = document.getElementById('hero-kicker');
const heroTitleEl = document.getElementById('hero-title');
const heroSubEl = document.getElementById('hero-sub');
const countdownEls = {
  days: document.getElementById('cd-days'),
  hours: document.getElementById('cd-hours'),
  minutes: document.getElementById('cd-minutes'),
  seconds: document.getElementById('cd-seconds'),
};

// Official-ish team colours for the timing-tower bars.
const TEAM_COLORS = {
  'Mercedes': '#00f4d2',
  'Ferrari': '#e8002d',
  'Red Bull Racing': '#3671c6',
  'McLaren': '#ff8000',
  'Racing Bulls': '#6692ff',
  'Alpine': '#00a1e8',
  'Haas F1 Team': '#b6babd',
  'Haas': '#b6babd',
  'Audi': '#f50537',
  'Williams': '#64c4ff',
  'Aston Martin': '#229971',
  'Cadillac': '#c8a24a',
};

function teamColor(team) {
  return TEAM_COLORS[team] || '#8a8aa0';
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// Race dates are plain calendar days; parse them as local dates so the
// shown day never shifts with the visitor's timezone.
function raceMoment(race) {
  const [year, month, day] = race.date.split('-').map(Number);
  if (race.time) return new Date(`${race.date}T${race.time}`);
  // No start time published yet: count down to the start of race day.
  return new Date(year, month - 1, day, 0, 0, 0);
}

function isPastRace(race) {
  const [year, month, day] = race.date.split('-').map(Number);
  return new Date(year, month - 1, day, 23, 59, 59) < new Date();
}

function formatDateShort(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'short' })
    .format(new Date(year, month - 1, day));
}

function formatDateLong(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat('cs-CZ', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

function formatRaceTime(race) {
  if (!race.time) return 'čas TBD';
  return new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit' })
    .format(raceMoment(race));
}

function formatCountdownShort(race) {
  const diff = raceMoment(race).getTime() - Date.now();
  if (diff <= 0) return 'teď';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  if (days > 0) return `za ${days} d ${hours} h`;
  if (hours > 0) return `za ${hours} h`;
  return `za ${Math.max(1, Math.floor(diff / 60000))} min`;
}

let countdownTimer = null;
function startCountdown(targetDate) {
  const tick = () => {
    let diff = Math.max(0, targetDate.getTime() - Date.now());
    const days = Math.floor(diff / 86400000); diff %= 86400000;
    const hours = Math.floor(diff / 3600000); diff %= 3600000;
    const minutes = Math.floor(diff / 60000);
    const seconds = Math.floor((diff % 60000) / 1000);
    countdownEls.days.textContent = days;
    countdownEls.hours.textContent = String(hours).padStart(2, '0');
    countdownEls.minutes.textContent = String(minutes).padStart(2, '0');
    countdownEls.seconds.textContent = String(seconds).padStart(2, '0');
  };
  tick();
  clearInterval(countdownTimer);
  countdownTimer = setInterval(tick, 1000);
}

function renderTesting(testing) {
  const upcoming = (testing || []).filter((test) => {
    const [y, m, d] = test.endDate.split('-').map(Number);
    return new Date(y, m - 1, d, 23, 59, 59) >= new Date();
  });
  if (!upcoming.length) {
    testingPanelEl.hidden = true;
    return;
  }
  testingPanelEl.hidden = false;
  testingListEl.innerHTML = '';

  upcoming.forEach((test) => {
    const card = document.createElement('article');
    card.className = 'testing-card';

    const start = new Date(`${test.startDate}T00:00:00`);
    const end = new Date(`${test.endDate}T00:00:00`);
    const dayCount = test.days || Math.round((end - start) / 86400000) + 1;
    const today = new Date(); today.setHours(0, 0, 0, 0);

    let daysHtml = '';
    for (let i = 0; i < dayCount; i += 1) {
      const day = new Date(start); day.setDate(start.getDate() + i);
      const iso = day.toISOString().slice(0, 10);
      const cls = day.getTime() === today.getTime() ? ' today' : (day < today ? ' done' : '');
      const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short' }).format(day);
      daysHtml += `<span class="testing-day${cls}"><small>Den ${i + 1}</small>${weekday} ${formatDateShort(iso)}</span>`;
    }

    card.innerHTML = `
      <div class="testing-badge"><small>Test</small>${dayCount} ${dayCount === 1 ? 'den' : 'dny'}</div>
      <div class="testing-meta">
        <h4>${escapeHtml(test.name)}</h4>
        <p>${escapeHtml(test.location)} · ${formatDateShort(test.startDate)} – ${formatDateLong(test.endDate)}</p>
        ${test.note ? `<p>${escapeHtml(test.note)}</p>` : ''}
      </div>
      <div class="testing-days">${daysHtml}</div>
    `;
    testingListEl.appendChild(card);
  });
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
    card.className = `race-card${index === 0 ? ' next' : ''}`;
    const tags = [
      index === 0 ? '<span class="tag next">Příští</span>' : '<span class="tag planned">Naplánováno</span>',
      race.sprint ? '<span class="tag sprint">Sprint</span>' : '',
    ].join('');
    card.innerHTML = `
      <div class="race-round">R${race.round}</div>
      <div class="race-meta">
        <h4>${escapeHtml(race.name)}</h4>
        <p>${escapeHtml(race.location || race.circuit || 'F1 závod')}</p>
        <div class="race-tags">${tags}</div>
      </div>
      <div class="race-date">
        <span>${formatDateShort(race.date)}</span>
        <strong>${formatRaceTime(race)}</strong>
      </div>
    `;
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
  pastRaces.slice().reverse().forEach((race) => {
    const item = document.createElement('div');
    item.className = 'completed-race-item';
    item.innerHTML = `
      <span class="mini-round">R${race.round}</span>
      <div class="mini-race-info">
        <strong>${escapeHtml(race.name)}</strong>
        <span>${escapeHtml(race.location || '')}${race.sprint ? ' · Sprint' : ''}</span>
      </div>
      <span class="mini-date">${formatDateShort(race.date)}</span>
    `;
    completedRacesEl.appendChild(item);
  });
}

function driverCode(entry) {
  const family = (entry.familyName || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  return family.slice(0, 3).toUpperCase();
}

function renderDriverStandings(standings) {
  driverStandingsEl.innerHTML = '';
  if (!standings.length) {
    driverStandingsEl.innerHTML = '<tr><td colspan="4">Tabulka zatím není k dispozici.</td></tr>';
    return;
  }
  standings.forEach((entry) => {
    const row = document.createElement('tr');
    if (entry.position <= 3) row.className = 'podium';
    row.innerHTML = `
      <td><span class="rank-badge">${entry.position}</span></td>
      <td><div class="driver-cell">
        <span class="team-bar" style="background:${teamColor(entry.team)}"></span>
        <span><span class="driver-code">${escapeHtml(driverCode(entry))}</span><span class="driver-name">${escapeHtml(entry.givenName)} ${escapeHtml(entry.familyName)}</span></span>
      </div></td>
      <td><span class="team-name">${escapeHtml(entry.team)}</span></td>
      <td class="num points">${entry.points}</td>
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
    if (entry.position <= 3) row.className = 'podium';
    row.innerHTML = `
      <td><span class="rank-badge">${entry.position}</span></td>
      <td><div class="team-cell">
        <span class="team-bar" style="background:${teamColor(entry.name)}"></span>
        <span>${escapeHtml(entry.name)}</span>
      </div></td>
      <td class="num points">${entry.points}</td>
    `;
    constructorStandingsEl.appendChild(row);
  });
}

async function fetchF1Data() {
  if (window.location.protocol === 'file:') {
    throw new Error('Open the page through a web server, not as a local file. Use http://localhost:8000 or the GitHub Pages URL.');
  }
  const candidates = ['./data/f1-data.json', 'data/f1-data.json', './api/f1-data', '/api/f1-data'];
  let lastError = null;
  for (const url of candidates) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || !Array.isArray(data.races) || !data.races.length) throw new Error('F1 data is empty');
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
    const nextRace = races.find((race) => !isPastRace(race)) || null;
    const completedCount = races.filter((race) => isPastRace(race)).length;
    const nextTest = (data.testing || []).find((test) => new Date(`${test.endDate}T23:59:59`) >= new Date());

    seasonPill.textContent = `Sezóna ${data.season}`;
    currentRoundEl.textContent = nextRace
      ? `${nextRace.round} / ${races.length}`
      : `${races.length} / ${races.length}`;

    if (nextRace) {
      nextRaceEl.innerHTML = `${escapeHtml(nextRace.location || nextRace.name)}<span class="countdown-pill">${formatCountdownShort(nextRace)}</span>`;
    } else {
      nextRaceEl.textContent = 'Sezóna skončila';
    }

    leaderDriverEl.textContent = (data.preseason || completedCount === 0 || !driverStandings.length)
      ? 'Sezóna ještě nezačala'
      : `${driverStandings[0].givenName} ${driverStandings[0].familyName}`;

    // Hero counts down to whichever comes first: testing or the next race.
    const testStart = nextTest ? new Date(`${nextTest.startDate}T00:00:00`) : null;
    if (testStart && (!nextRace || testStart < raceMoment(nextRace))) {
      heroKickerEl.textContent = 'Předsezónní testy';
      heroTitleEl.textContent = nextTest.location.split(',').pop().trim() || 'Testy';
      heroSubEl.textContent = `${nextTest.name} · ${formatDateShort(nextTest.startDate)} – ${formatDateLong(nextTest.endDate)}`;
      startCountdown(testStart);
    } else if (nextRace) {
      heroKickerEl.textContent = completedCount === 0 ? 'Start sezóny' : 'Příští závod';
      heroTitleEl.textContent = nextRace.name.replace(/ Grand Prix$/, '');
      heroSubEl.textContent = `${nextRace.name} · ${nextRace.location || ''} · ${formatDateLong(nextRace.date)}${nextRace.sprint ? ' · sprintový víkend' : ''}`;
      startCountdown(raceMoment(nextRace));
    } else {
      heroKickerEl.textContent = 'Sezóna';
      heroTitleEl.textContent = 'Skončila';
      heroSubEl.textContent = 'Další kalendář se objeví, jakmile bude venku.';
    }

    renderTesting(data.testing);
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
    heroTitleEl.textContent = 'Chyba načtení';
    heroSubEl.textContent = 'Data se nepodařilo načíst. Zkus obnovit stránku později.';
    raceCalendarEl.innerHTML = '<p class="muted">Data se nepodařilo načíst. Zkus obnovit stránku později.</p>';
    completedRacesEl.innerHTML = '<p class="muted">Data se nepodařilo načíst.</p>';
    driverStandingsEl.innerHTML = '<tr><td colspan="4">Chyba načtení</td></tr>';
    constructorStandingsEl.innerHTML = '<tr><td colspan="3">Chyba načtení</td></tr>';
  }
}

loadF1Data();
