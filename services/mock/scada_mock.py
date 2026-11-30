"""Simulated SCADA feed for the demo (no real plant data, stdlib only).

Generates a deterministic 15-minute power series per inverter (clear-sky solar curve x capacity,
small seeded noise) and injects an output drop on one inverter. When the drop exceeds the
threshold it reports ``POST /api/v1/scada/anomaly``; the API then plans a drone mission over the
rows fed by that inverter and the drone simulator receives it (event-driven inspection).

    python3 services/mock/scada_mock.py --plant 1 --inverter INV-C          # report one anomaly
    python3 services/mock/scada_mock.py --plant 1 --dry-run                 # print the series only

Environment: API_URL (default http://localhost:8000), SCADA_EMAIL / SCADA_PASSWORD (an account
allowed to run missions; defaults to the demo drone-operator account and SEED_DEMO_PASSWORD).
"""

import argparse
import json
import math
import os
import random
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=5))  # Asia/Tashkent
INVERTER_KW = 830.0
DROP_THRESHOLD_PCT = 8.0


def clear_sky(t: datetime) -> float:
    """0..1 irradiance factor: sunrise 06:30, sunset 18:30 local (simple sine, good enough for a demo)."""
    h = t.hour + t.minute / 60
    return max(0.0, math.sin(math.pi * (h - 6.5) / 12.0)) ** 1.2


def series(day: datetime, inverters: list[str], faulty: str, fault_from: str, seed: int = 42) -> list[dict]:
    rng = random.Random(seed)
    start = day.replace(hour=0, minute=0, second=0, microsecond=0)
    fh, fm = map(int, fault_from.split(":"))
    out = []
    for i in range(96):
        t = start + timedelta(minutes=15 * i)
        expected = INVERTER_KW * clear_sky(t)
        row = {"time": t.isoformat(), "expected_kw": round(expected, 1)}
        for inv in inverters:
            actual = expected * (1 + rng.uniform(-0.02, 0.02))
            if inv == faulty and (t.hour, t.minute) >= (fh, fm):
                actual *= 0.82  # hotspot / string failure: about -18 %
            row[inv] = round(max(actual, 0.0), 1)
        out.append(row)
    return out


def first_anomaly(rows: list[dict], inverter: str) -> dict | None:
    for r in rows:
        if r["expected_kw"] > 50 and (1 - r[inverter] / r["expected_kw"]) * 100 >= DROP_THRESHOLD_PCT:
            return r
    return None


def _request(url: str, body: dict, token: str | None = None) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"}, method="POST")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read())


def _password() -> str:
    if os.environ.get("SCADA_PASSWORD"):
        return os.environ["SCADA_PASSWORD"]
    if os.environ.get("SEED_DEMO_PASSWORD"):
        return os.environ["SEED_DEMO_PASSWORD"]
    env = os.path.join(os.path.dirname(__file__), "..", "..", ".env")
    if os.path.exists(env):
        for line in open(env, encoding="utf-8"):
            if line.startswith("SEED_DEMO_PASSWORD="):
                return line.split("=", 1)[1].strip()
    sys.exit("Set SCADA_PASSWORD (or SEED_DEMO_PASSWORD)")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--plant", type=int, required=True)
    p.add_argument("--inverter", default="INV-C")
    p.add_argument("--inverters", default="INV-A,INV-B,INV-C,INV-D,INV-E,INV-F")
    p.add_argument("--fault-from", default="13:30", help="local time the drop starts")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    rows = series(datetime.now(TZ), args.inverters.split(","), args.inverter, args.fault_from)
    hit = first_anomaly(rows, args.inverter)
    if args.dry_run:
        for r in rows[24:76:4]:
            print(r["time"][11:16], r["expected_kw"], r[args.inverter])
        print("anomaly at", hit and hit["time"])
        return
    if hit is None:
        sys.exit("No anomaly in the simulated series")
    api = os.environ.get("API_URL", "http://localhost:8000").rstrip("/") + "/api/v1"
    email = os.environ.get("SCADA_EMAIL", "drone-sim@solar-intelligence.demo")
    token = _request(f"{api}/auth/login", {"email": email, "password": _password()})["access_token"]
    result = _request(f"{api}/scada/anomaly", {
        "plant_id": args.plant, "inverter": args.inverter, "expected_kw": hit["expected_kw"],
        "actual_kw": hit[args.inverter], "observed_at": hit["time"],
    }, token)
    print(f"{args.inverter}: -{result['drop_pct']}% at {hit['time'][11:16]} -> mission {result['mission']['code']} (rows {', '.join(result['mission']['rows'])})")


if __name__ == "__main__":
    main()
