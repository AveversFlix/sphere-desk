import { useEffect, useState } from "react";
import { Check, Copy, Trash2, X } from "lucide-react";
import { BUILTIN_MODELS, MATERIALS, lockEnergy, materialById } from "@/lib/acoustics/catalog";
import { canCalculate, cellAt } from "@/lib/acoustics/engine";
import type { CoverageResult } from "@/lib/acoustics/engine";
import { FREQ_LABELS } from "@/lib/acoustics/types";
import type { BandMaterial, Barrier, PlacedSpeaker, SpeakerModel } from "@/lib/acoustics/types";
import { COLOR_SCHEMES, paintBar, schemeScale } from "@/components/desk/colormap";
import { allModels, clampRoom, useDesk } from "@/lib/coverage/store";
import { buildValidationFixture } from "@/lib/gll/fixture";
import { importSpeakerBytes, parseGll } from "@/lib/gll/parse";
import type { GllImport } from "@/lib/gll/parse";
import { PolarPlot } from "@/components/desk/polar-plot";
import { beamwidth6, onAxisSpl } from "@/components/desk/geometry";

type Tab = "selection" | "room" | "library";

export function SidePanel({ result }: { result: CoverageResult | null }) {
  const [tab, setTab] = useState<Tab>("selection");
  const [report, setReport] = useState<GllImport | null>(null);
  const [hot, setHot] = useState(false);
  const selectedId = useDesk((s) => s.selectedId);
  const selectedKind = useDesk((s) => s.selectedKind);

  useEffect(() => {
    if (selectedId) setTab("selection");
  }, [selectedId, selectedKind]);

  async function ingest(files: FileList | File[]) {
    const list = [...files];
    let last: GllImport | null = null;
    const accepted: SpeakerModel[] = [];
    for (const file of list) {
      const parsed = importSpeakerBytes(await file.arrayBuffer(), file.name);
      last = parsed;
      if (parsed.ok) accepted.push(...parsed.models);
    }
    if (accepted.length) {
      const have = new Set(useDesk.getState().library.map((m) => `${m.manufacturer}|${m.name}`));
      useDesk.getState().addModels(accepted.filter((m) => !have.has(`${m.manufacturer}|${m.name}`)));
    }
    setReport(last);
    setTab("library");
  }

  useEffect(() => {
    function allow(e: DragEvent) {
      if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
    }
    function onDrop(e: DragEvent) {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      setHot(false);
      void ingest(e.dataTransfer.files);
    }
    window.addEventListener("dragover", allow);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", allow);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <aside className="side">
      <div className="tabs" role="tablist">
        {(
          [
            ["selection", "Speakers & Barriers"],
            ["room", "Room & Acoustics"],
            ["library", "Library"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "selection" ? <SelectionTab result={result} /> : null}
      {tab === "room" ? <RoomTab /> : null}
      {tab === "library" ? (
        <LibraryTab
          report={report}
          hot={hot}
          setHot={setHot}
          onFiles={(files) => void ingest(files)}
          onCheck={() => {
            const parsed = parseGll(buildValidationFixture());
            setReport(parsed);
            if (parsed.ok) {
              const have = new Set(useDesk.getState().library.map((m) => `${m.manufacturer}|${m.name}`));
              useDesk.getState().addModels(parsed.models.filter((m) => !have.has(`${m.manufacturer}|${m.name}`)));
            }
          }}
        />
      ) : null}
    </aside>
  );
}

function SelectionTab({ result }: { result: CoverageResult | null }) {
  const speakers = useDesk((s) => s.speakers);
  const barriers = useDesk((s) => s.barriers);
  const aimPoints = useDesk((s) => s.aimPoints);
  const library = useDesk((s) => s.library);
  const selectedId = useDesk((s) => s.selectedId);
  const selectedKind = useDesk((s) => s.selectedKind);
  const select = useDesk((s) => s.select);
  const models = allModels(library);
  const speaker = speakers.find((s) => s.id === selectedId);
  const barrier = barriers.find((b) => b.id === selectedId);

  return (
    <>
      <section className="panel-section">
        <h2>Loudspeakers</h2>
        <div className="stack">
          {speakers.map((sp) => {
            const model = models.find((m) => m.id === sp.modelId);
            const on = selectedKind === "speaker" && sp.id === selectedId;
            return (
              <div key={sp.id} className={on ? "row on" : "row"}>
                <button type="button" className="row-btn" onClick={() => select(sp.id, "speaker")}>
                  <b>
                    {sp.tag} · {sp.tapWatts} W
                  </b>
                  <small>
                    {sp.mount === "ceiling" ? "Ceiling" : "Wall"} · {model?.name ?? "Missing model"} · az {sp.azimuth.toFixed(0)}°
                  </small>
                </button>
                <button type="button" className="btn" onClick={() => useDesk.getState().copySpeaker(sp.id)}>
                  <Copy /> Copy
                </button>
                <button
                  type="button"
                  className="btn"
                  aria-pressed={sp.enabled}
                  onClick={() => useDesk.getState().updateSpeaker(sp.id, { enabled: !sp.enabled })}
                >
                  {sp.enabled ? "On" : "Off"}
                </button>
              </div>
            );
          })}
          {speakers.length === 0 ? <p className="note">No loudspeakers on the plan. Add one from the library.</p> : null}
        </div>
      </section>
      {selectedKind === "speaker" && speaker ? (
        <SpeakerForm speaker={speaker} models={models} result={result} />
      ) : selectedKind === "barrier" && barrier ? (
        <BarrierForm barrier={barrier} />
      ) : selectedKind === "aim" && aimPoints.some((p) => p.id === selectedId) ? (
        <AimForm id={selectedId ?? ""} result={result} />
      ) : (
        <section className="panel-section">
          <h2>Nothing selected</h2>
          <p className="note">
            Click a loudspeaker or a barrier on the plan. V selects, A aims, B draws a barrier. Delete removes the selection.
          </p>
        </section>
      )}
      {barriers.length > 0 ? (
        <section className="panel-section">
          <h2>Barriers</h2>
          <div className="stack">
            {barriers.map((b) => (
              <div key={b.id} className={selectedId === b.id && selectedKind === "barrier" ? "row on" : "row"}>
                <button type="button" className="row-btn" onClick={() => select(b.id, "barrier")}>
                  <b>{b.name}</b>
                  <small>
                    {b.points.length} points · {materialById(b.materialId).name}
                  </small>
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <AimList />
    </>
  );
}

function AimList() {
  const aimPoints = useDesk((s) => s.aimPoints);
  const selectedId = useDesk((s) => s.selectedId);
  const selectedKind = useDesk((s) => s.selectedKind);
  const select = useDesk((s) => s.select);
  const setTool = useDesk((s) => s.setTool);
  return (
    <section className="panel-section">
      <h2>Aim points</h2>
      <p className="note">A pin samples SPL and SNR at that spot. They are listed in the coverage report.</p>
      <div className="stack">
        {aimPoints.map((pin) => (
          <div key={pin.id} className={selectedKind === "aim" && pin.id === selectedId ? "row on" : "row"}>
            <button type="button" className="row-btn" onClick={() => select(pin.id, "aim")}>
              <b>{pin.name}</b>
              <small>
                {pin.x.toFixed(1)} m, {pin.y.toFixed(1)} m
              </small>
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="btn" onClick={() => setTool("pin")}>
        Drop a pin
      </button>
    </section>
  );
}

function AimForm({ id, result }: { id: string; result: CoverageResult | null }) {
  const pin = useDesk((s) => s.aimPoints.find((p) => p.id === id));
  const updateAimPoint = useDesk((s) => s.updateAimPoint);
  const removeAimPoint = useDesk((s) => s.removeAimPoint);
  if (!pin) return null;
  const cell = result ? cellAt(result, pin.x, pin.y) : null;
  const n = result ? result.nx * result.ny : 0;
  return (
    <section className="panel-section stack">
      <h2>Aim point</h2>
      <label className="field">
        <span>Name</span>
        <input className="input" value={pin.name} onChange={(e) => updateAimPoint(pin.id, { name: e.target.value.slice(0, 16) })} />
      </label>
      {cell !== null && result ? (
        <p className="note">
          {result.spl[cell].toFixed(1)} dB SPL · {result.snr[cell].toFixed(1)} dB SNR · {result.pass[cell] ? "Pass" : "Fail"} ·{" "}
          {FREQ_LABELS.map((label, i) => `${label} ${result.bands[i * n + cell].toFixed(0)}`).join(" · ")}
        </p>
      ) : null}
      <button type="button" className="btn" onClick={() => removeAimPoint(pin.id)}>
        <Trash2 /> Remove {pin.name}
      </button>
    </section>
  );
}

function SpeakerForm({
  speaker,
  models,
  result,
}: {
  speaker: PlacedSpeaker;
  models: SpeakerModel[];
  result: CoverageResult | null;
}) {
  const updateSpeaker = useDesk((s) => s.updateSpeaker);
  const removeSpeaker = useDesk((s) => s.removeSpeaker);
  const model = models.find((m) => m.id === speaker.modelId);
  const cell = result ? cellAt(result, speaker.x, speaker.y) : null;
  const n = result ? result.nx * result.ny : 0;
  const measured = model?.origin === "gll";
  const allowed = canCalculate(model);

  return (
    <section className="panel-section stack">
      <div className="actions spread">
        <h2 className="tag-heading">{speaker.tag}</h2>
        {model ? (
          <span className={measured ? (model.validation.passed ? "chip ok" : "chip bad") : "chip warn"}>
            {measured ? (model.validation.passed ? "Measured" : "GLL blocked") : "Estimated 360°"}
          </span>
        ) : null}
      </div>
      {!model ? <p className="banner bad">This tag points at a model that is no longer in the library.</p> : null}
      {model && !allowed ? (
        <p className="banner bad">
          Manufacturer-measured coverage stays off until every decoder gate passes. This loudspeaker is drawn, but it does not add level to the map.
        </p>
      ) : null}
      <label className="field">
        <span>Tag</span>
        <input className="input" value={speaker.tag} onChange={(e) => updateSpeaker(speaker.id, { tag: e.target.value.slice(0, 12) })} />
      </label>
      <div className="seg mount-seg" role="group" aria-label="Mount">
        <button
          type="button"
          aria-pressed={speaker.mount !== "wall"}
          onClick={() => updateSpeaker(speaker.id, { mount: "ceiling", tilt: speaker.tilt > -60 ? -90 : speaker.tilt })}
        >
          Ceiling
        </button>
        <button
          type="button"
          aria-pressed={speaker.mount === "wall"}
          onClick={() => updateSpeaker(speaker.id, { mount: "wall", tilt: speaker.tilt <= -60 ? -12 : speaker.tilt })}
        >
          Wall
        </button>
      </div>
      <p className="note">
        Ceiling is a round down-firing can with a footprint ring. Wall is a wedge that points along the aim. The tag sits beside the symbol.
      </p>
      <label className="field">
        <span>Model</span>
        <select
          className="select"
          value={speaker.modelId}
          onChange={(e) => {
            const next = models.find((m) => m.id === e.target.value);
            updateSpeaker(speaker.id, {
              modelId: e.target.value,
              tapWatts: next?.taps.some((t) => t.watts === speaker.tapWatts) ? speaker.tapWatts : (next?.taps[0]?.watts ?? speaker.tapWatts),
            });
          }}
        >
          {models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.manufacturer} {m.name}
            </option>
          ))}
        </select>
      </label>
      <div className="fields-2">
        <label className="field">
          <span>Power tap</span>
          <select
            className="select"
            value={String(speaker.tapWatts)}
            onChange={(e) => updateSpeaker(speaker.id, { tapWatts: Number(e.target.value) })}
          >
            {model?.taps.map((tap) => (
              <option key={`${tap.label}-${tap.watts}`} value={tap.watts}>
                {tap.label} · {tap.watts} W
              </option>
            ))}
            {model && !model.taps.some((t) => t.watts === speaker.tapWatts) ? (
              <option value={speaker.tapWatts}>{speaker.tapWatts} W custom</option>
            ) : null}
          </select>
        </label>
        <label className="field">
          <span>Height z (m)</span>
          <input
            className="input"
            type="number"
            min={0}
            max={30}
            step={0.1}
            value={speaker.z.toFixed(2)}
            onChange={(e) => updateSpeaker(speaker.id, { z: clampRoom(Number(e.target.value), 0, 30) })}
          />
        </label>
        <label className="field">
          <span>Azimuth (°)</span>
          <input
            className="input"
            type="number"
            step={1}
            value={speaker.azimuth.toFixed(1)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) updateSpeaker(speaker.id, { azimuth: n });
            }}
          />
        </label>
        <label className="field">
          <span>Tilt (°)</span>
          <input
            className="input"
            type="number"
            min={-90}
            max={45}
            step={1}
            value={speaker.tilt.toFixed(1)}
            onChange={(e) => updateSpeaker(speaker.id, { tilt: clampRoom(Number(e.target.value), -90, 45) })}
          />
        </label>
      </div>
      <p className="note">0° azimuth aims up the page, clockwise. Tilt 0 is horizontal. Negative tilt aims down. −90 is straight down.</p>
      {model ? (
        <>
          <PolarPlot model={model} />
          <table className="grid-table">
            <thead>
              <tr>
                <th></th>
                {FREQ_LABELS.map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1 m on axis</td>
                {model.sensitivity.map((sens, i) => (
                  <td key={i}>{onAxisSpl(sens, speaker.tapWatts).toFixed(1)}</td>
                ))}
              </tr>
              <tr>
                <td>H −6 dB</td>
                {model.horizontal.map((polar, i) => (
                  <td key={i}>{beamwidth6(polar)}°</td>
                ))}
              </tr>
              <tr>
                <td>V −6 dB</td>
                {model.vertical.map((polar, i) => (
                  <td key={i}>{beamwidth6(polar)}°</td>
                ))}
              </tr>
              <tr>
                <td>Rear H</td>
                {model.horizontal.map((polar, i) => (
                  <td key={i}>{polar[180]?.toFixed(0)}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="note">
            On-axis levels are sensitivity plus 10 log of the tap watts, at 1 m, before distance, air, barriers and aiming.
            {model.reference.parsed
              ? ` File reference ${model.reference.voltage.toFixed(2)} V, ${model.reference.distanceM.toFixed(2)} m, ${model.reference.impedance.toFixed(1)} Ω.`
              : " Sensitivity is the calibrated 0° magnitude. This file did not store a separate voltage, distance or impedance."}
          </p>
          <p className="note">{model.notes}</p>
          {measured ? <GateList model={model} /> : null}
        </>
      ) : null}
      {cell !== null && result ? (
        <p className="note">
          Under this tag, at listener height: {result.spl[cell].toFixed(1)} dB SPL, {result.snr[cell].toFixed(1)} dB SNR,{" "}
          {FREQ_LABELS.map((label, i) => `${label} ${result.bands[i * n + cell].toFixed(0)}`).join(" · ")}.
        </p>
      ) : null}
      <label className="check-row">
        <input type="checkbox" checked={speaker.enabled} onChange={(e) => updateSpeaker(speaker.id, { enabled: e.target.checked })} />
        Include in the sum
      </label>
      <button type="button" className="btn" onClick={() => removeSpeaker(speaker.id)}>
        <Trash2 /> Remove {speaker.tag}
      </button>
    </section>
  );
}

function GateList({ model }: { model: SpeakerModel }) {
  const passed = model.validation.checks.filter((c) => c.pass).length;
  return (
    <div>
      <h2>
        Decoder gates {passed}/{model.validation.checks.length}
      </h2>
      <ul className="checks">
        {model.validation.checks.map((check) => (
          <li key={check.id}>
            {check.pass ? <Check className="mark ok" /> : <X className="mark bad" />}
            <div>
              <strong>{check.label}</strong>
              <p>{check.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarrierForm({ barrier }: { barrier: Barrier }) {
  const updateBarrier = useDesk((s) => s.updateBarrier);
  const removeBarrier = useDesk((s) => s.removeBarrier);
  const listenerZ = useDesk((s) => s.room.listenerZ);

  function setBand(fi: number, key: keyof BandMaterial, value: number) {
    const bands = barrier.bands.map((band, i) => (i === fi ? lockEnergy(band, key, value) : band)) as Barrier["bands"];
    updateBarrier(barrier.id, { bands, materialId: "custom" });
  }

  return (
    <section className="panel-section stack">
      <h2>Barrier</h2>
      <label className="field">
        <span>Name</span>
        <input
          className="input"
          value={barrier.name}
          onChange={(e) => updateBarrier(barrier.id, { name: e.target.value.slice(0, 40) })}
        />
      </label>
      <label className="field">
        <span>Material</span>
        <select
          className="select"
          value={MATERIALS.some((m) => m.id === barrier.materialId) ? barrier.materialId : "custom"}
          onChange={(e) => {
            const preset = materialById(e.target.value);
            updateBarrier(barrier.id, {
              materialId: preset.id,
              bands: preset.bands.map((b) => ({ ...b })) as Barrier["bands"],
            });
          }}
        >
          {MATERIALS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          {MATERIALS.some((m) => m.id === barrier.materialId) ? null : <option value="custom">Custom</option>}
        </select>
      </label>
      <p className="note">{MATERIALS.some((m) => m.id === barrier.materialId) ? materialById(barrier.materialId).note : "Custom coefficients. They still sum to 1."}</p>
      <div className="fields-2">
        <Num
          label="Base (m)"
          value={barrier.base}
          min={0}
          max={20}
          step={0.1}
          onChange={(base) => updateBarrier(barrier.id, { base })}
        />
        <Num
          label="Height (m)"
          value={barrier.height}
          min={0.2}
          max={20}
          step={0.1}
          onChange={(height) => updateBarrier(barrier.id, { height })}
        />
      </div>
      <p className="note">
        Listener height is {listenerZ.toFixed(1)} m. A face blocks, reflects or transmits only between {barrier.base.toFixed(1)} m and{" "}
        {(barrier.base + barrier.height).toFixed(1)} m. Drag a selected corner to reshape the polyline.
      </p>
      <div className="band-grid">
        {FREQ_LABELS.map((label, fi) => {
          const band = barrier.bands[fi];
          return (
            <div key={label} className="band-card">
              <h3>{label}</h3>
              <BandSlider label="Absorb" value={band.alpha} onChange={(alpha) => setBand(fi, "alpha", alpha)} />
              <BandSlider label="Reflect" value={band.rho} onChange={(rho) => setBand(fi, "rho", rho)} />
              <BandSlider label="Transmit" value={band.tau} onChange={(tau) => setBand(fi, "tau", tau)} />
            </div>
          );
        })}
      </div>
      <p className="note">
        Absorption, reflection and transmission are locked so they sum to 1. Moving one rescales the other two and keeps their ratio.
        A blocked path also gets a Maekawa edge term when diffraction is on.
      </p>
      <button type="button" className="btn" onClick={() => removeBarrier(barrier.id)}>
        <Trash2 /> Remove barrier
      </button>
    </section>
  );
}

function BandSlider({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="slim">
      <span>{label}</span>
      <input type="range" min={0} max={1} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <b>{value.toFixed(2)}</b>
    </label>
  );
}

function RoomTab() {
  const room = useDesk((s) => s.room);
  const patchRoom = useDesk((s) => s.patchRoom);
  return (
    <>
    <section className="panel-section stack">
      <h2>Listening plane</h2>
      <div className="fields-2">
        <Num label="Width (m)" value={room.width} min={4} max={300} step={0.5} onChange={(width) => patchRoom({ width })} />
        <Num label="Depth (m)" value={room.depth} min={4} max={300} step={0.5} onChange={(depth) => patchRoom({ depth })} />
        <Num
          label="Listener z"
          value={room.listenerZ}
          min={0}
          max={8}
          step={0.1}
          onChange={(listenerZ) => patchRoom({ listenerZ })}
        />
        <Num label="Target SPL" value={room.targetSpl} min={50} max={110} step={1} onChange={(targetSpl) => patchRoom({ targetSpl })} />
        <Num label="Min SNR" value={room.minSnr} min={0} max={30} step={1} onChange={(minSnr) => patchRoom({ minSnr })} />
      </div>
      <h2>Noise floor</h2>
      <div className="fields-2">
        {FREQ_LABELS.map((label, fi) => (
          <Num
            key={label}
            label={`${label} dB`}
            value={room.noise[fi]}
            min={20}
            max={90}
            step={1}
            onChange={(value) => {
              const noise = [...room.noise] as typeof room.noise;
              noise[fi] = value;
              patchRoom({ noise });
            }}
          />
        ))}
      </div>
      <label className="field">
        <span>Reflections</span>
        <select
          className="select"
          value={String(room.reflectionOrder)}
          onChange={(e) => patchRoom({ reflectionOrder: Number(e.target.value) as 0 | 1 | 2 })}
        >
          <option value="0">Direct only</option>
          <option value="1">One bounce</option>
          <option value="2">Two bounces</option>
        </select>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={room.diffraction} onChange={(e) => patchRoom({ diffraction: e.target.checked })} />
        Simplified edge diffraction
      </label>
      <label className="check-row">
        <input type="checkbox" checked={room.air} onChange={(e) => patchRoom({ air: e.target.checked })} />
        Air absorption
      </label>
      <p className="note">
        The listening plane can be up to 300 m by 300 m. Grid resolution is the High / Medium / Fast control beside the frequencies.
        The map sums incoherent energy at 1, 2, 4 and 8 kHz only. Speech is 35% / 35% / 20% / 10% across those bands. Distance is 20 log.
        Air loss follows a 20 °C, 50% RH approximation of ISO 9613-1. This is a design desk, not a substitute for a full electroacoustic model.
      </p>
    </section>
    <ColorSection />
    <PlanSection />
    </>
  );
}

function ColorSection() {
  const colorScale = useDesk((s) => s.colorScale);
  const mapMode = useDesk((s) => s.mapMode);
  const setColorScale = useDesk((s) => s.setColorScale);
  const band = mapMode === "snr" ? "snr" : "spl";
  const stops = colorScale[band];

  function write(next: typeof stops) {
    setColorScale({ ...colorScale, scheme: "custom", [band]: next });
  }

  return (
    <section className="panel-section stack">
      <h2>Heat colours</h2>
      <label className="field">
        <span>Scheme</span>
        <select
          className="select"
          value={colorScale.scheme}
          onChange={(e) => {
            const id = e.target.value;
            if (id === "custom") return;
            if (id === "glacier" || id === "ember" || id === "thermal" || id === "signal" || id === "ocean" || id === "dusk" || id === "magma") {
              setColorScale(schemeScale(id));
            }
          }}
        >
          {COLOR_SCHEMES.map((scheme) => (
            <option key={scheme.id} value={scheme.id}>
              {scheme.name} · {scheme.id === "glacier" ? "8" : "7"} steps
            </option>
          ))}
          <option value="custom">Custom steps</option>
        </select>
      </label>
      <p className="note">
        Pick a scheme, or edit a step below. The colour chip and the hex box both change that step. “Up to” is the top of the band in{" "}
        {band === "snr" ? "dB SNR" : "dB SPL"}. The last colour also covers everything louder, and it is never white.
        {mapMode === "pass" ? " Pass / fail ignores these steps, so switch the map to SPL or SNR to preview them." : ""}
      </p>
      <div className="legend-bar" ref={(node) => paintBar(node, `linear-gradient(90deg, ${stops.map((s) => s.color).join(", ")})`)} />
      {stops.map((stop, index) => (
        <StopEditor
          key={index}
          stop={stop}
          index={index}
          canRemove={stops.length > 2}
          onColor={(color) => write(stops.map((item, i) => (i === index ? { ...item, color } : item)))}
          onValue={(value) => write(stops.map((item, i) => (i === index ? { ...item, value } : item)))}
          onRemove={() => write(stops.filter((_, i) => i !== index))}
        />
      ))}
      <button
        type="button"
        className="btn"
        onClick={() => {
          const last = stops[stops.length - 1];
          const prev = stops[stops.length - 2] ?? last;
          write([...stops, { value: Math.round(last.value + Math.max(3, last.value - prev.value)), color: "#1e3a6e" }]);
        }}
      >
        Add step
      </button>
    </section>
  );
}

function StopEditor({
  stop,
  index,
  canRemove,
  onColor,
  onValue,
  onRemove,
}: {
  stop: { value: number; color: string };
  index: number;
  canRemove: boolean;
  onColor: (color: string) => void;
  onValue: (value: number) => void;
  onRemove: () => void;
}) {
  const [hex, setHex] = useState(stop.color);
  useEffect(() => setHex(stop.color), [stop.color]);
  const chip = /^#[0-9a-fA-F]{6}$/.test(stop.color) ? stop.color : "#4663ac";
  return (
    <div className="stop-row">
      <input
        className="color-input"
        type="color"
        aria-label={`Colour ${index + 1}`}
        value={chip}
        onChange={(e) => onColor(e.target.value)}
      />
      <label className="field">
        <span>Hex</span>
        <input
          className="input hex-input"
          aria-label={`Hex colour ${index + 1}`}
          value={hex}
          spellCheck={false}
          onChange={(e) => {
            const value = e.target.value.trim();
            setHex(value);
            if (/^#[0-9a-fA-F]{6}$/.test(value)) onColor(value.toLowerCase());
          }}
        />
      </label>
      <label className="field">
        <span>Up to</span>
        <input
          className="input"
          type="number"
          step={1}
          aria-label={`Level ${index + 1}`}
          value={stop.value}
          onChange={(e) => {
            const value = Number(e.target.value);
            if (Number.isFinite(value)) onValue(value);
          }}
        />
      </label>
      <button type="button" className="btn btn-icon" aria-label="Remove colour step" disabled={!canRemove} onClick={onRemove}>
        <Trash2 />
      </button>
    </div>
  );
}

function PlanSection() {
  const background = useDesk((s) => s.background);
  const setBackground = useDesk((s) => s.setBackground);
  const setTool = useDesk((s) => s.setTool);
  const scaleA = useDesk((s) => s.scaleA);
  const scaleB = useDesk((s) => s.scaleB);
  const room = useDesk((s) => s.room);
  const patchRoom = useDesk((s) => s.patchRoom);
  const [metres, setMetres] = useState(5);
  const [note, setNote] = useState("");

  function loadFile(file: File) {
    if (typeof createImageBitmap !== "function") {
      setNote("This browser blocked picture decoding. The plan drawing was not added.");
      return;
    }
    void createImageBitmap(file)
      .then((bmp) => {
        const max = 1600;
        const factor = Math.min(1, max / Math.max(bmp.width, bmp.height));
        const w = Math.max(1, Math.round(bmp.width * factor));
        const h = Math.max(1, Math.round(bmp.height * factor));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bmp.close();
          setNote("This browser blocked picture drawing.");
          return;
        }
        ctx.drawImage(bmp, 0, 0, w, h);
        bmp.close();
        let dataUrl = "";
        try {
          dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        } catch {
          setNote("This browser blocked saving the drawing inside the project.");
          return;
        }
        const widthM = room.width;
        const heightM = widthM * (h / w);
        setBackground({
          name: file.name,
          dataUrl,
          opacity: 0.55,
          x: 0,
          y: Math.max(0, (room.depth - heightM) / 2),
          widthM,
          heightM,
        });
        useDesk.getState().setScalePoint("a", null);
        useDesk.getState().setScalePoint("b", null);
        setTool("scale");
        setNote("Click two known points on the drawing, then enter the real distance.");
      })
      .catch(() => {
        setNote("That image could not be read. A security rule may have blocked it.");
      });
  }

  function applyScale() {
    if (!background || !scaleA || !scaleB) {
      setNote("Pick two points with the Scale tool first.");
      return;
    }
    const dist = Math.hypot(scaleB.x - scaleA.x, scaleB.y - scaleA.y);
    if (dist < 0.05 || !(metres > 0)) {
      setNote("The two points are too close, or the distance is not valid.");
      return;
    }
    const factor = metres / dist;
    if (!(factor > 0.01 && factor < 100)) {
      setNote("That scale is outside a usable range. Check the two points and the distance.");
      return;
    }
    const relX = scaleA.x - background.x;
    const relY = scaleA.y - background.y;
    setBackground({
      ...background,
      x: scaleA.x - relX * factor,
      y: scaleA.y - relY * factor,
      widthM: background.widthM * factor,
      heightM: background.heightM * factor,
    });
    useDesk.getState().setScalePoint("b", {
      x: scaleA.x + (scaleB.x - scaleA.x) * factor,
      y: scaleA.y + (scaleB.y - scaleA.y) * factor,
    });
    setNote(`Scale set so those points are ${metres.toFixed(2)} m apart.`);
  }

  return (
    <section className="panel-section stack">
      <h2>Background plan</h2>
      <label className="drop">
        <strong>{background ? "Replace drawing" : "Import a plan"}</strong>
        <span>PNG or JPEG. It stays in this browser. Then measure two points.</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) loadFile(file);
            e.target.value = "";
          }}
        />
      </label>
      {background ? (
        <>
          <label className="field">
            <span>Transparency {Math.round(background.opacity * 100)}%</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={background.opacity}
              onChange={(e) => setBackground({ ...background, opacity: Number(e.target.value) })}
            />
          </label>
          <button type="button" className="btn" onClick={() => setTool("scale")}>
            Scale tool
          </button>
          <p className="note">
            {scaleA ? `A ${scaleA.x.toFixed(2)}, ${scaleA.y.toFixed(2)}` : "Point A not set."}
            {" · "}
            {scaleB ? `B ${scaleB.x.toFixed(2)}, ${scaleB.y.toFixed(2)}` : "Point B not set."}
          </p>
          <label className="field">
            <span>Real distance (m)</span>
            <input className="input" type="number" min={0.1} step={0.1} value={metres} onChange={(e) => setMetres(Number(e.target.value))} />
          </label>
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={applyScale}>
              Apply scale
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const width = clampRoom(Math.max(background.x + background.widthM, 4), 4, 300);
                const depth = clampRoom(Math.max(background.y + background.heightM, 4), 4, 300);
                patchRoom({ width, depth });
                setNote("Room size now covers the drawing.");
              }}
            >
              Fit room
            </button>
            <button type="button" className="btn" onClick={() => setBackground(null)}>
              Remove
            </button>
          </div>
        </>
      ) : (
        <p className="note">After import, click two points that you know the distance between and type that distance in metres.</p>
      )}
      {note ? <p className="banner">{note}</p> : null}
    </section>
  );
}

function Num({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        min={min}
        max={max}
        step={step}
        value={value.toFixed(step >= 1 ? 0 : step >= 0.1 ? 1 : 2)}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(clampRoom(n, min, max));
        }}
      />
    </label>
  );
}

function LibraryTab({
  report,
  hot,
  setHot,
  onFiles,
  onCheck,
}: {
  report: GllImport | null;
  hot: boolean;
  setHot: (v: boolean) => void;
  onFiles: (files: FileList) => void;
  onCheck: () => void;
}) {
  const library = useDesk((s) => s.library);
  const speakers = useDesk((s) => s.speakers);
  const addSpeaker = useDesk((s) => s.addSpeaker);
  const removeModel = useDesk((s) => s.removeModel);
  const [note, setNote] = useState("");
  const models = [...library, ...BUILTIN_MODELS];

  return (
    <>
      <section className="panel-section stack">
        <h2>GLL library</h2>
        <p className="note">
          Drop a manufacturer .gll. It is decoded in this browser and is not uploaded. DNH files are published at dnh.no. Type that address yourself only if your network allows it. Only 1, 2, 4 and 8 kHz are kept: front and rear radiation, horizontal and vertical polars, sensitivity and reference, power taps, and frequency-dependent directivity.
        </p>
        <label
          className={hot ? "drop hot" : "drop"}
          onDragOver={(e) => {
            e.preventDefault();
            setHot(true);
          }}
          onDragLeave={() => setHot(false)}
        >
          <strong>Choose a .gll or loudspeaker JSON</strong>
          <span>Zip archives are refused. Unzip locally and drop the .gll itself.</span>
          <input
            type="file"
            accept=".gll,.json,application/json,application/octet-stream"
            multiple
            onChange={(e) => {
              if (e.target.files?.length) onFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" className="btn" onClick={onCheck}>
          Run decoder check
        </button>
        <p className="note">
          The check builds a synthetic EASE GLL with a known balloon, reference and taps, then requires all six gates before that model can
          contribute to a map.
        </p>
        {report ? <ImportReport report={report} /> : null}
        {note ? <p className="banner">{note}</p> : null}
      </section>
      <section className="panel-section">
        <h2>Models</h2>
        {models.map((model) => {
          const measured = model.origin === "gll";
          const ok = canCalculate(model);
          return (
            <article key={model.id} className="model-card">
              <header>
                <div>
                  <h3>
                    {model.manufacturer} {model.name}
                  </h3>
                  <p className="note tight">
                    {model.taps.map((t) => t.label).join(" · ")}
                  </p>
                </div>
                <span className={measured ? (ok ? "chip ok" : "chip bad") : "chip warn"}>
                  {measured ? (ok ? "Gates passed" : "Gates failed") : "Estimated"}
                </span>
              </header>
              <div className="actions">
                <button type="button" className="btn btn-primary" onClick={() => addSpeaker(model.id)}>
                  {ok ? "Put on plan" : "Place anyway"}
                </button>
                {measured ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      if (speakers.some((s) => s.modelId === model.id)) {
                        setNote("That model is still on the plan. Remove those loudspeakers first.");
                        return;
                      }
                      removeModel(model.id);
                      setNote("");
                    }}
                  >
                    <Trash2 /> Remove
                  </button>
                ) : null}
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}

function ImportReport({ report }: { report: GllImport }) {
  return (
    <div className={report.ok ? "banner ok" : "banner bad"}>
      <strong>
        {report.ok
          ? `${report.models.length} source${report.models.length === 1 ? "" : "s"} from ${report.label || "file"}`
          : report.error}
      </strong>
      {report.manufacturer ? (
        <p>
          {report.manufacturer}
          {report.formatVersion ? ` · GLL v${report.formatVersion}` : ""}
        </p>
      ) : null}
      {report.warnings.map((warning) => (
        <p key={warning}>{warning}</p>
      ))}
      {report.models.map((model) => (
        <GateList key={model.id} model={model} />
      ))}
    </div>
  );
}
