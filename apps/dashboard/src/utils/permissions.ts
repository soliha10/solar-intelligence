import type { UserRole } from "@si/contracts/api";

/**
 * Mirrors app/core/permissions.py. Used only to hide controls the user cannot use;
 * the backend enforces every rule independently.
 */
export type Action =
  | "plant:write"
  | "plant:delete"
  | "inspection:write"
  | "image:upload"
  | "diagnostics:run"
  | "defect:write"
  | "task:create"
  | "task:manage"
  | "task:work"
  | "report:generate"
  | "user:manage"
  | "mission:run";

const PERMISSIONS: Record<Action, UserRole[]> = {
  "plant:write": ["ADMIN", "PLANT_MANAGER"],
  "plant:delete": ["ADMIN", "PLANT_MANAGER"],
  "inspection:write": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
  "image:upload": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
  "diagnostics:run": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "defect:write": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "task:create": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "task:manage": ["ADMIN", "PLANT_MANAGER"],
  "task:work": ["ADMIN", "PLANT_MANAGER", "OM_SPECIALIST"],
  "report:generate": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "user:manage": ["ADMIN"],
  "mission:run": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
};

export function can(role: UserRole | undefined, action: Action): boolean {
  return !!role && PERMISSIONS[action].includes(role);
}
