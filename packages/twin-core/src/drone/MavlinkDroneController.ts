import type { ControllerEventName, ControllerEvents, ControllerTelemetry, DroneController } from "./DroneController";

const NOT_IMPLEMENTED = "MavlinkDroneController is not implemented - see docs/ARCHITECTURE.md (future hardware integration).";

/**
 * Placeholder for a real-aircraft adapter (PX4 / ArduPilot over MAVLink). NOT IMPLEMENTED.
 * The browser never talks to an aircraft directly; a backend bridge (e.g. MAVSDK / pymavlink,
 * tested first against PX4 SITL + Gazebo) would expose the same operations:
 *
 * | Interface          | MAVLink                                                                     |
 * |--------------------|-----------------------------------------------------------------------------|
 * | upload mission     | MISSION_COUNT → MISSION_ITEM_INT per waypoint (MAV_CMD_NAV_WAYPOINT with    |
 * |                    | hold time for INSPECT, MAV_CMD_DO_MOUNT_CONTROL / DO_SET_ROI for look_at,    |
 * |                    | MAV_CMD_IMAGE_START_CAPTURE for captures), local NED converted to WGS84      |
 * | startMission       | arm (MAV_CMD_COMPONENT_ARM_DISARM), MAV_CMD_NAV_TAKEOFF, MAV_CMD_MISSION_START|
 * | pauseMission       | MAV_CMD_DO_PAUSE_CONTINUE (0) / switch to HOLD (LOITER)                        |
 * | resumeMission      | MAV_CMD_DO_PAUSE_CONTINUE (1)                                                 |
 * | returnToHome       | MAV_CMD_NAV_RETURN_TO_LAUNCH                                                  |
 * | stopMission        | MAV_CMD_NAV_LAND at current position                                          |
 * | getTelemetry       | GLOBAL_POSITION_INT, ATTITUDE, VFR_HUD, BATTERY_STATUS, MISSION_CURRENT       |
 */
export class MavlinkDroneController implements DroneController {
  startMission(): void {
    throw new Error(NOT_IMPLEMENTED);
  }
  pauseMission(): void {
    throw new Error(NOT_IMPLEMENTED);
  }
  resumeMission(): void {
    throw new Error(NOT_IMPLEMENTED);
  }
  stopMission(): void {
    throw new Error(NOT_IMPLEMENTED);
  }
  returnToHome(): void {
    throw new Error(NOT_IMPLEMENTED);
  }
  getTelemetry(): ControllerTelemetry {
    throw new Error(NOT_IMPLEMENTED);
  }
  on<E extends ControllerEventName>(_event: E, _cb: (payload: ControllerEvents[E]) => void): () => void {
    throw new Error(NOT_IMPLEMENTED);
  }
}
