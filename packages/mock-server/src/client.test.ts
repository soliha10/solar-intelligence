// The page-side client against an in-process host (the SharedWorker fallback path): axios adapter,
// error mapping, channel subscriptions and file URL resolution.
import axios, { AxiosError } from "axios";
import type { MissionDetail, TwinData } from "@si/contracts/twin";
import { mockAdapter, subscribe } from "./client";
import { DEMO_PASSWORD } from "./seed";

const http = axios.create({ baseURL: "/api/v1", adapter: mockAdapter });

async function login(email: string) {
  const { data } = await http.post<{ access_token: string }>("/auth/login", { email, password: DEMO_PASSWORD });
  return { Authorization: `Bearer ${data.access_token}` };
}

describe("mock client", () => {
  it("serves the REST contract through axios and maps errors to AxiosError", async () => {
    const headers = await login("manager@solar-intelligence.demo");
    const twin = await http.get<TwinData>("/plants/1/twin", { headers });
    expect(twin.status).toBe(200);
    expect(twin.data.layout.rows).toBe(6);
    const page = await http.get("/defects", { headers, params: { page_size: 5, sort: "-severity", status: undefined } });
    expect(page.data.items).toHaveLength(5);

    const err = await http.get("/plants/999", { headers }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AxiosError);
    expect((err as AxiosError<{ detail: string }>).response?.status).toBe(404);
    expect((err as AxiosError<{ detail: string }>).response?.data.detail).toBe("СЭС не найдена");
    const unauth = await http.get("/plants").catch((e: AxiosError) => e.response?.status);
    expect(unauth).toBe(401);
  });

  it("delivers channel events and refuses the drone-sim channel to non-pilots", async () => {
    const headers = await login("manager@solar-intelligence.demo");
    const token = headers.Authorization.slice(7);
    const events: { type: string }[] = [];
    const states: number[] = [];
    const stop = subscribe("drone-sim", token, (m) => events.push(m as { type: string }), (s) => states.push(s));
    await new Promise((r) => setTimeout(r, 20));
    expect(states).toEqual([200]);
    const mission = await http.post<MissionDetail>("/missions", { plant_id: 2, rows: ["A"] }, { headers });
    await new Promise((r) => setTimeout(r, 20));
    expect(events.map((e) => e.type)).toContain("mission.assigned");
    expect(mission.data.code).toMatch(/^MSN-\d{4}$/);
    stop();

    const om = (await login("om@solar-intelligence.demo")).Authorization.slice(7);
    const refused: number[] = [];
    subscribe("drone-sim", om, () => undefined, (s) => refused.push(s));
    await new Promise((r) => setTimeout(r, 20));
    expect(refused).toEqual([403]);
  });

  it("uploads multipart captures and turns stored file URLs into object URLs", async () => {
    const headers = await login("drone-sim@solar-intelligence.demo");
    const created = await http.post<MissionDetail>("/missions", { plant_id: 3, rows: ["B"] }, { headers });
    await http.post(`/missions/${created.data.id}/start`, undefined, { headers });
    const wp = created.data.waypoints.find((w) => w.kind === "INSPECT")!;
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 2, 128, 2, 128, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1, 0xff, 0xd9])], { type: "image/jpeg" });
    const form = new FormData();
    form.append("waypoint_id", String(wp.id));
    form.append("rgb", jpeg, "rgb.jpg");
    form.append("thermal", jpeg, "thermal.jpg");
    form.append("panel_bbox", "173,71,467,569");
    let progress = 0;
    const res = await http.post(`/missions/${created.data.id}/captures`, form, { headers, onUploadProgress: (e) => (progress = e.loaded) });
    expect(res.data.status).toBe("PROCESSED");
    expect(res.data.rgb_url).toMatch(/^blob:/);
    expect(progress).toBeGreaterThan(0);
  });
});
