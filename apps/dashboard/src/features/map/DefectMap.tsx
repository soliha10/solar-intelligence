import type { FeatureCollection, Point, Polygon } from "geojson";
import maplibregl, { type GeoJSONSource } from "maplibre-gl";
import { MapPinOff } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoPolygon, MapDefect, PlantMap } from "@si/contracts/api";
import { t, useT } from "@/i18n";
import { cn } from "@/utils/cn";
import { DEFECT_TYPE_LABEL, SEVERITIES, SEVERITY_COLOR, SEVERITY_LABEL } from "@si/twin-core/utils/labels";

export interface MapPlantMarker {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
}

export interface DefectMapProps {
  defects: MapDefect[];
  /** [lon, lat] used when there is nothing else to fit to. */
  center?: [number, number];
  boundary?: GeoPolygon | null;
  plants?: MapPlantMarker[];
  imagePoints?: PlantMap["image_points"];
  onSelectDefect?: (id: number) => void;
  className?: string;
}

// Free, key-less vector basemap (OpenStreetMap data). Override with VITE_MAP_STYLE_URL.
const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";
// Override when using a custom style whose glyph server lacks this font.
const LABEL_FONT = (import.meta.env.VITE_MAP_LABEL_FONT as string | undefined) || "Noto Sans Regular";

export function mapStyle(): string {
  const url = import.meta.env.VITE_MAP_STYLE_URL as string | undefined;
  return url && url.trim() ? url : DEFAULT_STYLE_URL;
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const NO_PLANTS: MapPlantMarker[] = [];
const NO_IMAGES: PlantMap["image_points"] = [];

function defectsGeoJson(defects: MapDefect[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: defects
      .filter((d) => d.latitude !== null && d.longitude !== null)
      .map((d) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [d.longitude as number, d.latitude as number] },
        properties: { id: d.id, severity: d.severity },
      })),
  };
}

function pointsGeoJson(items: { longitude: number; latitude: number; id: number; name?: string }[]): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: items.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
      properties: { id: p.id, name: p.name ?? "" },
    })),
  };
}

function boundaryGeoJson(boundary?: GeoPolygon | null): FeatureCollection<Polygon> | FeatureCollection {
  if (!boundary) return EMPTY;
  return { type: "FeatureCollection", features: [{ type: "Feature", geometry: boundary, properties: {} }] };
}

function computeBounds(coords: [number, number][]): [[number, number], [number, number]] | null {
  if (!coords.length) return null;
  let [minX, minY] = coords[0];
  let [maxX, maxY] = coords[0];
  for (const [x, y] of coords) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}

/** Popup content built with DOM APIs (no innerHTML) so record text cannot inject markup. */
function popupContent(d: MapDefect, onSelect?: (id: number) => void): HTMLElement {
  const root = document.createElement("div");
  root.className = "min-w-52 max-w-64 space-y-1.5 text-xs";
  const title = document.createElement("p");
  title.className = "text-sm font-semibold text-foreground";
  title.textContent = d.title;
  root.appendChild(title);

  const row = (label: string, value: string, color?: string) => {
    const p = document.createElement("p");
    p.className = "text-muted";
    const strong = document.createElement("span");
    strong.className = "text-subtle";
    strong.textContent = `${label}: `;
    const v = document.createElement("span");
    v.textContent = value;
    v.className = "text-foreground";
    if (color) v.style.color = color;
    p.append(strong, v);
    root.appendChild(p);
  };
  row(t("map.popup.category"), DEFECT_TYPE_LABEL[d.defect_type]);
  row(t("map.popup.severity"), SEVERITY_LABEL[d.severity], SEVERITY_COLOR[d.severity]);
  row(t("map.popup.plant"), d.plant_name);
  row(t("map.popup.inspection"), d.inspection_title);
  if (d.detection_source === "DEMO") {
    const tag = document.createElement("span");
    tag.className =
      "inline-block rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-400";
    tag.textContent = t("map.popup.demo");
    root.appendChild(tag);
  }
  if (onSelect) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "mt-1 block w-full cursor-pointer rounded-md bg-primary px-2 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover";
    btn.textContent = t("map.popup.more");
    btn.addEventListener("click", () => onSelect(d.id));
    root.appendChild(btn);
  }
  return root;
}

export function DefectMap({ defects, center, boundary, plants = NO_PLANTS, imagePoints = NO_IMAGES, onSelectDefect, className }: DefectMapProps) {
  const tr = useT();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Latest props for event handlers registered once.
  const defectsRef = useRef(defects);
  const selectRef = useRef(onSelectDefect);
  defectsRef.current = defects;
  selectRef.current = onSelectDefect;

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: mapStyle(),
        center: center ?? [65, 41],
        zoom: center ? 13 : 4,
        attributionControl: { compact: true },
      });
    } catch {
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("error", (e) => {
      // Tile errors are non-fatal; only a WebGL context failure prevents rendering.
      if (String(e.error?.message ?? "").toLowerCase().includes("webgl")) setFailed(true);
    });
    map.on("load", () => {
      map.addSource("boundary", { type: "geojson", data: EMPTY });
      map.addSource("images", { type: "geojson", data: EMPTY });
      map.addSource("plants", { type: "geojson", data: EMPTY });
      map.addSource("defects", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "boundary-fill", type: "fill", source: "boundary", paint: { "fill-color": "#4f7cff", "fill-opacity": 0.08 } });
      map.addLayer({
        id: "boundary-line",
        type: "line",
        source: "boundary",
        paint: { "line-color": "#4f7cff", "line-width": 1.5, "line-dasharray": [2, 1.5] },
      });
      map.addLayer({
        id: "images",
        type: "circle",
        source: "images",
        paint: { "circle-radius": 3, "circle-color": "#8b98ad", "circle-opacity": 0.55 },
      });
      map.addLayer({
        id: "plants",
        type: "circle",
        source: "plants",
        paint: {
          "circle-radius": 8,
          "circle-color": "#0f1624",
          "circle-stroke-color": "#38bdf8",
          "circle-stroke-width": 2.5,
        },
      });
      map.addLayer({
        id: "plants-label",
        type: "symbol",
        source: "plants",
        // The font must exist on the style's glyph server, otherwise the whole source fails to render.
        layout: { "text-field": ["get", "name"], "text-font": [LABEL_FONT], "text-size": 11, "text-offset": [0, 1.4], "text-anchor": "top" },
        paint: { "text-color": "#e6ebf2", "text-halo-color": "#0a0f1a", "text-halo-width": 1.5 },
      });
      map.addLayer({
        id: "defects",
        type: "circle",
        source: "defects",
        paint: {
          "circle-radius": 7,
          "circle-color": [
            "match",
            ["get", "severity"],
            "CRITICAL",
            SEVERITY_COLOR.CRITICAL,
            "HIGH",
            SEVERITY_COLOR.HIGH,
            "MEDIUM",
            SEVERITY_COLOR.MEDIUM,
            SEVERITY_COLOR.LOW,
          ],
          "circle-stroke-color": "#0a0f1a",
          "circle-stroke-width": 2,
        },
      });
      map.on("click", "defects", (e) => {
        const id = Number(e.features?.[0]?.properties?.id);
        const defect = defectsRef.current.find((d) => d.id === id);
        if (!defect || defect.latitude === null || defect.longitude === null) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 10, maxWidth: "280px" })
          .setLngLat([defect.longitude, defect.latitude])
          .setDOMContent(popupContent(defect, selectRef.current))
          .addTo(map);
      });
      map.on("mouseenter", "defects", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "defects", () => (map.getCanvas().style.cursor = ""));
      setReady(true);
    });
    // Keep the canvas in sync with its container (tabs, sidebars, responsive layout).
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => map.resize()) : null;
    if (containerRef.current) observer?.observe(containerRef.current);
    return () => {
      observer?.disconnect();
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // The map instance is created once; data updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = useMemo(
    () => ({
      defects: defectsGeoJson(defects),
      plants: pointsGeoJson(plants),
      images: pointsGeoJson(imagePoints),
      boundary: boundaryGeoJson(boundary),
    }),
    [defects, plants, imagePoints, boundary],
  );

  // Push data into sources whenever props change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("defects") as GeoJSONSource | undefined)?.setData(data.defects);
    (map.getSource("plants") as GeoJSONSource | undefined)?.setData(data.plants);
    (map.getSource("images") as GeoJSONSource | undefined)?.setData(data.images);
    (map.getSource("boundary") as GeoJSONSource | undefined)?.setData(data.boundary);
    popupRef.current?.remove();
  }, [data, ready]);

  // Re-fit only when the set of mapped coordinates actually changes (not on every render).
  const coords = useMemo<[number, number][]>(
    () => [
      ...data.defects.features.map((f) => f.geometry.coordinates as [number, number]),
      ...data.plants.features.map((f) => f.geometry.coordinates as [number, number]),
      ...data.images.features.map((f) => f.geometry.coordinates as [number, number]),
      ...(boundary?.coordinates[0]?.map((c) => [c[0], c[1]] as [number, number]) ?? []),
    ],
    [data, boundary],
  );
  const fitKey = coords.length ? coords.map((c) => c.join(",")).join(";") : center?.join(",") ?? "";
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.resize(); // container may have been laid out after the map was created
    const bounds = computeBounds(coords);
    const [[w, s], [e, n]] = bounds ?? [[0, 0], [0, 0]];
    // A single point (or a cluster a few metres wide) has no meaningful extent: centre on it instead.
    if (bounds && (e - w > 0.002 || n - s > 0.002)) {
      // Extra bottom padding keeps markers clear of the legend overlay (bottom-left).
      const h = map.getContainer().clientHeight;
      const padding = { top: 50, right: 90, left: 90, bottom: Math.min(160, Math.max(50, h * 0.35)) };
      map.fitBounds(bounds, { padding, maxZoom: 16, duration: 400 });
    }
    else if (bounds) map.jumpTo({ center: [(w + e) / 2, (s + n) / 2], zoom: 14 });
    else if (center) map.jumpTo({ center, zoom: 13 });
    // fitKey captures coords/center content; object identity changes alone should not re-fit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, ready]);

  if (failed) {
    return (
      <div
        className={cn(
          "flex h-full min-h-64 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 p-6 text-center",
          className,
        )}
      >
        <MapPinOff className="h-6 w-6 text-muted" aria-hidden />
        <p className="text-sm font-medium">{tr("map.unavailable")}</p>
        <p className="max-w-sm text-xs text-muted">
          {tr("map.unavailableHint")}
        </p>
      </div>
    );
  }

  return (
    <div className={cn("relative h-full min-h-64 overflow-hidden rounded-lg border border-border", className)}>
      {/* Inline style: maplibre-gl.css sets `.maplibregl-map { position: relative }`, which would override a class. */}
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} data-testid="defect-map" />
      <div className="pointer-events-none absolute bottom-2 left-2 rounded-md border border-border bg-background/85 px-2.5 py-2 text-[11px] backdrop-blur">
        <p className="mb-1 font-medium text-muted">{tr("map.legend.title")}</p>
        <ul className="space-y-0.5">
          {SEVERITIES.map((s) => (
            <li key={s} className="flex items-center gap-1.5 text-foreground">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: SEVERITY_COLOR[s] }} aria-hidden />
              {SEVERITY_LABEL[s]}
            </li>
          ))}
          <li className="flex items-center gap-1.5 text-muted">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-info bg-surface" aria-hidden />
            {tr("map.legend.plant")}
          </li>
        </ul>
      </div>
    </div>
  );
}
