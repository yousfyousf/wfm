import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Maximize } from 'lucide-react';
import { normalizeSaudiCoords } from '../utils/saudiCoords';

/**
 * Satellite meter map (Youssef 2026-12-18): real Esri World Imagery
 * tiles (free, no API key, attribution shown) under the meter points.
 *
 * Smoothness/pixelation fix (2026-12-18 19:29 «الخريطة تبكسل
 * والتحرك فيها صعب وبيهنج»):
 *  - Fractional zoom (wheel/pinch are continuous, not whole-level
 *    jumps) and MAX_ZOOM capped at the imagery's native 18, so tiles
 *    are never upscaled past their source resolution into pixels.
 *  - Drag / pinch / wheel preview moves ONE layer with a CSS
 *    transform (GPU composited) — no React re-render, no cluster
 *    recompute over ~9k points, and no tile repaint per pointermove.
 *    The view commits once when the gesture ends.
 *  - Tiles render at the nearest integer zoom scaled by the
 *    fractional remainder, with a 1px overlap so no seams show.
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
/** Esri World Imagery native max in this region; beyond it = pixels. */
const MAX_ZOOM = 18;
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
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

interface View { zoom: number; center: { lat: number; lng: number } }

function fitView(points: SatelliteMapPoint[], width: number, height: number): View {
  if (!points.length) return { zoom: 12, center: { lat: 26.8, lng: 41.7 } };
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  const center = { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
  if (points.length < 2) return { zoom: 16, center };
  const dx0 = Math.max(1e-9, lngToX(maxLng, 0) - lngToX(minLng, 0));
  const dy0 = Math.max(1e-9, latToY(minLat, 0) - latToY(maxLat, 0));
  const zoom = clampZoom(Math.min(
    Math.log2((width * 0.92) / dx0),
    Math.log2((height * 0.92) / dy0),
  ));
  return { zoom, center };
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
  const layerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.max(320, el.clientWidth);
      setWidth((prev) => (Math.abs(prev - w) > 1 ? w : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useMemo(() => fitView(points, width, height), [points, width, height]);
  const { zoom, center } = view ?? fit;
  const originX = lngToX(center.lng, zoom) - width / 2;
  const originY = latToY(center.lat, zoom) - height / 2;

  const tiles = useMemo(() => {
    const tileZoom = clampZoom(Math.round(zoom));
    const scale = 2 ** (zoom - tileZoom);
    const size = TILE * scale;
    const maxTile = 2 ** tileZoom;
    // Origin in tile-zoom pixel space.
    const ox = originX / scale;
    const oy = originY / scale;
    const x0 = Math.floor(ox / TILE);
    const x1 = Math.floor((ox + width / scale) / TILE);
    const y0 = Math.floor(oy / TILE);
    const y1 = Math.floor((oy + height / scale) / TILE);
    const list: Array<{ key: string; left: number; top: number; size: number; url: string }> = [];
    for (let tx = x0; tx <= x1; tx++) {
      for (let ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        list.push({
          key: `${tileZoom}/${tx}/${ty}`,
          left: tx * size - originX,
          top: ty * size - originY,
          size: size + 1,
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tileZoom}/${ty}/${wrappedX}`,
        });
      }
    }
    return list;
  }, [zoom, originX, originY, width, height]);

  /** Grid clustering: one marker per 56px cell, count badge when many. */
  const clusters = useMemo(() => {
    const cells = new Map<string, { points: SatelliteMapPoint[]; x: number; y: number }>();
    for (const p of points) {
      const px = lngToX(p.lng, zoom) - originX;
      const py = latToY(p.lat, zoom) - originY;
      if (px < -60 || py < -60 || px > width + 60 || py > height + 60) continue;
      const cellKey = `${Math.floor(px / 56)}:${Math.floor(py / 56)}`;
      const cell = cells.get(cellKey);
      if (cell) { cell.points.push(p); cell.x += px; cell.y += py; }
      else cells.set(cellKey, { points: [p], x: px, y: py });
    }
    return [...cells.values()].map((c) => ({
      points: c.points,
      x: c.x / c.points.length,
      y: c.y / c.points.length,
    }));
  }, [points, zoom, originX, originY, width, height]);

  const [tilesFailed, setTilesFailed] = useState(false);
  const viewRef = useRef<View>({ zoom, center });
  viewRef.current = { zoom, center };
  const sizeRef = useRef({ width, height });
  sizeRef.current = { width, height };

  const setLayerTransform = (transform: string, origin = '0 0') => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.style.transformOrigin = origin;
    layer.style.transform = transform;
  };
  const clearLayerTransform = () => setLayerTransform('none');

  /** Zoom by delta keeping the geo point under `at` anchored. */
  const zoomBy = (delta: number, at?: { x: number; y: number }) => {
    const cur = viewRef.current;
    const { width: w, height: h } = sizeRef.current;
    const next = clampZoom(cur.zoom + delta);
    if (next === cur.zoom) return;
    let nextCenter = cur.center;
    if (at) {
      const ox = lngToX(cur.center.lng, cur.zoom) - w / 2;
      const oy = latToY(cur.center.lat, cur.zoom) - h / 2;
      const geoLng = xToLng(ox + at.x, cur.zoom);
      const geoLat = yToLat(oy + at.y, cur.zoom);
      const nx = lngToX(geoLng, next) - at.x + w / 2;
      const ny = latToY(geoLat, next) - at.y + h / 2;
      nextCenter = { lat: yToLat(ny, next), lng: xToLng(nx, next) };
    }
    setView({ zoom: next, center: nextCenter });
  };
  const zoomByRef = useRef(zoomBy);
  zoomByRef.current = zoomBy;

  // --- Gestures: preview on the layer transform, commit on end. ---
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    kind: 'drag' | 'pinch';
    startX: number; startY: number;
    startDist: number; midX: number; midY: number;
    moved: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts;
      const rect = wrapRef.current?.getBoundingClientRect();
      gestureRef.current = {
        kind: 'pinch',
        startX: 0, startY: 0,
        startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        midX: (a.x + b.x) / 2 - (rect?.left ?? 0),
        midY: (a.y + b.y) / 2 - (rect?.top ?? 0),
        moved: true,
      };
    } else if (pts.length === 1) {
      gestureRef.current = {
        kind: 'drag', startX: e.clientX, startY: e.clientY,
        startDist: 0, midX: 0, midY: 0, moved: false,
      };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;
    if (g.kind === 'drag') {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
      if (g.moved) setLayerTransform(`translate3d(${dx}px, ${dy}px, 0)`);
    } else {
      const pts = [...pointersRef.current.values()];
      if (pts.length < 2) return;
      const [a, b] = pts;
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const rect = wrapRef.current?.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - (rect?.left ?? 0);
      const midY = (a.y + b.y) / 2 - (rect?.top ?? 0);
      const scale = dist / g.startDist;
      setLayerTransform(
        `translate3d(${midX - g.midX}px, ${midY - g.midY}px, 0) scale(${scale})`,
        `${g.midX}px ${g.midY}px`,
      );
      g.moved = true;
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    const wasPinch = g?.kind === 'pinch';
    pointersRef.current.delete(e.pointerId);
    if (!g || pointersRef.current.size > 0) return;
    gestureRef.current = null;
    clearLayerTransform();
    if (!g.moved) return;
    suppressClickUntilRef.current = Date.now() + 250;
    const cur = viewRef.current;
    if (!wasPinch) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const cx = lngToX(cur.center.lng, cur.zoom) - dx;
      const cy = latToY(cur.center.lat, cur.zoom) - dy;
      setView({ zoom: cur.zoom, center: { lat: yToLat(cy, cur.zoom), lng: xToLng(cx, cur.zoom) } });
    }
  };

  // Pinch commit needs the final scale: track it during move.
  const pinchScaleRef = useRef(1);
  const onPointerMoveWithPinch = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (g?.kind === 'pinch' && pointersRef.current.has(e.pointerId)) {
      const pts = [...pointersRef.current.entries()]
        .map(([id, p]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : p));
      if (pts.length >= 2) {
        pinchScaleRef.current = Math.max(0.2, Math.min(5,
          Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / g.startDist));
      }
    }
    onPointerMove(e);
  };
  const endPointerWithPinch = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    if (g?.kind === 'pinch' && pointersRef.current.size <= 1) {
      const delta = Math.log2(pinchScaleRef.current || 1);
      const anchor = { x: g.midX, y: g.midY };
      pinchScaleRef.current = 1;
      endPointer(e);
      if (Math.abs(delta) > 0.01) zoomByRef.current(delta, anchor);
      return;
    }
    endPointer(e);
  };

  // Mouse wheel over the map zooms the MAP only — never scrolls the
  // page (Youssef 2026-12-18). React's onWheel is passive at the
  // root, so preventDefault there cannot stop page scroll; attach a
  // native non-passive listener on the map element instead.
  // Continuous fractional zoom: preview by scaling the layer around
  // the cursor, commit once the wheel goes idle (tiles then load at
  // the exact new zoom — no whole-level jump, no pixelation).
  const wheelRef = useRef<{ delta: number; x: number; y: number; timer: number } | null>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const step = -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022);
      const pending = wheelRef.current ?? { delta: 0, x, y, timer: 0 };
      pending.delta = Math.max(-2, Math.min(2, pending.delta + step));
      pending.x = x;
      pending.y = y;
      window.clearTimeout(pending.timer);
      const layer = layerRef.current;
      if (layer) {
        layer.style.transformOrigin = `${x}px ${y}px`;
        layer.style.transform = `scale(${2 ** pending.delta})`;
      }
      pending.timer = window.setTimeout(() => {
        const { delta, x: ax, y: ay } = pending;
        wheelRef.current = null;
        if (layerRef.current) layerRef.current.style.transform = 'none';
        zoomByRef.current(delta, { x: ax, y: ay });
      }, 130);
      wheelRef.current = pending;
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheelNative);
      if (wheelRef.current) window.clearTimeout(wheelRef.current.timer);
    };
  }, []);

  return (
    <div ref={wrapRef} className="relative w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-900 select-none"
      style={{ height }} data-testid="satellite-meter-map" dir="ltr">
      <div className="absolute inset-0 cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={onPointerDown} onPointerMove={onPointerMoveWithPinch}
        onPointerUp={endPointerWithPinch} onPointerCancel={endPointerWithPinch}>
        <div ref={layerRef} className="absolute inset-0" style={{ willChange: 'transform' }}>
          {!tilesFailed && tiles.map((t) => (
            <img key={t.key} src={t.url} alt="" draggable={false} decoding="async"
              className="absolute pointer-events-none max-w-none"
              style={{ left: t.left, top: t.top, width: t.size, height: t.size }}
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
                  if (Date.now() < suppressClickUntilRef.current) return;
                  if (single) onPointClick(p.key);
                  else setView({ zoom: clampZoom(zoom + 2), center: { lat: p.lat, lng: p.lng } });
                }}>
                {single ? '' : c.points.length.toLocaleString('en-US')}
              </button>
            );
          })}
        </div>
      </div>

      <div className="absolute top-3 end-3 flex flex-col gap-1.5 z-10">
        <button type="button" aria-label="تقريب" onClick={() => zoomBy(1)}
          className="rounded-lg bg-white/95 text-slate-800 shadow p-2 hover:bg-white"><Plus className="w-4 h-4" /></button>
        <button type="button" aria-label="إبعاد" onClick={() => zoomBy(-1)}
          className="rounded-lg bg-white/95 text-slate-800 shadow p-2 hover:bg-white"><Minus className="w-4 h-4" /></button>
        <button type="button" aria-label="ملاءمة كل النقاط" onClick={() => setView(null)}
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
