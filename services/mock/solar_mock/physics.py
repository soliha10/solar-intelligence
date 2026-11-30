"""Simple, documented solar and weather models (stdlib only, deterministic).

- Sun position: declination + hour angle (Cooper's formula), no refraction.
- Clear-sky GHI: Haurwitz model, GHI = 1098 * cos(z) * exp(-0.057 / cos(z)) W/m2.
- Clouds: Kasten-Czeplak attenuation, GHI = GHI_clear * (1 - 0.75 * N^3.4).
- PV output: capacity * GHI/1000 * temperature derate (-0.37 %/K of cell temperature over 25 C)
  * system factor 0.93 * inverter efficiency. Cell temperature = ambient + GHI/800 * 25 (NOCT-like).

These are demo-grade approximations; pvlib can replace them without changing the output format.
"""

import math
import random
from datetime import date

SYSTEM_FACTOR = 0.93
TEMP_COEFF = -0.0037


def day_of_year(d: date) -> int:
    return d.timetuple().tm_yday


def cos_zenith(lat_deg: float, lon_deg: float, d: date, hour_local: float, tz_offset_h: float) -> float:
    n = day_of_year(d)
    decl = math.radians(23.44) * math.sin(2 * math.pi * (284 + n) / 365)
    # Solar time: local clock corrected for the longitude offset from the zone meridian.
    solar_h = hour_local + (lon_deg - 15 * tz_offset_h) / 15
    ha = math.radians(15 * (solar_h - 12))
    lat = math.radians(lat_deg)
    return math.sin(lat) * math.sin(decl) + math.cos(lat) * math.cos(decl) * math.cos(ha)


def ghi_clear(cz: float) -> float:
    return 0.0 if cz <= 0.01 else 1098 * cz * math.exp(-0.057 / cz)


def cloud_attenuation(cover: float) -> float:
    return 1 - 0.75 * cover**3.4


def pv_kw(capacity_kw: float, ghi: float, t_amb: float, inverter_eff: float) -> float:
    if ghi <= 0:
        return 0.0
    t_cell = t_amb + ghi / 800 * 25
    return capacity_kw * ghi / 1000 * (1 + TEMP_COEFF * (t_cell - 25)) * SYSTEM_FACTOR * inverter_eff


def season(d: date) -> float:
    """0 in mid-January, 1 in mid-July."""
    return 0.5 - 0.5 * math.cos(2 * math.pi * (day_of_year(d) - 15) / 365)


def daily_weather(rng: random.Random, d: date, prev_anomaly: float) -> dict:
    """Continental desert climate: cold cloudy winters, hot dry dusty summers."""
    s = season(d)
    anomaly = 0.7 * prev_anomaly + rng.gauss(0, 1.6)  # AR(1) temperature anomaly
    t_mean = 1.0 + 30.0 * s + anomaly
    amp = 6.0 + 3.5 * s
    p_cloudy = 0.45 - 0.40 * s
    cloudy = rng.random() < p_cloudy
    cover = rng.uniform(0.35, 0.95) if cloudy else rng.uniform(0.0, 0.15)
    rain = round(rng.uniform(1, 12), 1) if cloudy and rng.random() < 0.55 * (1 - s) else 0.0
    storm = rng.random() < (0.01 + 0.06 * s)
    dust = min(1.0, 0.15 + 0.35 * s + rng.uniform(-0.08, 0.08) + (0.5 if storm else 0.0))
    wind = round(2.5 + rng.uniform(0, 2.5) + (rng.uniform(8, 12) if storm else 0.0), 1)
    return {
        "anomaly": anomaly,
        "t_mean": t_mean,
        "t_min": round(t_mean - amp, 1),
        "t_max": round(t_mean + amp, 1),
        "cloud": round(cover, 2),
        "rain_mm": rain,
        "dust_index": round(dust, 2),
        "dust_storm": storm,
        "wind_ms": wind,
    }


def t_amb_at(weather: dict, hour: float) -> float:
    amp = (weather["t_max"] - weather["t_min"]) / 2
    return weather["t_mean"] + amp * math.sin(2 * math.pi * (hour - 9) / 24)
