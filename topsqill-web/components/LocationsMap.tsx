"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

type Map = import("maplibre-gl").Map;
type Marker = import("maplibre-gl").Marker;

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const INDIA: [number, number] = [78.9629, 22.5937];

export type Pin = { lat?: number | null; lng?: number | null; title?: string };

/**
 * One map with a numbered pin for each location. With `onMove`, clicking the map
 * or dragging a pin places the pin of the selected location; without it the map
 * is for looking only.
 */
export function LocationsMap({ pins, active = 0, onMove, height = 300 }: {
  pins: Pin[]; active?: number; onMove?: (index: number, lat: number, lng: number) => void; height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const markers = useRef<Marker[]>([]);
  const [ready, setReady] = useState(false);
  const latest = useRef({ active, onMove });
  latest.current = { active, onMove };
  const count = useRef(0);

  useEffect(() => {
    let gone = false;
    (async () => {
      const ml = await import("maplibre-gl");
      if (gone || !box.current) return;
      ml.setWorkerUrl("/vendor/maplibre-gl-worker.js");
      const m = new ml.Map({ container: box.current, style: STYLE, center: INDIA, zoom: 3.5, attributionControl: { compact: true },
        // On phones, one finger scrolls the page; two move the map.
        cooperativeGestures: window.matchMedia("(pointer: coarse)").matches });
      m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.on("click", (e) => latest.current.onMove?.(latest.current.active, e.lngLat.lat, e.lngLat.lng));
      map.current = m;
      setReady(true);
    })();
    return () => { gone = true; map.current?.remove(); map.current = null; markers.current = []; };
  }, []);

  const key = pins.map((p) => `${p.lat ?? ""},${p.lng ?? ""}`).join("|") + `|${active}`;
  useEffect(() => {
    if (!ready) return;
    (async () => {
      const ml = await import("maplibre-gl");
      const m = map.current;
      if (!m) return;
      markers.current.forEach((x) => x.remove());
      markers.current = [];
      const placed: [number, number][] = [];
      pins.forEach((p, i) => {
        if (p.lat == null || p.lng == null) return;
        const el = document.createElement("div");
        el.className = `loc-pin${onMove && i === active ? " on" : ""}`;
        el.textContent = String(i + 1);
        el.title = p.title ?? `Location ${i + 1}`;
        const marker = new ml.Marker({ element: el, draggable: !!onMove }).setLngLat([p.lng, p.lat]).addTo(m);
        marker.on("dragend", () => { const at = marker.getLngLat(); latest.current.onMove?.(i, at.lat, at.lng); });
        markers.current.push(marker);
        placed.push([p.lng, p.lat]);
      });
      // Re-frame only when a pin appears or goes, so dragging one doesn't make the map jump.
      if (placed.length !== count.current) {
        if (placed.length === 1) m.flyTo({ center: placed[0], zoom: 14, duration: 700 });
        else if (placed.length > 1) {
          const bounds = placed.reduce((b, c) => b.extend(c), new ml.LngLatBounds(placed[0], placed[0]));
          m.fitBounds(bounds, { padding: 50, maxZoom: 14, duration: 700 });
        }
        count.current = placed.length;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  return (
    <div style={{ position: "relative", height, borderRadius: 14, overflow: "hidden", background: "var(--chip)" }}>
      <div ref={box} style={{ position: "absolute", inset: 0 }} role="region" aria-label="Map of locations" />
    </div>
  );
}
