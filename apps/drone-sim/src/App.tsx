import { lazy, Suspense, useEffect, useState } from "react";
import { setUnauthorizedHandler, tokenStore } from "@si/twin-core/services/http";
import { useTwinStore, type LiveEvent, type ViewMode } from "@si/twin-core/store/twinStore";
import { LanguageSwitcher } from "@si/twin-core/i18n/LanguageSwitcher";
import { CONNECTION_LABEL, DEFECT_LABEL, MISSION_STATUS_LABEL, PHASE_LABEL, SEVERITY_LABEL } from "./labels";
import { tr, useT } from "./i18n";
import { intlLocale, useLocale } from "@si/twin-core/i18n";
import { Login } from "./Login";
import { useDroneSim, type HangarState } from "./useDroneSim";

const TwinScene = lazy(() => import("@si/twin-core/three/TwinScene"));

const VIEWS: [ViewMode, "view.normal" | "view.inspection" | "view.thermal"][] = [
  ["normal", "view.normal"],
  ["inspection", "view.inspection"],
  ["thermal", "view.thermal"],
];

function fmtEta(s: number | undefined) {
  if (s === undefined || !Number.isFinite(s)) return "-";
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(Math.round(s % 60)).padStart(2, "0")}`;
}

function TopBar({ link }: { link: keyof typeof CONNECTION_LABEL }) {
  const t = useT();
  const twin = useTwinStore((s) => s.twin);
  const online = link === "open";
  return (
    <header className="pointer-events-auto flex items-center justify-between gap-4 px-6 pt-5">
      <div className="flex items-center gap-3 rounded-xl bg-[linear-gradient(90deg,rgba(36,74,230,.95),rgba(30,62,200,.8))] px-4 py-2 font-semibold shadow-lg">
        <span className="h-2.5 w-2.5 rounded-full bg-[#7fe3ff] shadow-[0_0_12px_#7fe3ff]" />
        {t("top.title")}{twin ? ` · ${twin.plant.name}` : ""}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <LanguageSwitcher />
        <span className="rounded-md border border-amber-300/50 bg-amber-300/10 px-2 py-1 text-xs font-bold tracking-wider text-amber-200">{t("top.demo")}</span>
        <span className="glass flex items-center gap-2 px-3 py-1.5" data-testid="link-state">
          <span className={`h-2 w-2 rounded-full ${online ? "bg-ok" : "bg-red-400"}`} />
          {t("top.link", { state: CONNECTION_LABEL[link] })}
        </span>
      </div>
    </header>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between border-t border-line py-1.5 text-sm">
      <span className="text-soft">{k}</span>
      <b className="tabular-nums">{v}</b>
    </div>
  );
}

function MissionCard({ hangar }: { hangar: HangarState }) {
  const tt = useT();
  const mission = useTwinStore((s) => s.mission);
  const twin = useTwinStore((s) => s.twin);
  const t = useTwinStore((s) => s.telemetry);
  const local = useTwinStore((s) => s.local);
  if (!mission)
    return (
      <div className="glass w-[330px] p-5" data-testid="hangar">
        <p className="text-xs font-semibold tracking-[.16em] text-soft">DJI DOCK 3</p>
        <p className="mt-2 text-lg font-bold">{tt("hangar.title")}</p>
        <p className="mt-1 text-sm text-soft">{tt("hangar.hint")}</p>
      </div>
    );
  const progress = Math.round((local?.progress ?? (mission.total_panels ? mission.scanned_panels / mission.total_panels : 0)) * 100);
  return (
    <div className="glass w-[330px] p-5" data-testid="mission-card">
      <p className="text-xs font-semibold tracking-[.16em] text-soft">{tt("mission.title", { drone: twin?.drone.name ?? tt("mission.drone") })}</p>
      <div className="mt-1 flex items-baseline justify-between">
        <span className="text-2xl font-extrabold">{mission.code}</span>
        <span className="text-sm font-semibold text-[#7fe3ff]" data-testid="mission-status">
          {hangar === "preparing" ? tt("mission.opening") : MISSION_STATUS_LABEL[mission.status]}
        </span>
      </div>
      <div className="my-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a52e6,#7fe3ff)]" style={{ width: `${progress}%` }} />
      </div>
      <Stat k={tt("mission.phase")} v={local ? PHASE_LABEL[local.phase] ?? local.phase : "-"} />
      <Stat k={tt("mission.rows")} v={mission.rows.join(", ")} />
      <Stat k={tt("mission.scanned")} v={`${t?.scanned_panels ?? mission.scanned_panels} / ${mission.total_panels}`} />
      <Stat k={tt("mission.altSpeed")} v={t ? tt("mission.altSpeedValue", { alt: t.altitude.toFixed(1), speed: t.speed.toFixed(1) }) : "-"} />
      <Stat k={tt("mission.battery")} v={t ? `${Math.round(t.battery_pct)} %` : "-"} />
      <Stat k={tt("mission.eta")} v={fmtEta(local?.etaSeconds)} />
    </div>
  );
}

function Captures() {
  const t = useT();
  const captures = useTwinStore((s) => s.captures);
  if (captures.length === 0) return null;
  return (
    <div className="glass w-[360px] p-4" data-testid="captures">
      <p className="mb-3 text-xs font-semibold tracking-[.16em] text-soft">{t("captures.title")}</p>
      <ul className="space-y-2">
        {captures.slice(0, 4).map((c) => {
          const top = c.detections[0];
          return (
            <li key={c.waypointId} className="flex items-center gap-3">
              <div className="flex shrink-0 gap-1">
                {c.rgbUrl && <img src={c.rgbUrl} alt="" className="h-11 w-16 rounded object-cover" />}
                {c.thermalUrl && <img src={c.thermalUrl} alt="" className="h-11 w-16 rounded object-cover" />}
              </div>
              <div className="min-w-0 text-sm">
                <b>{t("captures.panel", { code: c.panelCode })}</b>
                <p className={top ? "text-[#ffb066]" : c.status === "failed" ? "text-red-300" : "text-soft"}>
                  {c.status === "uploading"
                    ? t("captures.uploading")
                    : c.status === "failed"
                      ? t("captures.failed")
                      : top
                        ? t("captures.found", { defect: DEFECT_LABEL[top.defect_type], conf: top.confidence.toFixed(2).replace(".", ",") })
                        : t("captures.normal")}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function describe(e: LiveEvent) {
  switch (e.type) {
    case "mission.assigned":
      return tr("log.assigned", { code: e.missionCode ?? "" });
    case "mission.status":
      return `${e.missionCode}: ${e.status ? MISSION_STATUS_LABEL[e.status as keyof typeof MISSION_STATUS_LABEL] : ""}`;
    case "capture.processed":
      return tr("log.processed", { panel: e.panelCode ?? "" });
    case "defect.created":
      return tr("log.defect", {
        defect: e.defectType ? DEFECT_LABEL[e.defectType as keyof typeof DEFECT_LABEL] : tr("log.defectFallback"),
        panel: e.panelCode ?? "",
        severity: SEVERITY_LABEL[e.severity ?? ""] ?? e.severity ?? "",
      });
    case "task.created":
      return tr("log.task", { panel: e.panelCode ?? "" });
    case "defect.verified":
      return tr(e.status === "CLEARED" ? "log.verifiedCleared" : "log.verifiedPersists", { panel: e.panelCode ?? "", mission: e.missionCode ?? "" });
    case "scada.anomaly":
      return tr("log.scada", { inverter: e.inverter ?? "", drop: e.dropPct ?? "" });
    default:
      return e.type;
  }
}

function EventLog() {
  const t = useT();
  const events = useTwinStore((s) => s.events);
  return (
    <div className="glass max-h-[190px] w-[420px] overflow-hidden p-4" data-testid="event-log">
      <p className="mb-2 text-xs font-semibold tracking-[.16em] text-soft">{t("log.title")}</p>
      {events.length === 0 ? (
        <p className="text-sm text-soft">{t("log.empty")}</p>
      ) : (
        <ol className="space-y-1 text-[13px]">
          {events.slice(0, 7).map((e) => (
            <li key={e.id} className={e.type === "defect.created" ? "text-[#ffb066]" : ""}>
              <span className="mr-2 font-mono text-soft">{new Date(e.ts).toLocaleTimeString(intlLocale())}</span>
              {describe(e)}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ViewSwitch() {
  const t = useT();
  const view = useTwinStore((s) => s.viewMode);
  const setView = useTwinStore((s) => s.setViewMode);
  const follow = useTwinStore((s) => s.followDrone);
  const setFollow = useTwinStore((s) => s.setFollowDrone);
  return (
    <div className="glass flex gap-1 p-1 text-sm">
      {VIEWS.map(([v, label]) => (
        <button key={v} onClick={() => setView(v)} className={`cursor-pointer rounded-lg px-3 py-1.5 ${view === v ? "bg-[#2a52e6] font-semibold" : "text-soft"}`}>
          {t(label)}
        </button>
      ))}
      <button onClick={() => setFollow(!follow)} className={`cursor-pointer rounded-lg px-3 py-1.5 ${follow ? "bg-[#2a52e6] font-semibold" : "text-soft"}`}>
        {t("view.follow")}
      </button>
    </div>
  );
}

function Simulator() {
  useLocale(); // label maps follow the language: re-render the overlays (the 3D scene keeps flying)
  const { link, hangar } = useDroneSim();
  const loaded = useTwinStore((s) => s.twin !== null);
  return (
    <div className="relative h-full overflow-hidden">
      <div className="absolute inset-0">
        {loaded && (
          <Suspense fallback={null}>
            <TwinScene mode="pilot" />
          </Suspense>
        )}
      </div>
      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <TopBar link={link} />
        <div className="flex flex-1 items-start justify-between p-6">
          <div className="pointer-events-auto space-y-3">
            <MissionCard hangar={hangar} />
          </div>
          <div className="pointer-events-auto">
            <Captures />
          </div>
        </div>
        <div className="pointer-events-auto flex items-end justify-between gap-4 p-6">
          <EventLog />
          <ViewSwitch />
        </div>
      </div>
    </div>
  );
}

export function App() {
  const [authed, setAuthed] = useState(() => !!tokenStore.get());
  // An expired or revoked token (e.g. after the demo data is reset) sends the operator back to sign-in.
  useEffect(() => {
    setUnauthorizedHandler(() => setAuthed(false));
    return () => setUnauthorizedHandler(null);
  }, []);
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  return <Simulator />;
}
