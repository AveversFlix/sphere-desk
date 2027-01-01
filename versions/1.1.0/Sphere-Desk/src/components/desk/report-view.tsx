import { useEffect, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
import { cellAt } from "@/lib/acoustics/engine";
import type { CoverageResult } from "@/lib/acoustics/engine";
import { materialById } from "@/lib/acoustics/catalog";
import { FREQ_LABELS } from "@/lib/acoustics/types";
import { modelMap, useDesk } from "@/lib/coverage/store";
import { bitmapFromDataUrl } from "@/lib/coverage/bitmap";
import { trySaveText } from "@/lib/coverage/save-text";
import { planSnapshot } from "@/components/desk/plan-shot";
import { reportBlocked } from "@/lib/coverage/security-bridge";

export function ReportView({ result, onClose }: { result: CoverageResult | null; onClose: () => void }) {
  const name = useDesk((s) => s.name);
  const room = useDesk((s) => s.room);
  const speakers = useDesk((s) => s.speakers);
  const barriers = useDesk((s) => s.barriers);
  const aimPoints = useDesk((s) => s.aimPoints);
  const library = useDesk((s) => s.library);
  const colorScale = useDesk((s) => s.colorScale);
  const background = useDesk((s) => s.background);
  const [shots, setShots] = useState<{ spl: string; snr: string; pass: string } | null>(null);
  const [reportText, setReportText] = useState("");
  const [showReportText, setShowReportText] = useState(false);
  const models = modelMap(library);

  useEffect(() => {
    if (!result) return;
    let dead = false;
    const common = { result, colorScale, room, speakers, barriers, aimPoints, background };
    void Promise.all([
      planSnapshot({ ...common, mode: "spl", title: "SPL" }),
      planSnapshot({ ...common, mode: "snr", title: "SNR" }),
      planSnapshot({ ...common, mode: "pass", title: "Pass / fail" }),
    ]).then(([spl, snr, pass]) => {
      if (!dead) setShots({ spl, snr, pass });
    });
    return () => {
      dead = true;
    };
  }, [result, colorScale, room, speakers, barriers, aimPoints, background]);

  const n = result ? result.nx * result.ny : 0;
  const when = new Date().toLocaleString();

  function reportHtml() {
    const file = useDesk.getState().snapshot();
    const article = document.getElementById("coverage-report");
    const clone = article?.cloneNode(true) as HTMLElement | undefined;
    if (clone && shots) {
      clone.querySelectorAll("canvas[data-shot]").forEach((node) => {
        const key = node.getAttribute("data-shot");
        const src = key === "spl" || key === "snr" || key === "pass" ? shots[key] : "";
        const img = document.createElement("img");
        img.alt = node.getAttribute("aria-label") || "Coverage map";
        if (src) img.src = src;
        node.replaceWith(img);
      });
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(file.name)} coverage report</title>
      <style>body{font-family:system-ui,Segoe UI,Arial,sans-serif;color:#1a2b4a;background:#f7fbff;margin:24px;} img,canvas{max-width:100%;border:1px solid #b7cbe2;background:#1a2b4a;} table{border-collapse:collapse;width:100%;margin:12px 0 24px;} td,th{border-bottom:1px solid #b7cbe2;padding:6px;text-align:left;font-size:13px;} h1{font-size:22px;} h2{font-size:16px;margin-top:28px;}</style>
      </head><body>${clone?.innerHTML ?? ""}</body></html>`;
  }

  function download() {
    const file = useDesk.getState().snapshot();
    const html = reportHtml();
    const filename = `${file.name.replace(/[^\w.-]+/g, "_") || "coverage"}-report.html`;
    setReportText(html);
    const saved = trySaveText(filename, html, "text/html");
    if (saved === "blocked") setShowReportText(true);
  }

  function printReport() {
    try {
      window.print();
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      reportBlocked({
        what: "Print",
        rule: "No specific rule was identified. The block may have been caused by antivirus, a proxy, or a DLP tool. Check with IT.",
        detail: name,
      });
      setReportText(reportHtml());
      setShowReportText(true);
    }
  }

  return (
    <div className="report-layer" role="dialog" aria-label="Coverage report">
      <div className="report-bar">
        <strong>Coverage report</strong>
        <span className="spacer" />
        <button type="button" className="btn" onClick={printReport}>
          <Printer /> Print
        </button>
        <button type="button" className="btn" onClick={download}>
          Download HTML
        </button>
        <button type="button" className="btn" onClick={() => setShowReportText(true)}>
          Show report text
        </button>
        <button type="button" className="btn btn-icon" aria-label="Close report" onClick={onClose}>
          <X />
        </button>
      </div>
      <article className="report-sheet" id="coverage-report">
        <h1>{name}</h1>
        <p className="report-meta">
          {when} · Room {room.width.toFixed(1)} × {room.depth.toFixed(1)} m · listener {room.listenerZ.toFixed(1)} m · grid{" "}
          {room.grid.toFixed(2)} m
        </p>
        <p>
          Target {room.targetSpl.toFixed(0)} dB SPL and {room.minSnr.toFixed(0)} dB SNR. Reflections: {room.reflectionOrder}. Diffraction{" "}
          {room.diffraction ? "on" : "off"}. Air absorption {room.air ? "on" : "off"}. Noise floor {FREQ_LABELS.map((label, i) => `${label} ${room.noise[i].toFixed(0)} dB`).join(", ")}.
        </p>
        {result ? (
          <p>
            Grid mean {result.mean.toFixed(1)} dB · min {result.min.toFixed(1)} · max {result.max.toFixed(1)} · pass {result.passPct.toFixed(0)}% · worst SNR{" "}
            {result.minSnr.toFixed(1)} dB.
          </p>
        ) : (
          <p>Coverage is still calculating.</p>
        )}

        <h2>Maps</h2>
        <div className="report-maps">
          {shots ? (
            <>
              <figure>
                <MapCanvas dataUrl={shots.spl} shot="spl" label="SPL coverage map" />
                <figcaption>SPL. Ceiling cans are teal circles. Wall loudspeakers are amber wedges. Crosshairs are aim points.</figcaption>
              </figure>
              <figure>
                <MapCanvas dataUrl={shots.snr} shot="snr" label="SNR coverage map" />
                <figcaption>SNR against the noise floor above.</figcaption>
              </figure>
              <figure>
                <MapCanvas dataUrl={shots.pass} shot="pass" label="Pass and fail coverage map" />
                <figcaption>Pass (teal) needs both the SPL target and the SNR target. Fail is rust.</figcaption>
              </figure>
            </>
          ) : (
            <p>Drawing the maps…</p>
          )}
        </div>
        {showReportText && reportText ? (
          <div className="file-fallback">
            <p>Select this report, copy it, and save it as an .html file if the download did not start.</p>
            <textarea readOnly value={reportText} aria-label="Coverage report HTML" />
          </div>
        ) : null}

        <h2>Loudspeakers</h2>
        <table>
          <thead>
            <tr>
              <th>Tag</th>
              <th>Mount</th>
              <th>Model</th>
              <th>Tap</th>
              <th>X</th>
              <th>Y</th>
              <th>Z</th>
              <th>Az</th>
              <th>Tilt</th>
              <th>On</th>
            </tr>
          </thead>
          <tbody>
            {speakers.map((sp) => {
              const model = models.get(sp.modelId);
              return (
                <tr key={sp.id}>
                  <td>{sp.tag}</td>
                  <td>{sp.mount === "ceiling" ? "Ceiling" : "Wall"}</td>
                  <td>
                    {model ? `${model.manufacturer} ${model.name}` : "Missing"}
                    {model?.origin === "estimated" ? " (estimated)" : ""}
                  </td>
                  <td>{sp.tapWatts} W</td>
                  <td>{sp.x.toFixed(2)}</td>
                  <td>{sp.y.toFixed(2)}</td>
                  <td>{sp.z.toFixed(2)}</td>
                  <td>{sp.azimuth.toFixed(0)}°</td>
                  <td>{sp.tilt.toFixed(0)}°</td>
                  <td>{sp.enabled ? "Yes" : "No"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <h2>Aim points</h2>
        {aimPoints.length === 0 ? (
          <p>No aim points. Use Pin on the plan to sample a location.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>X</th>
                <th>Y</th>
                <th>SPL</th>
                <th>SNR</th>
                <th>Result</th>
                {FREQ_LABELS.map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {aimPoints.map((pin) => {
                const cell = result ? cellAt(result, pin.x, pin.y) : null;
                return (
                  <tr key={pin.id}>
                    <td>{pin.name}</td>
                    <td>{pin.x.toFixed(2)}</td>
                    <td>{pin.y.toFixed(2)}</td>
                    <td>{cell !== null && result ? result.spl[cell].toFixed(1) : "—"}</td>
                    <td>{cell !== null && result ? result.snr[cell].toFixed(1) : "—"}</td>
                    <td>{cell !== null && result ? (result.pass[cell] ? "Pass" : "Fail") : "—"}</td>
                    {FREQ_LABELS.map((label, band) => (
                      <td key={label}>{cell !== null && result ? result.bands[band * n + cell].toFixed(1) : "—"}</td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <h2>Barriers</h2>
        {barriers.length === 0 ? (
          <p>No barriers.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Material</th>
                <th>Base</th>
                <th>Height</th>
                <th>1 kHz α / ρ / τ</th>
              </tr>
            </thead>
            <tbody>
              {barriers.map((b) => {
                const band = b.bands[0];
                return (
                  <tr key={b.id}>
                    <td>{b.name}</td>
                    <td>{materialById(b.materialId).name}</td>
                    <td>{b.base.toFixed(2)} m</td>
                    <td>{b.height.toFixed(2)} m</td>
                    <td>
                      {band.alpha.toFixed(2)} / {band.rho.toFixed(2)} / {band.tau.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p className="report-meta">
          Coefficients are locked so absorption + reflection + transmission = 1. Estimated catalog polars are not measured GLL balloons.
          Speech weighting is 35% / 35% / 20% / 10% at 1 / 2 / 4 / 8 kHz.
        </p>
      </article>
    </div>
  );
}

function MapCanvas({ dataUrl, shot, label }: { dataUrl: string; shot: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !dataUrl) return;
    let dead = false;
    void bitmapFromDataUrl(dataUrl).then((bmp) => {
      if (dead || !bmp || !ref.current) {
        bmp?.close();
        return;
      }
      ref.current.width = bmp.width;
      ref.current.height = bmp.height;
      const ctx = ref.current.getContext("2d");
      ctx?.drawImage(bmp, 0, 0);
      bmp.close();
    });
    return () => {
      dead = true;
    };
  }, [dataUrl]);
  return <canvas ref={ref} data-shot={shot} role="img" aria-label={label} />;
}

function escapeHtml(value: string): string {
  const amp = "\u0026amp;";
  const lt = "\u0026lt;";
  const gt = "\u0026gt;";
  const quot = "\u0026quot;";
  return value.replaceAll("&", amp).replaceAll("<", lt).replaceAll(">", gt).replaceAll('"', quot);
}
