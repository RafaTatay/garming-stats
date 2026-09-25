#!/usr/bin/env python3
from __future__ import annotations
"""
Garmin Connect → local JSON sync script.

Usage:
    python sync.py                  # sync all activities
    python sync.py --limit 20       # only fetch 20 (for testing)
    python sync.py --since 2024-01-01  # only activities after this date

Credentials are read from ../.env (GARMIN_EMAIL, GARMIN_PASSWORD).
Auth tokens are cached in ~/.garth/ so login only happens once.

Output: ../public/data/activities.json + ../public/data/activity_{id}.json
        + ../public/data/gear.json (shoes, best-effort)
        + ../public/data/wellness.json (sleep, HRV, Body Battery; skip with --no-wellness)
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

from dotenv import load_dotenv

# Load .env from project root (parent of fetch/)
load_dotenv(Path(__file__).parent.parent / ".env")


def get_api():
    """Authenticate and return a Garmin Connect API client."""
    try:
        import garminconnect
    except ImportError:
        print("ERROR: garminconnect not installed. Run: pip install -r requirements.txt")
        sys.exit(1)

    email = os.getenv("GARMIN_EMAIL")
    password = os.getenv("GARMIN_PASSWORD")

    if not email or not password:
        print("ERROR: Set GARMIN_EMAIL and GARMIN_PASSWORD in .env (copy from .env.example)")
        sys.exit(1)

    api = garminconnect.Garmin(email, password)
    try:
        api.login()
    except garminconnect.GarminConnectAuthenticationError as e:
        print(f"Authentication failed: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"Login error: {e}")
        sys.exit(1)

    print(f"Logged in as {email}")
    return api


def fetch_activities(api, limit: int | None, since: str | None) -> list:
    """Download the activity list from Garmin Connect."""
    print("Fetching activity list...")

    if limit:
        raw = api.get_activities(0, limit)
    else:
        # Paginate through all activities in chunks of 100
        raw = []
        start = 0
        chunk = 100
        while True:
            batch = api.get_activities(start, chunk)
            if not batch:
                break
            raw.extend(batch)
            print(f"  Fetched {len(raw)} activities so far...")
            if len(batch) < chunk:
                break
            start += chunk
            time.sleep(0.3)

    # Filter by date if requested
    if since:
        raw = [a for a in raw if (a.get("startTimeLocal") or "") >= since]

    print(f"Total activities: {len(raw)}")
    return raw


def _try(fn, *args, label="", **kwargs):
    """Call fn(*args, **kwargs) with retries, return {} / [] / None on failure."""
    for attempt in range(3):
        try:
            return fn(*args, **kwargs)
        except Exception as e:
            if attempt < 2:
                time.sleep(2 ** attempt)
            else:
                if label:
                    print(f"  WARNING: {label}: {e}")
    return None


def fetch_activity_details(api, activity_id: int) -> dict:
    """Download core details for a single activity (garminconnect 0.2.x API)."""
    result = _try(api.get_activity_details, activity_id, label=f"details {activity_id}")
    return result or {}


def fetch_activity_hr_zones(api, activity_id: int) -> list:
    """Fetch HR zone breakdown (seconds per zone) for a single activity."""
    result = _try(api.get_activity_hr_in_timezones, activity_id, label=f"hr_zones {activity_id}")
    return result or []


def fetch_activity_splits(api, activity_id: int) -> dict:
    """Fetch lap/split data for a single activity."""
    result = _try(api.get_activity_splits, activity_id, label=f"splits {activity_id}")
    return result or {}


def fetch_gpx_coords(api, activity_id: int) -> list:
    """Return [[lat, lon], ...] from GPX download, or [] on failure."""
    import re
    import garminconnect
    try:
        gpx_data = api.download_activity(
            activity_id,
            dl_fmt=garminconnect.Garmin.ActivityDownloadFormat.GPX,
        )
        if not gpx_data:
            return []
        text = gpx_data.decode("utf-8", errors="ignore")
        coords = re.findall(r'<trkpt lat="([\d.\-]+)" lon="([\d.\-]+)"', text)
        if len(coords) > 500:
            step = len(coords) // 500
            coords = coords[::step]
        return [[float(lat), float(lon)] for lat, lon in coords]
    except Exception:
        return []


def _km(meters) -> float | None:
    """Meters → km with one decimal. None only when Garmin gives nothing: a new pair has 0 km."""
    return None if meters is None else round(meters / 1000, 1)


def _gear_profile_id(api):
    """The user profile id get_gear() asks for.

    Recent garminconnect versions keep it after login; older ones only give it
    through the last used device, as the library's own example does.
    """
    profile_id = getattr(api, "profile_id", None)
    if profile_id:
        return profile_id
    device = _try(api.get_device_last_used, label="last used device")
    return device.get("userProfileNumber") if isinstance(device, dict) else None


def fetch_gear(api) -> dict | None:
    """Download the shoes registered in Garmin Connect, with their km and activities.

    Returns None if the gear list could not be fetched, so the previous gear.json is kept.
    """
    print("\nFetching shoes...")
    profile_id = _gear_profile_id(api)
    if not profile_id:
        print("  WARNING: gear: no user profile id, skipping shoes")
        return None

    raw = _try(api.get_gear, str(profile_id), label="gear")
    if not isinstance(raw, list):
        return None
    shoes = [g for g in raw if isinstance(g, dict) and g.get("uuid") and g.get("gearTypeName") == "Shoes"]

    # Older garminconnect versions spell it get_gear_ativities
    get_gear_activities = getattr(api, "get_gear_activities", None) or getattr(api, "get_gear_ativities", None)

    gear = []
    for g in shoes:
        uuid = g["uuid"]
        stats = _try(api.get_gear_stats, uuid, label=f"gear stats {uuid}") or {}
        total_activities = stats.get("totalActivities")

        # The activities of each pair: km per period and runs with two pairs at once.
        # If Garmin gives back fewer than it counts, the list is not trusted and stays empty.
        activity_ids = []
        acts = _try(get_gear_activities, uuid, label=f"gear activities {uuid}") if get_gear_activities else None
        if isinstance(acts, list):
            ids = [a["activityId"] for a in acts if isinstance(a, dict) and a.get("activityId")]
            if total_activities is None or len(ids) >= total_activities:
                activity_ids = sorted(set(ids), reverse=True)

        gear.append({
            "uuid": uuid,
            # displayName can be None or "": then the make and model as typed in Connect
            "name": g.get("displayName") or g.get("customMakeModel") or g.get("gearModelName") or "Zapatillas",
            "status": g.get("gearStatusName"),
            "dateBegin": (g.get("dateBegin") or "")[:10] or None,
            "dateEnd": (g.get("dateEnd") or "")[:10] or None,
            "maximumKm": _km(g.get("maximumMeters")),
            "totalKm": _km(stats.get("totalDistance")),
            "totalActivities": total_activities,
            "activityIds": activity_ids,
        })
        time.sleep(0.3)

    return {"syncedAt": datetime.now().isoformat(timespec="seconds"), "gear": gear}


def save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main():
    parser = argparse.ArgumentParser(description="Sync Garmin activities to local JSON")
    parser.add_argument("--limit", type=int, default=None, help="Max activities to sync (for testing)")
    parser.add_argument("--since", type=str, default=None, help="Only sync activities after this date (YYYY-MM-DD)")
    parser.add_argument("--no-gpx", action="store_true", help="Skip GPS data download (faster)")
    parser.add_argument("--no-wellness", action="store_true", help="Skip sleep, HRV and Body Battery download")
    args = parser.parse_args()

    from normalizer import normalize_summary, normalize_detail

    output_dir = Path(__file__).parent.parent / "public" / "data"
    output_dir.mkdir(parents=True, exist_ok=True)

    api = get_api()

    # Step 1: Get activity list
    raw_activities = fetch_activities(api, args.limit, args.since)

    # Step 2: Normalize summaries
    summaries = []
    for raw in raw_activities:
        try:
            s = normalize_summary(raw)
            if s.get("id"):
                summaries.append(s)
        except Exception as e:
            print(f"  WARNING: Failed to normalize activity {raw.get('activityId')}: {e}")

    # Save summary list immediately so the app can start loading
    save_json(output_dir / "activities.json", summaries)
    print(f"Saved {len(summaries)} activity summaries → public/data/activities.json")

    # Step 3: Fetch and save details for each activity
    print(f"\nFetching details for {len(summaries)} activities (rate-limited)...")
    for i, summary in enumerate(summaries):
        activity_id = summary["id"]
        detail_path = output_dir / f"activity_{activity_id}.json"

        if detail_path.exists():
            print(f"  [{i+1}/{len(summaries)}] {activity_id} — already cached, skipping")
            continue

        print(f"  [{i+1}/{len(summaries)}] Fetching {activity_id} ({summary.get('title', '')})...")

        details = fetch_activity_details(api, activity_id)
        hr_zones = fetch_activity_hr_zones(api, activity_id)
        splits = fetch_activity_splits(api, activity_id)
        gpx_coords = [] if args.no_gpx else fetch_gpx_coords(api, activity_id)

        try:
            full = normalize_detail(summary, details, hr_zones, splits, gpx_coords)
            save_json(detail_path, full)
        except Exception as e:
            print(f"  WARNING: Failed to process detail for {activity_id}: {e}")

        # Rate limiting — critical to avoid Garmin banning the account
        time.sleep(0.5)

    # Shoes — best-effort: a failure here never breaks the sync
    try:
        gear = fetch_gear(api)
        if gear is not None:
            save_json(output_dir / "gear.json", gear)
            print(f"Saved {len(gear['gear'])} shoes → public/data/gear.json")
    except Exception as e:
        print(f"  WARNING: gear: {e}")

    # Step 4: Compute and save global stats
    stats = compute_stats(summaries)
    save_json(output_dir / "stats.json", stats)
    print(f"\nSaved stats → public/data/stats.json")

    # Step 5: sleep, HRV, resting HR and Body Battery (best-effort: a failure never stops the sync)
    if not args.no_wellness:
        print("\nFetching wellness (sleep, HRV, Body Battery)...")
        try:
            from wellness import sync_wellness
            sync_wellness(api, output_dir / "wellness.json")
        except Exception as e:
            print(f"  WARNING: wellness: {e}")

    print("\nDone!")
    print("Run 'npm run dev' to open the app.")


def compute_stats(summaries: list) -> dict:
    """Compute global stats that don't change per-activity."""
    by_sport = {}
    for s in summaries:
        sport = s.get("sport", "other")
        by_sport.setdefault(sport, []).append(s)

    vo2max_history = [
        {"date": s["startTime"][:10], "value": s["vo2max"]}
        for s in summaries
        if s.get("vo2max")
    ]
    vo2max_history.sort(key=lambda x: x["date"])

    return {
        "totalActivities": len(summaries),
        "byType": {sport: len(acts) for sport, acts in by_sport.items()},
        "vo2maxHistory": vo2max_history,
        "syncedAt": __import__("datetime").datetime.now().isoformat(),
    }


if __name__ == "__main__":
    main()
