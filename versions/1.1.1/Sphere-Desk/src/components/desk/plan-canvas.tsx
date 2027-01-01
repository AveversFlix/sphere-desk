import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { canCalculate, cellAt } from "@/lib/acoustics/engine";
import type { CoverageResult } from "@/lib/acoustics/engine";
import { FREQ_LABELS } from "@/lib/acoustics/types";
import type { SpeakerModel } from "@/lib/acoustics/types";
import { modelMap, useDesk } from "@/lib/coverage/store";
import { heatmapDataUrl, legendCaption, legendGradient } from "@/components/desk/colormap";
import { aimDegrees, beamHalfDeg } from "@/components/desk/geometry";
import type { PlanBackground } from "@/lib/acoustics/types";

interface Size {
  w: number;
  h: number;
}

interface View {
  scale: number;
  ox: number;
  oy: number;
}

type Drag =
  | { kind: "move"; id: string; dx: number; dy: number }
  | { kind: "aim"; id: string }
  | { kind: "pin"; id: string; dx: number; dy: number }
  | { kind: "vertex"; id: string; index: number }
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number; moved: boolean; pan: boolean };

function fit(w: number, h: number, roomW: number, roomD: number): View {
  const padL = 52;
  const padR = 18;
  const padT = 22;
  const padB = 32;
  const scale = Math.max(4, Math.min((w - padL - padR) / roomW, (h - padT - padB) / roomD));
  return {
    scale,
    ox: padL + Math.max(0, (w - padL - padR - roomW * scale) / 2),
    oy: padT + roomD * scale + Math.max(0, (h - padT - padB - roomD * scale) / 2),
  };
}

function rulerStep(span: number): number {
  if (span <= 20) return 1;
  if (span <= 50) return 2;
  if (span <= 100) return 5;
  return 10;
}

function rulerMarks(span: number): number[] {
  const step = rulerStep(span);
  const marks: number[] = [];
  for (let value = 0; value <= span + 1e-6; value += step) marks.push(Math.round(value * 10) / 10);
  return marks;
}

/** Keep the aim handle outside the loudspeaker body, even when the plan is zoomed out. */
function aimReachM(mount: "ceiling" | "wall", tilt: number, scale: number) {
  const base = mount === "ceiling" || tilt <= -60 ? 2.4 : 3.4;
  return Math.max(base, 46 / Math.max(scale, 1));
}

export function readPlanImage(file: File, room: { width: number; depth: number }): Promise<PlanBackground> {
  return new Promise((resolve, reject) => {
    const named = /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
    if (!file.type.startsWith("image/") && !named) {
      reject(new Error("Use a PNG or JPEG. Export the drawing as an image first."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That image could not be read."));
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src.startsWith("data:image")) {
        reject(new Error("That file is not an image."));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        const factor = Math.min(1, max / Math.max(img.width, img.height, 1));
        const w = Math.max(1, Math.round(img.width * factor));
        const h = Math.max(1, Math.round(img.height * factor));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        let dataUrl = src;
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          try {
            dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          } catch {
            dataUrl = src;
          }
        }
        const aspect = h / Math.max(1, w);
        let widthM = room.width;
        let heightM = widthM * aspect;
        if (heightM > room.depth) {
          heightM = room.depth;
          widthM = heightM / aspect;
        }
        resolve({
          name: file.name || "Plan",
          dataUrl,
          opacity: 1,
          x: Math.max(0, (room.width - widthM) / 2),
          y: Math.max(0, (room.depth - heightM) / 2),
          widthM,
          heightM,
        });
      };
      img.onerror = () => reject(new Error("That image could not be read. Try a PNG or JPEG."));
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

function hypot(ax: number, ay: number, bx: number, by: number) {
  return Math.hypot(ax - bx, ay - by);
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function PlanCanvas({
  result,
  onInteract,
}: {
  result: CoverageResult | null;
  onInteract: (active: boolean) => void;
}) {
  const room = useDesk((s) => s.room);
  const speakers = useDesk((s) => s.speakers);
  const barriers = useDesk((s) => s.barriers);
  const aimPoints = useDesk((s) => s.aimPoints);
  const library = useDesk((s) => s.library);
  const mapMode = useDesk((s) => s.mapMode);
  const freqMode = useDesk((s) => s.freqMode);
  const tool = useDesk((s) => s.tool);
  const draft = useDesk((s) => s.draft);
  const showLabels = useDesk((s) => s.showLabels);
  const showContours = useDesk((s) => s.showContours);
  const showRuler = useDesk((s) => s.showRuler);
  const colorScale = useDesk((s) => s.colorScale);
  const background = useDesk((s) => s.background);
  const setBackground = useDesk((s) => s.setBackground);
  const scaleA = useDesk((s) => s.scaleA);
  const scaleB = useDesk((s) => s.scaleB);
  const selectedId = useDesk((s) => s.selectedId);
  const selectedKind = useDesk((s) => s.selectedKind);
  const select = useDesk((s) => s.select);
  const moveSpeaker = useDesk((s) => s.moveSpeaker);
  const aimSpeaker = useDesk((s) => s.aimSpeaker);
  const moveAimPoint = useDesk((s) => s.moveAimPoint);
  const addAimPoint = useDesk((s) => s.addAimPoint);
  const setScalePoint = useDesk((s) => s.setScalePoint);
  const updateBarrier = useDesk((s) => s.updateBarrier);
  const addDraftPoint = useDesk((s) => s.addDraftPoint);
  const finishDraft = useDesk((s) => s.finishDraft);

  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const gesture = useRef(false);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ scale: 12, ox: 40, oy: 40 });
  const [heat, setHeat] = useState("");
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const fitted = useRef("");
  const fitScale = useRef(12);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const watch = new ResizeObserver(() => {
      const rect = node.getBoundingClientRect();
      setSize({ w: Math.max(1, Math.floor(rect.width)), h: Math.max(1, Math.floor(rect.height)) });
    });
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!size.w || !size.h) return;
    const key = `${room.width}x${room.depth}`;
    if (fitted.current === key) return;
    fitted.current = key;
    const next = fit(size.w, size.h, room.width, room.depth);
    fitScale.current = next.scale;
    setView(next);
  }, [size, room.width, room.depth]);

  useEffect(() => {
    if (!result) return;
    setHeat(heatmapDataUrl(result, mapMode, colorScale, showContours));
  }, [result, mapMode, colorScale, showContours]);

  const screen = (x: number, y: number) => ({ x: view.ox + x * view.scale, y: view.oy - y * view.scale });
  const worldAt = (sx: number, sy: number) => ({ x: (sx - view.ox) / view.scale, y: (view.oy - sy) / view.scale });

  function local(e: ReactPointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * size.w;
    const sy = ((e.clientY - rect.top) / rect.height) * size.h;
    return { sx, sy, world: worldAt(sx, sy) };
  }

  const models = modelMap(library);
  const fi = freqMode === "speech" ? 2 : freqMode;

  function aimHandle(sp: { x: number; y: number; azimuth: number; tilt: number; mount: "ceiling" | "wall" }) {
    const reach = aimReachM(sp.mount, sp.tilt, view.scale);
    const rad = (sp.azimuth * Math.PI) / 180;
    return screen(sp.x + Math.sin(rad) * reach, sp.y + Math.cos(rad) * reach);
  }

  function hit(sx: number, sy: number): Drag | null {
    for (let i = speakers.length - 1; i >= 0; i--) {
      const sp = speakers[i];
      const body = screen(sp.x, sp.y);
      if (hypot(sx, sy, body.x, body.y) < 18) return { kind: "move", id: sp.id, dx: 0, dy: 0 };
    }
    for (let i = speakers.length - 1; i >= 0; i--) {
      const sp = speakers[i];
      const handle = aimHandle(sp);
      if (hypot(sx, sy, handle.x, handle.y) < 14) return { kind: "aim", id: sp.id };
    }
    for (let i = aimPoints.length - 1; i >= 0; i--) {
      const pin = aimPoints[i];
      const p = screen(pin.x, pin.y);
      if (hypot(sx, sy, p.x, p.y) < 14) return { kind: "pin", id: pin.id, dx: 0, dy: 0 };
    }
    if (selectedKind === "barrier" && selectedId) {
      const barrier = barriers.find((b) => b.id === selectedId);
      if (barrier) {
        for (let i = 0; i < barrier.points.length; i++) {
          const p = screen(barrier.points[i].x, barrier.points[i].y);
          if (hypot(sx, sy, p.x, p.y) < 12) return { kind: "vertex", id: barrier.id, index: i };
        }
      }
    }
    let best: { id: string; d: number } | null = null;
    for (const barrier of barriers) {
      for (let i = 1; i < barrier.points.length; i++) {
        const a = screen(barrier.points[i - 1].x, barrier.points[i - 1].y);
        const b = screen(barrier.points[i].x, barrier.points[i].y);
        const d = segDist(sx, sy, a.x, a.y, b.x, b.y);
        if (d < 10 && (!best || d < best.d)) best = { id: barrier.id, d };
      }
    }
    if (best) return { kind: "vertex", id: best.id, index: -1 };
    return null;
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 1) return;
    const { sx, sy, world } = local(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* Pointer capture is optional; the drag still tracks move events. */
    }
    if (e.button === 1) {
      drag.current = { kind: "pan", sx, sy, ox: view.ox, oy: view.oy, moved: false, pan: true };
      setGrabbing(true);
      return;
    }
    if (tool === "barrier") {
      if (draft.length >= 2) {
        const first = screen(draft[0].x, draft[0].y);
        if (hypot(sx, sy, first.x, first.y) < 14) {
          finishDraft();
          return;
        }
      }
      addDraftPoint(
        Math.min(room.width, Math.max(0, world.x)),
        Math.min(room.depth, Math.max(0, world.y)),
      );
      return;
    }
    if (tool === "pin") {
      const foundPin = hit(sx, sy);
      if (foundPin?.kind === "pin") {
        const pin = aimPoints.find((p) => p.id === foundPin.id);
        if (!pin) return;
        select(pin.id, "aim");
        drag.current = { kind: "pin", id: pin.id, dx: pin.x - world.x, dy: pin.y - world.y };
        onInteract(true);
        setGrabbing(true);
        return;
      }
      if (!foundPin) {
        addAimPoint(
          Math.min(room.width, Math.max(0, world.x)),
          Math.min(room.depth, Math.max(0, world.y)),
        );
      }
      return;
    }
    if (tool === "scale") {
      const point = {
        x: Math.round(world.x * 100) / 100,
        y: Math.round(world.y * 100) / 100,
      };
      if (!scaleA || (scaleA && scaleB)) {
        setScalePoint("a", point);
        setScalePoint("b", null);
      } else {
        setScalePoint("b", point);
      }
      return;
    }
    const found = hit(sx, sy);
    if (tool === "aim") {
      const id =
        found?.kind === "move" || found?.kind === "aim"
          ? found.id
          : selectedKind === "speaker" && selectedId
            ? selectedId
            : (speakers[0]?.id ?? null);
      const sp = speakers.find((s) => s.id === id);
      if (!sp) return;
      select(sp.id, "speaker");
      aimSpeaker(sp.id, aimDegrees(sp, world));
      drag.current = { kind: "aim", id: sp.id };
      onInteract(true);
      setGrabbing(true);
      return;
    }
    if (found?.kind === "move") {
      const sp = speakers.find((s) => s.id === found.id);
      if (!sp) return;
      select(sp.id, "speaker");
      drag.current = { kind: "move", id: sp.id, dx: sp.x - world.x, dy: sp.y - world.y };
      onInteract(true);
      setGrabbing(true);
      return;
    }
    if (found?.kind === "aim") {
      select(found.id, "speaker");
      drag.current = { kind: "aim", id: found.id };
      onInteract(true);
      setGrabbing(true);
      return;
    }
    if (found?.kind === "pin") {
      select(found.id, "aim");
      const pin = aimPoints.find((p) => p.id === found.id);
      if (!pin) return;
      drag.current = { kind: "pin", id: pin.id, dx: pin.x - world.x, dy: pin.y - world.y };
      onInteract(true);
      setGrabbing(true);
      return;
    }
    if (found?.kind === "vertex") {
      select(found.id, "barrier");
      if (found.index >= 0) {
        drag.current = found;
        onInteract(true);
        setGrabbing(true);
      }
      return;
    }
    const zoomed = view.scale > fitScale.current * 1.05;
    drag.current = { kind: "pan", sx, sy, ox: view.ox, oy: view.oy, moved: false, pan: e.altKey || zoomed };
    if (e.altKey || zoomed) setGrabbing(true);
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const { sx, sy, world } = local(e);
    setHover(world);
    const current = drag.current;
    if (!current) return;
    if (current.kind !== "pan" && !gesture.current) {
      useDesk.getState().beginGesture();
      gesture.current = true;
    }
    if (current.kind === "pan") {
      if (!current.pan) return;
      const moved = Math.hypot(sx - current.sx, sy - current.sy) > 3;
      drag.current = { ...current, moved: current.moved || moved };
      setView((v) => ({ ...v, ox: current.ox + (sx - current.sx), oy: current.oy + (sy - current.sy) }));
      return;
    }
    if (current.kind === "move") {
      moveSpeaker(
        current.id,
        Math.min(room.width + 1, Math.max(-1, world.x + current.dx)),
        Math.min(room.depth + 1, Math.max(-1, world.y + current.dy)),
      );
      return;
    }
    if (current.kind === "aim") {
      const sp = speakers.find((s) => s.id === current.id);
      if (sp) aimSpeaker(sp.id, aimDegrees(sp, world));
      return;
    }
    if (current.kind === "pin") {
      moveAimPoint(
        current.id,
        Math.min(room.width, Math.max(0, world.x + current.dx)),
        Math.min(room.depth, Math.max(0, world.y + current.dy)),
      );
      return;
    }
    if (current.kind === "vertex" && current.index >= 0) {
      const barrier = barriers.find((b) => b.id === current.id);
      if (!barrier) return;
      const x = Math.min(room.width, Math.max(0, Math.round(world.x * 20) / 20));
      const y = Math.min(room.depth, Math.max(0, Math.round(world.y * 20) / 20));
      updateBarrier(barrier.id, {
        points: barrier.points.map((p, i) => (i === current.index ? { x, y } : p)),
      });
    }
  }

  function onPointerUp() {
    if (gesture.current) {
      useDesk.getState().endGesture();
      gesture.current = false;
    }
    const current = drag.current;
    drag.current = null;
    setGrabbing(false);
    onInteract(false);
    if (current?.kind === "pan" && !current.moved) select(null);
  }

  function zoomAt(factor: number) {
    const sx = size.w / 2;
    const sy = size.h / 2;
    setView((v) => {
      const next = Math.min(80, Math.max(4, v.scale * factor));
      const wx = (sx - v.ox) / v.scale;
      const wy = (v.oy - sy) / v.scale;
      return { scale: next, ox: sx - wx * next, oy: sy + wy * next };
    });
  }

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = node.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * size.w;
      const sy = ((e.clientY - rect.top) / rect.height) * size.h;
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      setView((v) => {
        const next = Math.min(80, Math.max(4, v.scale * factor));
        const wx = (sx - v.ox) / v.scale;
        const wy = (v.oy - sy) / v.scale;
        return { scale: next, ox: sx - wx * next, oy: sy + wy * next };
      });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [size.w, size.h]);

  const topLeft = screen(0, room.depth);
  const roomPxW = room.width * view.scale;
  const roomPxH = room.depth * view.scale;
  const range = legendCaption(mapMode, colorScale);
  const cell = hover && result ? cellAt(result, hover.x, hover.y) : null;
  const n = result ? result.nx * result.ny : 0;
  const widthMarks = showRuler ? rulerMarks(room.width) : [];
  const depthMarks = showRuler ? rulerMarks(room.depth) : [];
  const widthLabels = new Set<number>();
  const depthLabels = new Set<number>();
  let lastX = -1e9;
  for (const mark of widthMarks) {
    const x = screen(mark, 0).x;
    if (x - lastX >= 28) {
      widthLabels.add(mark);
      lastX = x;
    }
  }
  let lastY = 1e9;
  for (const mark of depthMarks) {
    const y = screen(0, mark).y;
    if (lastY - y >= 14) {
      depthLabels.add(mark);
      lastY = y;
    }
  }
  const cursor = grabbing ? "cursor-grabbing" : tool === "select" ? "cursor-grab" : "cursor-cross";
  const hint =
    tool === "barrier"
      ? "Click to drop points. Click the first point, double-click, or press Enter to finish. Esc cancels."
      : tool === "aim"
        ? "Click or drag to point the selected loudspeaker. Click a loudspeaker to aim that one."
        : tool === "pin"
          ? "Click the plan to drop an aim point. Drag a crosshair to move it."
          : tool === "scale"
            ? "Click two points on the drawing, then enter the real distance in the left panel."
            : "Drag a loudspeaker to move it. Drag the handle to aim it. Zoom in, then drag empty plan to slide the map.";

  const selectedSpeaker = speakers.find((s) => s.id === selectedId);

  return (
    <section className="plan" aria-label="Coverage plan">
      <div className="plan-stage" ref={wrapRef}>
        {size.w > 0 && (
          <svg
            viewBox={`0 0 ${size.w} ${size.h}`}
            className={cursor}
            preserveAspectRatio="none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => {
              if (tool === "barrier") finishDraft();
            }}
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const file = e.dataTransfer.files?.[0];
              if (!file) return;
              void readPlanImage(file, room)
                .then((next) => {
                  setBackground(next);
                  setScalePoint("a", null);
                  setScalePoint("b", null);
                  useDesk.getState().setTool("scale");
                })
                .catch(() => {
                  /* A non-image drop is ignored here. The side panel explains a failed file pick. */
                });
            }}
          >
            <rect className="room-fill" x={topLeft.x} y={topLeft.y} width={roomPxW} height={roomPxH} />
            {background ? (
              <image
                className="plan-underlay"
                href={background.dataUrl}
                xlinkHref={background.dataUrl}
                x={screen(background.x, background.y + background.heightM).x}
                y={screen(background.x, background.y + background.heightM).y}
                width={Math.max(1, background.widthM * view.scale)}
                height={Math.max(1, background.heightM * view.scale)}
                opacity={background.opacity}
                preserveAspectRatio="none"
              />
            ) : null}
            {heat ? (
              <image
                className="heat"
                href={heat}
                x={topLeft.x}
                y={topLeft.y}
                width={roomPxW}
                height={roomPxH}
                opacity={background ? 0.42 : 1}
                preserveAspectRatio="none"
              />
            ) : null}
            {widthMarks.map((mark) => {
              const p = screen(mark, 0);
              const label = widthLabels.has(mark);
              return (
                <g key={`rx${mark}`}>
                  <line className="ruler-tick" x1={p.x} y1={p.y} x2={p.x} y2={p.y + (label ? 8 : 4)} />
                  {label ? (
                    <text className="axis-label" x={p.x + 2} y={p.y + 17}>
                      {mark}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {depthMarks.map((mark) => {
              const p = screen(0, mark);
              const label = depthLabels.has(mark);
              return (
                <g key={`ry${mark}`}>
                  <line className="ruler-tick" x1={p.x - (label ? 8 : 4)} y1={p.y} x2={p.x} y2={p.y} />
                  {label ? (
                    <text className="axis-label" x={p.x - 10} y={p.y + 3} textAnchor="end">
                      {mark}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <rect className="room-frame" x={topLeft.x} y={topLeft.y} width={roomPxW} height={roomPxH} />
            {barriers.map((barrier) => {
              const pts = barrier.points.map((p) => screen(p.x, p.y));
              const mid = pts[Math.floor(pts.length / 2)] ?? pts[0];
              return (
                <g key={barrier.id}>
                  <polyline
                    className={`barrier mat-${barrier.materialId} ${selectedId === barrier.id ? "on" : ""}`}
                    points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  />
                  {mid ? (
                    <text className="axis-label" x={mid.x + 6} y={mid.y - 6}>
                      {barrier.name}
                    </text>
                  ) : null}
                  {selectedId === barrier.id
                    ? barrier.points.map((p, i) => {
                        const s = screen(p.x, p.y);
                        return <circle key={i} className="vertex" cx={s.x} cy={s.y} r={5} />;
                      })
                    : null}
                </g>
              );
            })}
            {draft.length > 0 && (
              <polyline
                className="draft-line"
                points={draft
                  .map((p) => screen(p.x, p.y))
                  .concat(hover ? [screen(hover.x, hover.y)] : [])
                  .map((p) => `${p.x},${p.y}`)
                  .join(" ")}
              />
            )}
            {speakers.map((sp) => {
              const model = models.get(sp.modelId);
              return (
                <SpeakerGlyph
                  key={sp.id}
                  sp={sp}
                  model={model}
                  selected={sp.id === selectedId && selectedKind === "speaker"}
                  showLabel={showLabels}
                  fi={fi}
                  screen={screen}
                  scale={view.scale}
                  listenerZ={room.listenerZ}
                />
              );
            })}
            {aimPoints.map((pin) => {
              const p = screen(pin.x, pin.y);
              const on = selectedKind === "aim" && pin.id === selectedId;
              return (
                <g key={pin.id}>
                  <circle className={on ? "pin-mark on" : "pin-mark"} cx={p.x} cy={p.y} r={9} />
                  <line className="pin-cross" x1={p.x - 7} y1={p.y} x2={p.x + 7} y2={p.y} />
                  <line className="pin-cross" x1={p.x} y1={p.y - 7} x2={p.x} y2={p.y + 7} />
                  {showLabels ? (
                    <text className="sp-label" x={p.x + 12} y={p.y + 4}>
                      {pin.name}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {scaleA ? (
              <circle className="scale-dot" cx={screen(scaleA.x, scaleA.y).x} cy={screen(scaleA.x, scaleA.y).y} r={5} />
            ) : null}
            {scaleB ? (
              <circle className="scale-dot" cx={screen(scaleB.x, scaleB.y).x} cy={screen(scaleB.x, scaleB.y).y} r={5} />
            ) : null}
            {scaleA && scaleB ? (
              <line
                className="scale-pair"
                x1={screen(scaleA.x, scaleA.y).x}
                y1={screen(scaleA.x, scaleA.y).y}
                x2={screen(scaleB.x, scaleB.y).x}
                y2={screen(scaleB.x, scaleB.y).y}
              />
            ) : null}
            {tool === "aim" && hover && selectedSpeaker ? (
              <line
                className="rubber"
                x1={screen(selectedSpeaker.x, selectedSpeaker.y).x}
                y1={screen(selectedSpeaker.x, selectedSpeaker.y).y}
                x2={screen(hover.x, hover.y).x}
                y2={screen(hover.x, hover.y).y}
              />
            ) : null}
            <text className="corner-note" x={16} y={16}>
              Azimuth 0° is up the page, clockwise
            </text>
          </svg>
        )}
        <div className="plan-zoom">
          <button className="btn btn-icon" type="button" aria-label="Zoom in" onClick={() => zoomAt(1.2)}>
            <Plus />
          </button>
          <button className="btn btn-icon" type="button" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.2)}>
            <Minus />
          </button>
          <button
            className="btn btn-icon"
            type="button"
            aria-label="Fit room"
            onClick={() => {
              fitted.current = "";
              const next = fit(size.w, size.h, room.width, room.depth);
              fitScale.current = next.scale;
              setView(next);
              fitted.current = `${room.width}x${room.depth}`;
            }}
          >
            <Scan />
          </button>
        </div>
      </div>
      <div className="plan-foot">
        <span>
          {hover ? (
            <>
              <strong>
                {hover.x.toFixed(1)} m, {hover.y.toFixed(1)} m
              </strong>
            </>
          ) : (
            "Move over the plan"
          )}
        </span>
        {cell !== null && result ? (
          <>
            <span>
              SPL <strong>{result.spl[cell].toFixed(1)}</strong>
            </span>
            <span>
              SNR <strong>{result.snr[cell].toFixed(1)}</strong>
            </span>
            <span>
              <strong>{result.pass[cell] ? "Pass" : "Fail"}</strong>
            </span>
            {FREQ_LABELS.map((label, band) => (
              <span key={label}>
                {label} <strong>{result.bands[band * n + cell].toFixed(0)}</strong>
              </span>
            ))}
          </>
        ) : null}
        <span className="legend">
          <span>{range.lo}</span>
          <span className="legend-bar" style={{ background: legendGradient(mapMode, colorScale) }} />
          <span>{range.hi}</span>
        </span>
        {result ? (
          <span>
            Mean <strong>{result.mean.toFixed(1)}</strong> · min <strong>{result.min.toFixed(1)}</strong> · max{" "}
            <strong>{result.max.toFixed(1)}</strong> · pass <strong>{result.passPct.toFixed(0)}%</strong> · worst SNR{" "}
            <strong>{result.minSnr.toFixed(1)}</strong>
            {Math.abs(result.step - room.grid) > 0.05 ? ` · drawn at ${result.step.toFixed(1)} m` : ""}
          </span>
        ) : (
          <span>Calculating the grid…</span>
        )}
        <span className="hint">
          {background ? `Background: ${background.name}. ` : ""}
          {hint}
        </span>
      </div>
    </section>
  );
}

function SpeakerGlyph({
  sp,
  model,
  selected,
  showLabel,
  fi,
  screen,
  scale,
  listenerZ,
}: {
  sp: { id: string; tag: string; x: number; y: number; z: number; azimuth: number; tilt: number; mount: "ceiling" | "wall"; enabled: boolean };
  model: SpeakerModel | undefined;
  selected: boolean;
  showLabel: boolean;
  fi: number;
  screen: (x: number, y: number) => { x: number; y: number };
  scale: number;
  listenerZ: number;
}) {
  const origin = screen(sp.x, sp.y);
  const live = sp.enabled && canCalculate(model);
  const polar = model?.horizontal[fi];
  const half = polar ? beamHalfDeg(polar) : 60;
  const rad = (sp.azimuth * Math.PI) / 180;
  const reach = aimReachM(sp.mount, sp.tilt, scale);
  const tip = screen(sp.x + Math.sin(rad) * reach, sp.y + Math.cos(rad) * reach);
  let wedge = "";
  if (sp.mount === "wall" && sp.tilt > -60 && live) {
    const length = 3.2;
    const steps = 10;
    const pts: string[] = [`${origin.x},${origin.y}`];
    for (let i = 0; i <= steps; i++) {
      const a = ((sp.azimuth - half + (2 * half * i) / steps) * Math.PI) / 180;
      const p = screen(sp.x + Math.sin(a) * length, sp.y + Math.cos(a) * length);
      pts.push(`${p.x},${p.y}`);
    }
    wedge = pts.join(" ");
  }
  const drop = Math.abs(sp.z - listenerZ);
  const down = sp.mount === "ceiling" || sp.tilt <= -60;
  const radius = down && polar ? Math.min(8, drop * Math.tan((Math.min(half, 75) * Math.PI) / 180)) : 0;
  const bodyClass = !sp.enabled ? "off" : !canCalculate(model) ? "blocked" : selected ? "on" : "live";
  const mountName = sp.mount === "ceiling" ? "Ceiling" : "Wall";
  return (
    <g>
      {wedge ? <polygon className="wedge" points={wedge} /> : null}
      {radius > 0.2 ? <circle className="foot" cx={origin.x} cy={origin.y} r={radius * scale} /> : null}
      <line className="aim-line" x1={origin.x} y1={origin.y} x2={tip.x} y2={tip.y} />
      <polygon className="aim-head" points={aimHead(tip.x, tip.y, origin.x, origin.y)} />
      {sp.mount === "ceiling" ? (
        <g>
          <circle className={`sp-body ceiling ${bodyClass}`} cx={origin.x} cy={origin.y} r={selected ? 13 : 11} />
          <circle className="sp-bore" cx={origin.x} cy={origin.y} r={4} />
        </g>
      ) : (
        <polygon
          className={`sp-body wall ${bodyClass}`}
          points={wallTriangle(origin.x, origin.y, sp.azimuth, selected ? 15 : 13)}
        />
      )}
      {showLabel ? (
        <text className="sp-label" x={origin.x + 16} y={origin.y - 6}>
          {sp.tag}
          <tspan className="sp-mount" x={origin.x + 16} dy="12">
            {mountName}
          </tspan>
        </text>
      ) : null}
      <circle className="aim-handle" cx={tip.x} cy={tip.y} r={8} />
    </g>
  );
}

function aimHead(tx: number, ty: number, ox: number, oy: number): string {
  const ang = Math.atan2(ty - oy, tx - ox);
  const back = 11;
  const wing = 5;
  const pts = [
    [tx, ty],
    [tx - Math.cos(ang) * back + Math.cos(ang + Math.PI / 2) * wing, ty - Math.sin(ang) * back + Math.sin(ang + Math.PI / 2) * wing],
    [tx - Math.cos(ang) * back - Math.cos(ang + Math.PI / 2) * wing, ty - Math.sin(ang) * back - Math.sin(ang + Math.PI / 2) * wing],
  ];
  return pts.map((p) => `${p[0]},${p[1]}`).join(" ");
}

function wallTriangle(x: number, y: number, azimuth: number, size: number): string {
  const rad = ((azimuth - 90) * Math.PI) / 180;
  const nose = size;
  const back = size * 0.72;
  const pts = [
    [x + Math.cos(rad) * nose, y + Math.sin(rad) * nose],
    [x + Math.cos(rad + 2.45) * back, y + Math.sin(rad + 2.45) * back],
    [x + Math.cos(rad - 2.45) * back, y + Math.sin(rad - 2.45) * back],
  ];
  return pts.map((p) => `${p[0]},${p[1]}`).join(" ");
}
