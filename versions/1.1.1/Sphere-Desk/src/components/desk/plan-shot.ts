import type { CoverageResult } from "@/lib/acoustics/engine";
import type { AimPoint, Barrier, ColorScale, MapMode, PlanBackground, PlacedSpeaker } from "@/lib/acoustics/types";
import { activeStops } from "@/components/desk/colormap";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function paintHeat(
  result: CoverageResult,
  mode: MapMode,
  scale: ColorScale,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = result.nx;
  canvas.height = result.ny;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const stops = activeStops(mode, scale);
  const img = ctx.createImageData(result.nx, result.ny);
  for (let j = 0; j < result.ny; j++) {
    const src = (result.ny - 1 - j) * result.nx;
    for (let i = 0; i < result.nx; i++) {
      const cell = src + i;
      const value = mode === "snr" ? result.snr[cell] : mode === "pass" ? result.pass[cell] : result.spl[cell];
      let color = mode === "pass" ? (value ? "#3cba8b" : "#b44730") : "#1c3d4a";
      if (mode !== "pass" && stops.length) {
        color = stops[stops.length - 1].color;
        for (const stop of stops) {
          if (value <= stop.value) {
            color = stop.color;
            break;
          }
        }
      }
      const v = Number.parseInt(color.slice(1), 16);
      const p = (j * result.nx + i) * 4;
      img.data[p] = (v >> 16) & 255;
      img.data[p + 1] = (v >> 8) & 255;
      img.data[p + 2] = v & 255;
      img.data[p + 3] = 230;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export async function planSnapshot(opts: {
  result: CoverageResult;
  mode: MapMode;
  colorScale: ColorScale;
  room: { width: number; depth: number };
  speakers: PlacedSpeaker[];
  barriers: Barrier[];
  aimPoints: AimPoint[];
  background: PlanBackground | null;
  title: string;
}): Promise<string> {
  const w = 960;
  const h = 540;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#10140f";
  ctx.fillRect(0, 0, w, h);
  const pad = 36;
  const scale = Math.min((w - pad * 2) / opts.room.width, (h - pad * 2 - 18) / opts.room.depth);
  const ox = (w - opts.room.width * scale) / 2;
  const oy = pad + 8;
  const rw = opts.room.width * scale;
  const rh = opts.room.depth * scale;
  const toX = (x: number) => ox + x * scale;
  const toY = (y: number) => oy + rh - y * scale;

  ctx.fillStyle = "#171d16";
  ctx.fillRect(ox, oy, rw, rh);
  if (opts.background) {
    const img = await loadImage(opts.background.dataUrl);
    if (img) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0.05, opts.background.opacity));
      const ix = toX(opts.background.x);
      const iy = toY(opts.background.y + opts.background.heightM);
      ctx.drawImage(img, ix, iy, opts.background.widthM * scale, opts.background.heightM * scale);
      ctx.restore();
    }
  }
  const heat = paintHeat(opts.result, opts.mode, opts.colorScale);
  ctx.drawImage(heat, ox, oy, rw, rh);
  ctx.strokeStyle = "#6d7a64";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox, oy, rw, rh);

  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (const barrier of opts.barriers) {
    if (barrier.points.length < 2) continue;
    ctx.beginPath();
    barrier.points.forEach((p, i) => {
      const x = toX(p.x);
      const y = toY(p.y);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = barrier.materialId === "metal" ? "#b7c3ce" : "#efe8d6";
    ctx.stroke();
  }

  ctx.font = "600 13px sans-serif";
  ctx.textAlign = "left";
  for (const sp of opts.speakers) {
    const x = toX(sp.x);
    const y = toY(sp.y);
    ctx.beginPath();
    if (sp.mount === "ceiling") {
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fillStyle = sp.enabled ? "#3cba8b" : "#3d4a38";
      ctx.fill();
      ctx.strokeStyle = "#10140f";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = sp.enabled ? "#e2a53a" : "#3d4a38";
      ctx.beginPath();
      const rad = ((sp.azimuth - 90) * Math.PI) / 180;
      const nose = 11;
      ctx.moveTo(x + Math.cos(rad) * nose, y + Math.sin(rad) * nose);
      ctx.lineTo(x + Math.cos(rad + 2.4) * 7, y + Math.sin(rad + 2.4) * 7);
      ctx.lineTo(x + Math.cos(rad - 2.4) * 7, y + Math.sin(rad - 2.4) * 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "#efe8d6";
    ctx.fillText(sp.tag, x + 10, y - 8);
  }

  ctx.font = "12px sans-serif";
  for (const pin of opts.aimPoints) {
    const x = toX(pin.x);
    const y = toY(pin.y);
    ctx.strokeStyle = "#efe8d6";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 7, y);
    ctx.lineTo(x + 7, y);
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x, y + 7);
    ctx.stroke();
    ctx.fillStyle = "#efe8d6";
    ctx.fillText(pin.name, x + 8, y + 14);
  }

  ctx.fillStyle = "#efe8d6";
  ctx.font = "600 14px sans-serif";
  ctx.fillText(opts.title, 16, 22);
  return canvas.toDataURL("image/png");
}
