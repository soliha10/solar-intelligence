import maplibregl from "maplibre-gl";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { mapStyle } from "@/features/map/DefectMap";
import { t } from "@/i18n";
import { formatNumber } from "@/utils/format";
import type { PlantEnergy } from "./api";
import { formatEnergy } from "./format";

/** OpenFreeMap (OSM) map of the portfolio; each plant pulses, faster when it has open critical issues. */
export function PortfolioMap({ plants, alerts }: { plants: PlantEnergy[]; alerts: Record<number, number> }) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({ container: ref.current, style: mapStyle(), center: [65.4, 40.0], zoom: 5.6, attributionControl: { compact: true } });
    } catch {
      return; // no WebGL (tests, old browsers): the list next to the map still shows the plants
    }
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || plants.length === 0) return;
    const markers = plants.map((p) => {
      const el = document.createElement("button");
      const hot = (alerts[p.plant_id] ?? 0) > 0;
      el.className = `plant-pulse ${hot ? "plant-pulse--alert" : ""}`;
      el.setAttribute("aria-label", p.name);
      el.title = t("demo.map.markerTitle", { name: p.name, mw: formatNumber(p.capacity_mw, 1), energy: formatEnergy(p.today.energy_kwh) });
      el.onclick = () => navigate(`/plants/${p.plant_id}`);
      return new maplibregl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(map);
    });
    const bounds = new maplibregl.LngLatBounds();
    plants.forEach((p) => bounds.extend([p.longitude, p.latitude]));
    map.fitBounds(bounds, { padding: 60, maxZoom: 7, duration: 0 });
    return () => markers.forEach((m) => m.remove());
  }, [plants, alerts, navigate]);

  return <div ref={ref} style={{ position: "absolute", inset: 0 }} data-testid="portfolio-map" />;
}
