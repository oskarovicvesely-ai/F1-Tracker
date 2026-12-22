#!/usr/bin/env python3
"""Refresh data/f1-data.json.

Refuses to overwrite the existing file with partial data (for example an
ICS feed that only lists the remaining races), so a bad upstream response
can never shrink the published calendar.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from server import MIN_RACES, build_payload

OUTPUT_PATH = ROOT / 'data' / 'f1-data.json'


def validate(payload: dict) -> None:
    races = payload.get('races') or []
    if len(races) < MIN_RACES:
        raise SystemExit(
            f'Refusing to write partial calendar: {len(races)} races '
            f'(expected at least {MIN_RACES}). Existing file kept.'
        )
    if not payload.get('driverStandings'):
        raise SystemExit('Refusing to write empty driver standings. Existing file kept.')
    dates = [race['date'] for race in races]
    if dates != sorted(dates):
        raise SystemExit('Refusing to write unsorted calendar. Existing file kept.')


def main() -> None:
    payload = build_payload()
    validate(payload)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f"Updated {OUTPUT_PATH} (season {payload['season']}, {len(payload['races'])} races)")


if __name__ == '__main__':
    main()
