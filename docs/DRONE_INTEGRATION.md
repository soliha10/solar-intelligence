# Drone simulation & future hardware integration

**Nothing in this MVP controls a physical aircraft.** Missions are flown by a deterministic,
browser-based `SimulatedDroneController` inside the Three.js digital twin.

## Current architecture

```
Backend (source of truth)                    Browser (TwinPage)
────────────────────────                     ─────────────────────────────────────────
POST /missions            → waypoints  ───▶  SimulatedDroneController.load(waypoints)
POST /missions/{id}/start → RUNNING    ──WS─▶ controller.startMission()
POST …/pause|resume|return-home|stop   ──WS─▶ controller obeys mission.status
                                       ◀──── POST /missions/{id}/telemetry  (~1 Hz)
                                       ◀──── POST /missions/{id}/captures   (per INSPECT waypoint:
                                               RGB + thermal render of the twin, panel_bbox)
capture → ai-service /detect → defects → panel condition
                                       ──WS─▶ capture.processed / defect.created / panel.updated
                                       ◀──── POST /missions/{id}/complete   (after LAND)
```

* Waypoints are generated server-side (`packages/mock-server/src/geometry.ts`, formerly `services/api/app/twin/geometry.py`, spec §2): HOME → TAKEOFF →
  serpentine TRANSIT/INSPECT per row → RETURN → LAND.
* Mission controls change the **backend** status; the controller follows the broadcast status, so
  the state is consistent across tabs and survives a page reload (the twin re-loads the active
  mission and resumes from the last reported waypoint).
* Captures are idempotent per waypoint and uploaded with retry/backoff; the backend retries the AI
  service and marks the capture/waypoint `FAILED` if inference stays unavailable.

## `DroneController` interface (frontend `src/drone/`)

| Method | Simulated behaviour | Real-drone (MAVLink) mapping |
|---|---|---|
| `startMission()` | arm, vertical take-off, follow waypoints | upload mission (`MISSION_COUNT` / `MISSION_ITEM_INT`), `MAV_CMD_COMPONENT_ARM_DISARM`, `MAV_CMD_MISSION_START` |
| `pauseMission()` | hold position | `MAV_CMD_DO_PAUSE_CONTINUE` (0) or switch to HOLD/LOITER |
| `resumeMission()` | continue | `MAV_CMD_DO_PAUSE_CONTINUE` (1) |
| `returnToHome()` | skip remaining INSPECT, fly to pad, land | `MAV_CMD_NAV_RETURN_TO_LAUNCH` |
| `stopMission()` | abort, descend and land in place | `MAV_CMD_NAV_LAND` at current position (never a motor kill) |
| `getTelemetry()` | position, heading, altitude, speed, simulated battery | `GLOBAL_POSITION_INT`, `ATTITUDE`, `VFR_HUD`, `BATTERY_STATUS` |
| capture at waypoint | offscreen render (RGB + thermal pass) | `MAV_CMD_IMAGE_START_CAPTURE` / camera SDK; gimbal via `MAV_CMD_DO_MOUNT_CONTROL` |

`MavlinkDroneController` is a stub that implements the interface and throws "not implemented".

## Plan for PX4 SITL + Gazebo (optional, not required by the MVP)

1. Run PX4 SITL with Gazebo (`make px4_sitl gz_x500`) and a solar-farm world generated from the
   same layout constants (`/plants/{id}/twin`).
2. Add a small **drone gateway** service (Python, `pymavlink` or MAVSDK) that converts scene
   coordinates to local NED / WGS84 (plant origin + `offset_to_latlon`), uploads the mission,
   streams telemetry to `POST /missions/{id}/telemetry`, and forwards camera frames to
   `POST /missions/{id}/captures`.
3. The frontend switches from `SimulatedDroneController` to a `GatewayDroneController` that only
   visualises telemetry - the backend contract does not change.
4. Real hardware adds geofencing, pre-flight checks, failsafes, airspace authorisation and a human
   pilot in command. None of these exist in the MVP.
