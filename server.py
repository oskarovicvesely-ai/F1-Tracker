#!/usr/bin/env python3
"""F1 Tracker data server.

Season handling:
- The season is picked automatically: the current year, except in December
  when the finished season rolls over to the next one (so the tracker shows
  the upcoming season during the winter break).
- Override with the F1_SEASON environment variable, e.g. F1_SEASON=2027.

Data sources, in order:
1. formula1.com racing/results pages for the season.
2. The eCal ICS feed (race events only, filtered to the season).
3. A built-in copy of the official 2027 calendar and confirmed 2027 grid,
   used before the season starts or when the live sources are unreachable.
   Live data always wins once it is available and complete.
"""
import html
import json
import os
import re
import time
from datetime import date, datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
ICS_URL = 'https://ics.ecal.com/ecal-sub/6955b7c2c71b490002731b8a/Formula%201.ics'

MONTH_MAP = {
    'JAN': 1, 'FEB': 2, 'MAR': 3, 'APR': 4, 'MAY': 5, 'JUN': 6,
    'JUL': 7, 'AUG': 8, 'SEP': 9, 'OCT': 10, 'NOV': 11, 'DEC': 12,
}

# Official 2027 calendar (FIA/Formula 1 announcement, 24 rounds, 10 Sprints).
# Date is the race day. Used as a fallback until formula1.com serves the
# full 2027 calendar; Turkey is subject to FIA circuit homologation.
CALENDAR_2027 = [
    ('2027-03-14', 'Bahrain Grand Prix', 'Sakhir', True),
    ('2027-03-21', 'Saudi Arabian Grand Prix', 'Jeddah', False),
    ('2027-04-04', 'Australian Grand Prix', 'Melbourne', True),
    ('2027-04-11', 'Japanese Grand Prix', 'Suzuka', True),
    ('2027-04-18', 'Chinese Grand Prix', 'Shanghai', False),
    ('2027-05-02', 'Miami Grand Prix', 'Miami', False),
    ('2027-05-23', 'Canadian Grand Prix', 'Montréal', True),
    ('2027-06-06', 'Monaco Grand Prix', 'Monaco', True),
    ('2027-06-20', 'Portuguese Grand Prix', 'Portimão', False),
    ('2027-07-04', 'British Grand Prix', 'Silverstone', True),
    ('2027-07-11', 'Austrian Grand Prix', 'Spielberg', False),
    ('2027-07-25', 'Belgian Grand Prix', 'Spa-Francorchamps', False),
    ('2027-08-01', 'Hungarian Grand Prix', 'Budapest', False),
    ('2027-09-05', 'Italian Grand Prix', 'Monza', True),
    ('2027-09-12', 'Spanish Grand Prix', 'Madrid', False),
    ('2027-09-26', 'Azerbaijan Grand Prix', 'Baku', False),
    ('2027-10-03', 'Turkish Grand Prix', 'Istanbul', False),
    ('2027-10-10', 'Singapore Grand Prix', 'Singapore', False),
    ('2027-10-24', 'United States Grand Prix', 'Austin', False),
    ('2027-10-31', 'Mexico City Grand Prix', 'Mexico City', False),
    ('2027-11-07', 'São Paulo Grand Prix', 'São Paulo', True),
    ('2027-11-20', 'Las Vegas Grand Prix', 'Las Vegas', False),
    ('2027-12-05', 'Qatar Grand Prix', 'Lusail', True),
    ('2027-12-12', 'Abu Dhabi Grand Prix', 'Yas Marina', True),
]

# Confirmed 2027 grid (all 22 seats confirmed in November 2026; the only
# change from 2026 is Rafael Câmara replacing Esteban Ocon at Haas).
# Shown with 0 points before the first race; live standings replace it.
GRID_2027 = [
    ('Mercedes', [('Kimi', 'Antonelli'), ('George', 'Russell')]),
    ('Ferrari', [('Charles', 'Leclerc'), ('Lewis', 'Hamilton')]),
    ('Red Bull Racing', [('Max', 'Verstappen'), ('Isack', 'Hadjar')]),
    ('McLaren', [('Lando', 'Norris'), ('Oscar', 'Piastri')]),
    ('Racing Bulls', [('Liam', 'Lawson'), ('Arvid', 'Lindblad')]),
    ('Alpine', [('Pierre', 'Gasly'), ('Franco', 'Colapinto')]),
    ('Haas F1 Team', [('Oliver', 'Bearman'), ('Rafael', 'Câmara')]),
    ('Audi', [('Gabriel', 'Bortoleto'), ('Nico', 'Hulkenberg')]),
    ('Williams', [('Carlos', 'Sainz'), ('Alexander', 'Albon')]),
    ('Aston Martin', [('Fernando', 'Alonso'), ('Lance', 'Stroll')]),
    ('Cadillac', [('Sergio', 'Perez'), ('Valtteri', 'Bottas')]),
]

# Official pre-season testing per season (formula1.com calendar).
# 2027: a single four-day test in Bahrain, 24-27 February, confirmed when
# the 2027 calendar was published in September 2026. Daily running times
# were not published yet.
TESTING = {
    2027: [{
        'name': 'Formula 1 Aramco Pre-Season Testing 2027',
        'location': 'Bahrain International Circuit, Sakhir',
        'startDate': '2027-02-24',
        'endDate': '2027-02-27',
        'days': 4,
        'note': 'Jediný oficiální předsezónní test sezóny 2027. '
                'Denní časy zatím nebyly zveřejněny.',
    }],
}

MIN_RACES = 20  # a real F1 season has 20+ rounds; less means partial data


def current_season(today: date | None = None) -> int:
    override = os.environ.get('F1_SEASON')
    if override:
        return int(override)
    today = today or date.today()
    # In December the season is over; show the next one.
    return today.year + 1 if today.month == 12 else today.year


def clean_text(value: str) -> str:
    text = html.unescape(value)
    text = re.sub(r'<[^>]+>', ' ', text)
    text = re.sub(r'\s+', ' ', text)
    return text.strip()


def fetch_text(url: str) -> str:
    req = Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urlopen(req, timeout=25) as response:
        return response.read().decode('utf-8', 'replace')


def parse_race_date_range(text: str, season: int) -> date | None:
    """Parse '12-14 MAR', '30 APR - 2 MAY' etc. and return the race day
    (the last day of the weekend), not the Friday the weekend starts."""
    match = re.search(
        r'(\d{1,2})\s*(?:([A-Z]{3,4})\s*)?-\s*(\d{1,2})\s*([A-Z]{3,4})',
        text.upper(),
    )
    if not match:
        single = re.search(r'(\d{1,2})\s*([A-Z]{3,4})', text.upper())
        if not single:
            return None
        day, month_text = single.groups()
        month = MONTH_MAP.get(month_text[:3])
        if month is None:
            return None
        try:
            return date(season, month, int(day))
        except ValueError:
            return None
    _start_day, _start_month, end_day, end_month = match.groups()
    month = MONTH_MAP.get(end_month[:3])
    if month is None:
        return None
    try:
        return date(season, month, int(end_day))
    except ValueError:
        return None


def parse_formula1_calendar(season: int) -> list:
    page = fetch_text(f'https://www.formula1.com/en/racing/{season}.html')
    race_pattern = re.compile(
        rf'href="/en/racing/{season}/([^"]+)".*?<span[^>]*>ROUND\s+(\d+)\s*</span>.*?<span[^>]*>(.*?)</span>.*?<span[^>]*>(.*?)</span>',
        re.S,
    )

    races = []
    seen = set()
    for slug, round_text, first_value, second_value in race_pattern.findall(page):
        if slug in seen or 'testing' in slug.lower() or 'next-race' in slug.lower():
            continue
        seen.add(slug)

        values = [clean_text(first_value), clean_text(second_value)]
        race_date = next(
            (d for d in (parse_race_date_range(v, season) for v in values) if d),
            None,
        )
        if race_date is None:
            continue

        location = next(
            (
                value for value in values
                if value
                and 'FORMULA 1' not in value.upper()
                and 'CHEQUERED FLAG' not in value.upper()
                and 'FLAG OF ' not in value.upper()
                and parse_race_date_range(value, season) is None
            ),
            None,
        ) or slug.replace('-', ' ').title()

        races.append({
            'round': int(round_text or len(races) + 1),
            'date': race_date.isoformat(),
            'name': slug.replace('-', ' ').title(),
            'location': location,
            'time': None,
            'slug': slug,
        })

    races.sort(key=lambda item: item['date'])
    return races


def parse_ics_races(season: int) -> list:
    text = fetch_text(ICS_URL)
    # Unfold continuation lines (RFC 5545: lines starting with a space).
    text = re.sub(r'\r?\n[ \t]', '', text)
    events = []
    current = {}
    for line in text.splitlines():
        if line == 'BEGIN:VEVENT':
            current = {}
        elif line.startswith('DTSTART'):
            current['dtstart'] = line.split(':', 1)[1].strip()
        elif line.startswith('SUMMARY:'):
            current['summary'] = line.split(':', 1)[1]
        elif line.startswith('LOCATION:'):
            current['location'] = line.split(':', 1)[1]
        elif line == 'END:VEVENT' and current:
            events.append(current)
            current = {}

    races = []
    for event in events:
        summary = event.get('summary', '')
        if 'GRAND PRIX' not in summary.upper() or ' - Race' not in summary:
            continue
        raw = event.get('dtstart', '')
        race_time = None
        try:
            if len(raw) == 8:
                race_date = datetime.strptime(raw, '%Y%m%d').date()
            elif raw.endswith('Z'):
                moment = datetime.strptime(raw, '%Y%m%dT%H%M%SZ')
                race_date = moment.date()
                race_time = moment.strftime('%H:%M:%SZ')
            else:
                moment = datetime.strptime(raw, '%Y%m%dT%H%M%S')
                race_date = moment.date()
                race_time = moment.strftime('%H:%M:%S')
        except ValueError:
            continue
        if race_date.year != season:
            continue

        name = summary
        for junk in ('🏁 ', '🏎 ', '⏱️ ', 'FORMULA 1 '):
            name = name.replace(junk, '')
        name = re.sub(r'\s*-\s*Race.*$', '', name)
        name = re.sub(r'\s+\d{4}$', '', name).strip()

        races.append({
            'round': len(races) + 1,
            'date': race_date.isoformat(),
            'name': name.title(),
            'location': event.get('location', '').strip(),
            'time': race_time,
        })

    races.sort(key=lambda item: item['date'])
    for index, race in enumerate(races, start=1):
        race['round'] = index
    return races


def fallback_calendar(season: int) -> list:
    if season != 2027:
        return []
    return [
        {
            'round': index,
            'date': race_date,
            'name': name,
            'location': location,
            'time': None,
            'sprint': sprint,
        }
        for index, (race_date, name, location, sprint) in enumerate(CALENDAR_2027, start=1)
    ]


def get_calendar(season: int) -> list:
    """Full-season calendar. Partial live data (e.g. an ICS feed that only
    lists upcoming races) must never replace the whole calendar."""
    for source in (parse_formula1_calendar, parse_ics_races):
        try:
            races = source(season)
        except Exception:
            races = []
        if len(races) >= MIN_RACES:
            return races
    fallback = fallback_calendar(season)
    if fallback:
        return fallback
    # Last resort: whatever partial data exists is better than nothing
    # for seasons without a built-in calendar.
    try:
        return parse_ics_races(season)
    except Exception:
        return []


def parse_points(value: str):
    cleaned = value.replace(',', '').strip()
    try:
        points = float(cleaned)
    except ValueError:
        return 0
    return int(points) if points.is_integer() else points


def parse_standings(html_text: str, type_name: str) -> list:
    rows = re.findall(r'<tr[^>]*class="[^"]*Table-module_body-row[^"]*"[^>]*>(.*?)</tr>', html_text, re.S)
    result = []

    for row in rows:
        cells = re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)
        if type_name == 'driver' and len(cells) < 5:
            continue
        if type_name == 'constructor' and len(cells) < 3:
            continue

        values = [clean_text(cell) for cell in cells]
        if not values or not values[0].isdigit():
            continue

        if type_name == 'driver':
            name_parts = values[1].split()
            if len(name_parts) > 1 and len(name_parts[-1]) <= 3 and name_parts[-1].isalpha():
                name_parts = name_parts[:-1]
            result.append({
                'position': int(values[0]),
                'givenName': name_parts[0] if name_parts else '',
                'familyName': ' '.join(name_parts[1:]) if len(name_parts) > 1 else '',
                'team': values[3],
                'points': parse_points(values[4]),
            })
        else:
            result.append({
                'position': int(values[0]),
                'name': values[1],
                'points': parse_points(values[2]),
            })

    return result


def preseason_standings(season: int):
    if season != 2027:
        return [], []
    drivers = []
    constructors = []
    for team_index, (team, pair) in enumerate(GRID_2027, start=1):
        constructors.append({'position': team_index, 'name': team, 'points': 0})
        for given, family in pair:
            drivers.append({
                'position': len(drivers) + 1,
                'givenName': given,
                'familyName': family,
                'team': team,
                'points': 0,
            })
    return drivers, constructors


def get_standings(season: int):
    drivers_url = f'https://www.formula1.com/en/results.html/{season}/drivers.html'
    constructors_url = f'https://www.formula1.com/en/results.html/{season}/team.html'
    try:
        drivers = parse_standings(fetch_text(drivers_url), 'driver')
        constructors = parse_standings(fetch_text(constructors_url), 'constructor')
    except Exception:
        drivers, constructors = [], []
    # Before the first race the results pages are empty or still show the
    # previous season; show the confirmed grid on 0 points instead.
    if not drivers or all(entry['points'] == 0 for entry in drivers):
        fallback_drivers, fallback_constructors = preseason_standings(season)
        if fallback_drivers:
            return fallback_drivers, fallback_constructors, True
    return drivers, constructors, False


def build_payload(season: int | None = None, today: date | None = None) -> dict:
    season = season or current_season(today)
    today = today or date.today()
    races = get_calendar(season)
    driver_standings, constructor_standings, preseason = get_standings(season)

    if not races:
        raise RuntimeError(f'No race calendar data received for {season}')
    if not driver_standings:
        raise RuntimeError(f'No driver standings data received for {season}')

    completed = [r for r in races if date.fromisoformat(r['date']) < today]
    upcoming = [r for r in races if date.fromisoformat(r['date']) >= today]
    next_race = upcoming[0] if upcoming else None
    leader = None
    if not preseason and driver_standings:
        leader = f"{driver_standings[0]['givenName']} {driver_standings[0]['familyName']}".strip()

    return {
        'season': season,
        'preseason': preseason,
        'currentRound': len(completed),
        'nextRace': next_race['name'] if next_race else None,
        'leader': leader,
        'races': races,
        'testing': TESTING.get(season, []),
        'driverStandings': driver_standings,
        'constructorStandings': constructor_standings,
        'calendarSubscribeUrl': ICS_URL,
        'updatedAt': datetime.now(timezone.utc).isoformat(),
    }


_cache = {'payload': None, 'expires': 0.0}


def cached_payload() -> dict:
    now = time.time()
    if _cache['payload'] is None or now >= _cache['expires']:
        _cache['payload'] = build_payload()
        _cache['expires'] = now + 3600
    return _cache['payload']


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == '/api/f1-data':
            try:
                payload = cached_payload()
                status = 200
            except Exception as error:  # never drop the connection silently
                payload = {'error': str(error)}
                status = 502
            body = json.dumps(payload).encode('utf-8')
            self.send_response(status)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        self.path = '/index.html' if parsed.path in ('/', '') else parsed.path
        return super().do_GET()

    def log_message(self, format, *args):
        return


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 8000))
    httpd = ThreadingHTTPServer(('0.0.0.0', port), Handler)
    print(f'Serving F1 Tracker on http://localhost:{port} (season {current_season()})')
    httpd.serve_forever()
