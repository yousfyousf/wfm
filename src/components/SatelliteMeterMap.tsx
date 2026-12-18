import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Maximize } from 'lucide-react';
import { normalizeSaudiCoords } from '../utils/saudiCoords';

/**
 * Satellite meter map (Youssef 2026-12-18): real Esri World Imagery
 * tiles (free, no API key, attribution shown) under the meter points,
 * with pan/zoom and grid clustering so ~7,793 points stay smooth.
 * Offline: tiles fail -> clear message, points still drawn on a plain
 * background and remain clickable.
 */

export interface SatelliteMapPoint {
  key: string;
  lat: number;
  lng: number;
  /** Manual coordinate Youssef confirmed: never auto-corrected. */
  manual?: boolean;
  color: string;
  radius?: number;
  title: string;
}

const TILE = 256;
const MAX_ZOOM = 19;
const MIN_ZOOM = 3;

const lngToX = (lng: number, zoom: number) => ((lng + 180) / 360) * TILE * 2 ** zoom;
const latToY = (lat: number, zoom: number) => {
  const rad = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE * 2 ** zoom;
};
const xToLng = (x: number, zoom: number) => (x / (TILE * 2 ** zoom)) * 360 - 180;
const yToLat = (y: number, zoom: number) => {
  const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** zoom);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
};

function fitZoom(points: SatelliteMapPoint[], width: number, height: number): number {
  if (points.length < 2) return 15;
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  for (let z = MAX_ZOOM; z > MIN_ZOOM; z--) {
    const dx = lngToX(Math.max(...lngs), z) - lngToX(Math.min(...lngs), z);
    const dy = latToY(Math.min(...lats), z) - latToY(Math.max(...lats), z);
    if (dx <= width * 0.92 && dy <= height * 0.92) return z;
  }
  return MIN_ZOOM;
}

export function SatelliteMeterMap({
  points: rawPoints,
  onPointClick,
  height = 460,
}: {
  points: SatelliteMapPoint[];
  onPointClick: (key: string) => void;
  height?: number;
}) {
  // Swapped lat/lng (point in another country) displays corrected
  // inside Saudi; manual confirmed points are never moved.
  const points = useMemo(
    () => rawPoints.map((pt) => {
      const n = normalizeSaudiCoords(pt.lat, pt.lng, { manual: pt.manual });
      return n.corrected ? { ...pt, lat: n.lat, lng: n.lng } : pt;
    }),
    [rawPoints]
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [zoom, setZoom] = useState<number | null>(null);
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; center: { lat: number; lng: number }; moved: boolean } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const boundsCenter = useMemo(() => {
    if (!points.length) return { lat: 26.8, lng: 41.7 };
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    return {
      lat: (Math.min(...lats) + Math.max(...lats)) / 2,
      lng: (Math.min(...lngs) + Math.max(...lngs)) / 2,
    };
  }, [points]);

  const effectiveZoom = zoom ?? fitZoom(points, width, height);
  const effectiveCenter = center ?? boundsCenter;

  const originX = lngToX(effectiveCenter.lng, effectiveZoom) - width / 2;
  const originY = latToY(effectiveCenter.lat, effectiveZoom) - height / 2;

  const tiles = useMemo(() => {
    const maxTile = 2 ** effectiveZoom;
    const x0 = Math.floor(originX / TILE);
    const x1 = Math.floor((originX + width) / TILE);
    const y0 = Math.floor(originY / TILE);
    const y1 = Math.floor((originY + height) / TILE);
    const list: Array<{ key: string; left: number; top: number; url: string }> = [];
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        list.push({
          key: `${effectiveZoom}/${tx}/${ty}`,
          left: tx * TILE - originX,
          top: ty * TILE - originY,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${effectiveZoom}/${ty}/${wrappedX}`,
        });
      }
    }
    return list;
  }, [effectiveZoom, originX, originY, width, height]);

  /** Grid clustering: one marker per 52px cell, count badge when many. */
  const clusters = useMemo(() => {
    const cells = new Map<string, { points: SatelliteMapPoint[]; x: number; y: number }>();
    for (const p of points) {
      const px = lngToX(p.lng, effectiveZoom) - originX;
      const py = latToY(p.lat, effectiveZoom) - originY;
      if (px < -60 || py < -60 || px > width + 60 || py > height + 60) continue;
      const cellKey = `${Math.floor(px / 52)}:${Math.floor(py / 52)}`;
      const cell = cells.get(cellKey);
      if (cell) { cell.points.push(p); cell.x += px; cell.y += py; }
      else cells.set(cellKey, { points: [p], x: px, y: py });
    }
    return [...cells.values()].map((c) => ({
      points: c.points,
      x: c.x / c.points.length,
      y: c.y / c.points.length,
    }));
  }, [points, effectiveZoom, originX, originY, width, height]);

  const zoomBy = (delta: number, at?: { x: number; y: number }) => {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, effectiveZoom + delta));
    if (next === effectiveZoom) return;
    if (at) {
      // Keep the geo point under the cursor anchored.
      const geoLng = xToLng(originX + at.x, effectiveZoom);
      const geoLat = yToLat(originY + at.y, effectiveZoom);
      const nx = lngToX(geoLng, next) - at.x + width / 2;
      const ny = latToY(geoLat, next) - at.y + height / 2;
      setCenter({ lat: yToLat(ny, next), lng: xToLng(nx, next) });
    }
    setZoom(next);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, center: effectiveCenter, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    const cx = lngToX(drag.center.lng, effectiveZoom) - dx;
    const cy = latToY(drag.center.lat, effectiveZoom) - dy;
    setCenter({ lat: yToLat(cy, effectiveZoom), lng: xToLng(cx, effectiveZoom) });
    setZoom(effectiveZoom);
  };
  const onPointerUp = () => { dragRef.current = null; };

  // Mouse wheel over the map zooms the MAP only — never scrolls the
  // page (Youssef 2026-12-18). React's onWheel is passive at the
  // root, so preventDefault there cannot stop page scroll; attach a
  // native non-passive listener on the map element instead.
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      zoomByRef.current(e.deltaY < 0 ? 1 : -1, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, []);

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-900 select-none"
      style={{ height }} data-testid="satellite-meter-map" dir="ltr">
      <div className="absolute inset-0 cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}>
        {!tilesFailed && tiles.map((t) => (
          <img key={t.key} src={t.url} alt="" draggable={false}
            className="absolute pointer-events-none" style={{ left: t.left, top: t.top, width: TILE, height: TILE }}
            onError={() => setTilesFailed(true)} />
        ))}
        {clusters.map((c, i) => {
          const single = c.points.length === 1;
          const p = c.points[0];
          const size = single ? (p.radius ?? 4) * 2 + 4 : Math.min(44, 24 + Math.log10(c.points.length) * 10);
          return (
            <button key={i} type="button" title={single ? p.title : `${c.points.length} عداد — اضغط للتقريب`}
              aria-label={single ? p.title : `${c.points.length} meters`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow flex items-center justify-center text-[10px] font-extrabold text-white"
              style={{
                left: c.x, top: c.y, width: size, height: size,
                background: single ? p.color : 'rgba(124,58,237,0.88)',
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (single) onPointClick(p.key);
                else {
                  setCenter({ lat: p.lat, lng: p.lng });
                  setZoom(Math.min(MAX_ZOOM, effectiveZoom + 2));
                }
              }}>
              {single ? '' : c.points.length.toLocaleString('en-US')}
            </button>
          );
        })}
      </div>

      <div className="absolute top-3 end-3 flex flex-col gap-1.5 z-10">
        <button type="button" aria-label="تقريب" onClick={() => zoomBy(1)}
          className="rounded-lg bg-white/95 text-slate-800 shadow p-2 hover:bg-white"><Plus className="w-4 h-4" /></button>
        <button type="button" aria-label="إبعاد" onClick={() => zoomBy(-1)}
          className="rounded-lg bg-white/95 text-slate-800 shadow p-2 hover:bg-white"><Minus className="w-4 h-4" /></button>
        <button type="button" aria-label="ملاءمة كل النقاط" onClick={() => { setZoom(null); setCenter(null); }}
          className="rounded-lg bg-white/95 text-slate-800 shadow p-2 hover:bg-white"><Maximize className="w-4 h-4" /></button>
      </div>

      {tilesFailed && (
        <div className="absolute top-3 start-3 z-10 rounded-xl bg-amber-500/95 text-white text-[11px] font-bold px-3 py-2 shadow" dir="rtl">
          تعذّر تحميل صور القمر الصناعي — تحقق من الاتصال بالإنترنت. النقاط ظاهرة على خلفية بديلة وتعمل بالضغط.
        </div>
      )}
      <div className="absolute bottom-1.5 end-2 z-10 text-[9px] text-white/90 bg-black/35 rounded px-1.5 py-0.5 pointer-events-none">
        Imagery © Esri, Maxar, Earthstar Geographics
      </div>
    </div>
  );
}
