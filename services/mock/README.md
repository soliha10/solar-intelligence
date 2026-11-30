# services/mock

Synthetic data generators for the demo. Everything here is SIMULATED and is labelled "ДЕМО-ДАННЫЕ" in the apps. The generators are stdlib only, need no network, use seed 42, and produce the same bytes on every run.

## `solar_mock`: demo portfolio dataset

```bash
cd services/mock
python3 -m solar_mock            # writes ../../data/mock/*.json   (make mock-data)
python3 -m solar_mock --check    # exit 1 if the committed fixtures differ from a fresh build (pytest runs this)
```

| File | Content |
|---|---|
| `catalog.json` | 3 fictional plants (СЭС-1 Навоийская 100 MW / 6 blocks, СЭС-2 Бухарская 45.5 MW / 4, СЭС-3 Самаркандская 60 MW / 5), inverters (block A -> `INV-A`), 4 O&M crews, the conditional tariff, the demo fault |
| `daily.json` | 2025-12-01 .. 2026-11-26, per plant per day: energy, weather-adjusted expected energy, losses by cause (soiling / defects / downtime, kWh), meteo (t min/max, wind, clouds, rain, dust index, dust storms), soiling level |
| `intraday.json` | the last 7 days at 15-min steps: GHI, ambient t, expected and actual kW per inverter. On the demo day 2026-11-26, `INV-C` of СЭС-1 loses 18 % from 13:30 (hotspot on PANEL-C06) |
| `history.json` | 12 monthly planned inspections per plant. Findings go normal -> anomaly -> repaired, each with an O&M work order, a crew and a repair date. Also lists cleanings (by schedule or Smart Cleaning at 5 % soiling loss) and inverter outages |

### Models (demo-grade, documented in `solar_mock/physics.py`)

- **Sun:** declination and hour angle, Haurwitz clear-sky GHI, Kasten-Czeplak cloud attenuation.
- **PV output:** capacity x GHI/1000 x temperature derate (-0.37 %/K on cell temperature) x 0.93 system factor x inverter efficiency.
- **Climate:** continental desert, cold cloudy winters, hot dusty summers, AR(1) temperature anomaly.
- **Soiling:** accumulates with the dust index plus dust storms. Rain of 3 mm or more washes 55 % off. A cleaning resets it, either on schedule (every 30-40 days) or by Smart Cleaning when the loss reaches 5 %.
- **Defect losses:** each open finding removes a fixed share of its block's output (`history.LOSS_FRACTION`), for example a HIGH hotspot 1.5 %. This is an assumption for the demo.
- **Money:** kWh x 900 so'm. This is a conditional tariff, shown in the UI as a demo estimate.

The November inspection and the drone's findings use the same simulated ground truth as the 3D twin (`solar_mock/simulation.py`, written to `twin.json`), so history, twin colours and missions agree. Historical defects are stored with `detection_source = DEMO` and no confidence.

Open-Meteo or pvlib could replace the weather and sun models (both free). The output format stays the same, and the demo never needs the internet.

## `scada_mock.py`: report one anomaly to the API (legacy)

This script needs the former HTTP API (`legacy/services/api`). In the browser version the same
trigger is `POST /scada/anomaly` of the in-browser backend, and the 60 s demo scenario plays it.

The script generates a 15-minute inverter power series with an injected drop. It then posts `POST /api/v1/scada/anomaly`, and the API plans an automatic drone mission (concept module 5, event-driven inspection). The E2E test uses it.

```bash
python3 services/mock/scada_mock.py --plant 1 --inverter INV-C          # report one anomaly
python3 services/mock/scada_mock.py --plant 1 --dry-run                 # print the series only
```

## 60 s demo scenario

`POST /api/v1/demo/scenario`, or the dashboard button "Демо-режим · 60 с", plays the following on СЭС-1:

1. SCADA stream and the INV-C drop;
2. `scada.anomaly` and an automatic mission over row C;
3. a server-side flight along the mission waypoints (the twin follows the telemetry);
4. the hotspot on PANEL-C06 (`detection_source = DEMO`, from the simulated ground truth, not the AI model);
5. the O&M work order assigned to a crew;
6. the PDF report;
7. a loss estimate.

See `services/api/app/demo/scenario.py`.
