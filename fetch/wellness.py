"""
Sleep, HRV, resting HR and Body Battery from Garmin Connect, one entry per day.

Writes wellness.json: {"syncedAt": ..., "days": {"YYYY-MM-DD": {...}}}. Each day has three
sections, each one null when Garmin had nothing (a night slept without the watch):

    sleep   the night that ENDS that day: times, phases, score
    hrv     the night's average and Garmin's baseline band
    day     resting HR, Body Battery at wake

Three requests per day. Every sync asks again for the last RECHECK_DAYS (today's night may
not have been synced from the watch yet) and fills at most BACKFILL older days, newest first,
back to HISTORY_DAYS. A 429 stops the download: what was fetched is kept and the next sync
carries on from there.
"""

from __future__ import annotations

import json
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

RECHECK_DAYS = 3      # today, yesterday and the day before
BACKFILL = 30         # older days per sync
HISTORY_DAYS = 182    # 26 weeks: the longest range the Recovery page shows
MAX_TRIES = 3         # a day with a failed request is asked again up to this many times
PAUSE = 0.5           # seconds between days, as for activity details


class RateLimited(Exception):
    """Garmin answered 429: no more requests until the next sync."""


def _is_rate_limit(e: Exception) -> bool:
    import garminconnect

    too_many = getattr(garminconnect, "GarminConnectTooManyRequestsError", None)
    if too_many is not None and isinstance(e, too_many):
        return True
    # Some versions raise the HTTP error as it comes, or wrap it
    for err in (e, getattr(e, "error", None), e.__cause__):
        if getattr(getattr(err, "response", None), "status_code", None) == 429:
            return True
    return False


def _num(value):
    """Garmin serves widened 32-bit floats (2.4000000953674316): two decimals are all there is."""
    return round(value, 2) if isinstance(value, float) else value


def _clean(data: dict) -> dict | None:
    out = {k: _num(v) for k, v in data.items() if v is not None}
    return out or None


def _minutes(seconds) -> int | None:
    return None if seconds is None else round(seconds / 60)


def _clock(timestamp_ms) -> str | None:
    # Garmin's *TimestampLocal are local time encoded as if they were UTC.
    if not timestamp_ms:
        return None
    return datetime.fromtimestamp(timestamp_ms / 1000, tz=timezone.utc).strftime("%H:%M")


def parse_sleep(raw) -> dict | None:
    dto = (raw or {}).get("dailySleepDTO") or {}
    if not dto.get("sleepTimeSeconds"):
        return None
    overall = (dto.get("sleepScores") or {}).get("overall") or {}
    return _clean({
        "start": _clock(dto.get("sleepStartTimestampLocal")),
        "end": _clock(dto.get("sleepEndTimestampLocal")),
        "totalMin": _minutes(dto.get("sleepTimeSeconds")),
        "deepMin": _minutes(dto.get("deepSleepSeconds")),
        "lightMin": _minutes(dto.get("lightSleepSeconds")),
        "remMin": _minutes(dto.get("remSleepSeconds")),
        "awakeMin": _minutes(dto.get("awakeSleepSeconds")),
        "score": overall.get("value"),
        "qualifier": overall.get("qualifierKey"),
    })


def parse_hrv(raw) -> dict | None:
    # A night without the watch still brings the 7-day average and the band, without lastNight.
    summary = (raw or {}).get("hrvSummary") or {}
    if summary.get("lastNightAvg") is None and summary.get("weeklyAvg") is None:
        return None
    baseline = summary.get("baseline") or {}
    return _clean({
        "lastNight": summary.get("lastNightAvg"),
        "weeklyAvg": summary.get("weeklyAvg"),
        "low": baseline.get("balancedLow"),
        "upper": baseline.get("balancedUpper"),
        "status": summary.get("status"),
    })


def parse_day(raw) -> dict | None:
    raw = raw or {}
    stress = raw.get("averageStressLevel")
    return _clean({
        "restingHr": raw.get("restingHeartRate"),
        "restingHr7d": raw.get("lastSevenDaysAvgRestingHeartRate"),
        "bbWake": raw.get("bodyBatteryAtWakeTime"),
        "bbHigh": raw.get("bodyBatteryHighestValue"),
        "bbLow": raw.get("bodyBatteryLowestValue"),
        # Negative when there is no data
        "stress": stress if isinstance(stress, (int, float)) and stress >= 0 else None,
    })


SECTIONS = (
    ("sleep", "get_sleep_data", parse_sleep),
    ("hrv", "get_hrv_data", parse_hrv),
    ("day", "get_user_summary", parse_day),
)


def fetch_day(api, d: str, previous: dict | None) -> dict:
    """A request that fails keeps what that section had before and marks the day partial,
    so a later sync asks again."""
    previous = previous if isinstance(previous, dict) else {}
    entry, failed = {}, False
    for key, method, parse in SECTIONS:
        try:
            raw = getattr(api, method)(d)
            entry[key] = parse(raw) if raw is not None else None
        except Exception as e:
            if _is_rate_limit(e):
                raise RateLimited(f"{method}: {e}") from e
            print(f"  WARNING: wellness {key} {d}: {e}")
            entry[key] = previous.get(key)
            failed = True
    if failed:
        entry["partial"] = True
        entry["tries"] = previous.get("tries", 0) + 1
    return entry


def pending(entry) -> bool:
    """Not asked yet, or partial with tries left: a day that always fails stops taking the backfill."""
    if not isinstance(entry, dict):
        return True
    return bool(entry.get("partial")) and entry.get("tries", 1) < MAX_TRIES


def _read(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except FileNotFoundError:
        return {}
    except Exception as e:
        print(f"  WARNING: {path.name} unreadable, starting again: {e}")
        return {}


def _write(path: Path, data) -> None:
    """Atomic: the app never reads a half-written file."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def sync_wellness(api, path: Path, today: date | None = None, pause: float = PAUSE) -> None:
    today = today or date.today()
    days = _read(path).get("days")
    days = days if isinstance(days, dict) else {}

    recent = [(today - timedelta(days=i)).isoformat() for i in range(RECHECK_DAYS)]
    older = [(today - timedelta(days=i)).isoformat() for i in range(RECHECK_DAYS, HISTORY_DAYS)]
    todo = recent + [d for d in older if pending(days.get(d))][:BACKFILL]

    done = 0
    try:
        for d in todo:
            days[d] = fetch_day(api, d, days.get(d))
            done += 1
            time.sleep(pause)
    except RateLimited as e:
        print(f"  WARNING: wellness: Garmin answered 429, the rest waits for the next sync ({e})")
    finally:
        # What was fetched before a 429 is kept; days past the history are dropped.
        oldest = older[-1] if older else today.isoformat()
        days = {d: v for d, v in sorted(days.items()) if d >= oldest}
        if done:
            _write(path, {"syncedAt": datetime.now().isoformat(timespec="seconds"), "days": days})
        missing = sum(1 for d in older if pending(days.get(d)))
        print(f"Wellness: {done} days fetched, {missing} left in the history")
