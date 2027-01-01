import { useEffect, useMemo, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Crosshair, Download, FileText, FolderOpen, MapPin, MousePointer2, Redo2, RotateCcw, Ruler, Spline, Tag, Undo2 } from "lucide-react";
import { computeCoverage } from "@/lib/acoustics/engine";
import type { CoverageResult } from "@/lib/acoustics/engine";
import type { FreqMode, MapMode, ProjectFile } from "@/lib/acoustics/types";
import { modelMap, readStoredProject, useDesk, writeStoredProject } from "@/lib/coverage/store";
import { armDownload, canShowSaveWindow, saveWithPicker } from "@/lib/coverage/save-text";
import { PlanCanvas } from "@/components/desk/plan-canvas";
import { ReportView } from "@/components/desk/report-view";
import { SidePanel } from "@/components/desk/side-panel";

function usePersist() {
  const [hydrated, setHydrated] = useState(false);
  const loadProject = useDesk((s) => s.loadProject);
  useEffect(() => {
    const stored = readStoredProject();
    if (stored) loadProject(stored);
    setHydrated(true);
  }, [loadProject]);

  const name = useDesk((s) => s.name);
  const room = useDesk((s) => s.room);
  const speakers = useDesk((s) => s.speakers);
  const barriers = useDesk((s) => s.barriers);
  const library = useDesk((s) => s.library);
  const mapMode = useDesk((s) => s.mapMode);
  const freqMode = useDesk((s) => s.freqMode);
  const aimPoints = useDesk((s) => s.aimPoints);
  const showLabels = useDesk((s) => s.showLabels);
  const showContours = useDesk((s) => s.showContours);
  const showRuler = useDesk((s) => s.showRuler);
  const colorScale = useDesk((s) => s.colorScale);
  const background = useDesk((s) => s.background);

  useEffect(() => {
    if (!hydrated) return;
    const id = window.setTimeout(() => {
      try {
        writeStoredProject(useDesk.getState().snapshot());
      } catch {
        // The explicit Save file still works if browser storage is full.
      }
    }, 400);
    return () => window.clearTimeout(id);
  }, [hydrated, name, room, speakers, barriers, library, mapMode, freqMode, aimPoints, showLabels, showContours, showRuler, colorScale, background]);
}

function useKeys() {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      const desk = useDesk.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) desk.redo();
        else desk.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        desk.redo();
        return;
      }
      if (e.key === "Escape") {
        desk.cancelDraft();
        return;
      }
      if (e.key === "Enter" && desk.tool === "barrier") {
        desk.finishDraft();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (desk.selectedKind === "speaker" && desk.selectedId) desk.removeSpeaker(desk.selectedId);
        else if (desk.selectedKind === "barrier" && desk.selectedId) desk.removeBarrier(desk.selectedId);
        else if (desk.selectedKind === "aim" && desk.selectedId) desk.removeAimPoint(desk.selectedId);
        return;
      }
      if (e.key === "v" || e.key === "V") desk.setTool("select");
      if (e.key === "a" || e.key === "A") desk.setTool("aim");
      if (e.key === "b" || e.key === "B") desk.setTool("barrier");
      if (e.key === "p" || e.key === "P") desk.setTool("pin");
      if (!desk.selectedId || desk.selectedKind !== "speaker") return;
      const sp = desk.speakers.find((item) => item.id === desk.selectedId);
      if (!sp) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        desk.aimSpeaker(sp.id, sp.azimuth - 5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        desk.aimSpeaker(sp.id, sp.azimuth + 5);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        desk.updateSpeaker(sp.id, { tilt: Math.min(45, sp.tilt + 2) });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        desk.updateSpeaker(sp.id, { tilt: Math.max(-90, sp.tilt - 2) });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function DeskApp() {
  usePersist();
  useKeys();
  const room = useDesk((s) => s.room);
  const speakers = useDesk((s) => s.speakers);
  const barriers = useDesk((s) => s.barriers);
  const library = useDesk((s) => s.library);
  const freqMode = useDesk((s) => s.freqMode);
  const [interacting, setInteracting] = useState(false);
  const [result, setResult] = useState<CoverageResult | null>(null);
  const [fault, setFault] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const models = useMemo(() => modelMap(library), [library]);

  useEffect(() => {
    let dead = false;
    const handle = window.requestAnimationFrame(() => {
      try {
        const grid = interacting ? Math.max(room.grid, 1) : room.grid;
        const next = computeCoverage({ ...room, grid }, speakers, barriers, models, freqMode);
        if (!dead) {
          setResult(next);
          setFault("");
        }
      } catch (error) {
        if (!dead) setFault(error instanceof Error ? error.message : "The coverage sum failed.");
      }
    });
    return () => {
      dead = true;
      window.cancelAnimationFrame(handle);
    };
  }, [room, speakers, barriers, models, freqMode, interacting]);

  return (
    <div className="desk">
      <TopBar fault={fault} onReport={() => setReportOpen(true)} />
      <div className="desk-body">
        <SidePanel result={result} />
        <div className="stage-col">
          <ToolRail />
          <PlanCanvas result={result} onInteract={setInteracting} />
        </div>
      </div>
      {reportOpen ? <ReportView result={result} onClose={() => setReportOpen(false)} /> : null}
    </div>
  );
}

function TopBar({ fault, onReport }: { fault: string; onReport: () => void }) {
  const name = useDesk((s) => s.name);
  const setName = useDesk((s) => s.setName);
  const mapMode = useDesk((s) => s.mapMode);
  const setMapMode = useDesk((s) => s.setMapMode);
  const freqMode = useDesk((s) => s.freqMode);
  const setFreqMode = useDesk((s) => s.setFreqMode);
  const room = useDesk((s) => s.room);
  const patchRoom = useDesk((s) => s.patchRoom);
  const pastCount = useDesk((s) => s.pastCount);
  const futureCount = useDesk((s) => s.futureCount);
  const undo = useDesk((s) => s.undo);
  const redo = useDesk((s) => s.redo);
  const loadProject = useDesk((s) => s.loadProject);
  const resetProject = useDesk((s) => s.resetProject);
  const [note, setNote] = useState("");
  const [copyText, setCopyText] = useState("");

  function buildProjectFile(): { text: string; filename: string } {
    const file = useDesk.getState().snapshot();
    const text = JSON.stringify(file, null, 2);
    const filename = `${file.name.replace(/[^\w.-]+/g, "_") || "coverage"}.sphere.json`;
    return { text, filename };
  }

  function prepareDownload(link: HTMLAnchorElement) {
    const next = buildProjectFile();
    armDownload(link, next.filename, next.text);
    return next;
  }

  function onSaveClick(event: ReactMouseEvent<HTMLAnchorElement>) {
    let next: { text: string; filename: string };
    try {
      next = prepareDownload(event.currentTarget);
    } catch {
      event.preventDefault();
      setNote("Could not build the project file.");
      return;
    }
    if (!canShowSaveWindow()) {
      setCopyText("");
      setNote(`Saving ${next.filename}. If no folder window opens, it is in Downloads — or right-click Save and choose “Save link as”.`);
      return;
    }
    event.preventDefault();
    void saveWithPicker(next.filename, next.text).then((result) => {
      if (result === "cancelled") {
        setNote("Save cancelled.");
        return;
      }
      if (result === "failed") {
        const link = document.createElement("a");
        armDownload(link, next.filename, next.text);
        document.body.appendChild(link);
        link.click();
        link.remove();
        setNote(`Saving ${next.filename}. If no folder window opens, it is in Downloads — or right-click Save and choose “Save link as”.`);
        return;
      }
      setCopyText("");
      setNote("Project saved.");
    });
  }

  async function openFile(file: File) {
    let data: ProjectFile;
    try {
      data = JSON.parse(await file.text()) as ProjectFile;
    } catch {
      setNote("That file is not JSON.");
      return;
    }
    if (!data || data.format !== "sphere-desk.project.v1") {
      setNote("This is not a Sphere Desk project.");
      return;
    }
    loadProject(data);
    setNote(`Opened ${data.name || "project"}.`);
  }

  return (
    <header className="topbar">
      <div className="brand">
        <strong>SPHERE DESK</strong>
        <span>Loudspeaker coverage</span>
      </div>
      <input className="input name-input" aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="seg" role="group" aria-label="Map">
        {(
          [
            ["spl", "SPL"],
            ["snr", "SNR"],
            ["pass", "Pass"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mapMode === id} onClick={() => setMapMode(id as MapMode)}>
            {label}
          </button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Frequency">
        <button type="button" aria-pressed={freqMode === "speech"} onClick={() => setFreqMode("speech")}>
          Speech
        </button>
        {(
          [
            [0, "1 kHz"],
            [1, "2 kHz"],
            [2, "4 kHz"],
            [3, "8 kHz"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={freqMode === id} onClick={() => setFreqMode(id as FreqMode)}>
            {label}
          </button>
        ))}
      </div>
      <label className="field grid-field">
        <span>Grid</span>
        <select
          className="select"
          aria-label="Coverage grid"
          value={String(room.grid)}
          onChange={(e) => patchRoom({ grid: Number(e.target.value) })}
        >
          <option value="0.2">High Grid · 0.2 m</option>
          <option value="0.5">Medium Grid · 0.5 m</option>
          <option value="1">Fast Grid · 1.0 m</option>
        </select>
      </label>
      <span className="grow" />
      <button type="button" className="btn btn-icon" aria-label="Undo" title="Undo" disabled={!pastCount} onClick={() => undo()}>
        <Undo2 />
      </button>
      <button type="button" className="btn btn-icon" aria-label="Redo" title="Redo" disabled={!futureCount} onClick={() => redo()}>
        <Redo2 />
      </button>
      <button type="button" className="btn btn-primary" onClick={onReport}>
        <FileText /> <span className="btn-label">Report</span>
      </button>
      <a className="btn" href="#save" download="coverage.sphere.json" onPointerDown={(event) => {
        try {
          prepareDownload(event.currentTarget);
        } catch {
          /* The click handler reports a failure if the file cannot be built. */
        }
      }} onClick={onSaveClick}>
        <Download /> <span className="btn-label">Save</span>
      </a>
      <label className="btn">
        <FolderOpen /> <span className="btn-label">Open</span>
        <input
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void openFile(file);
            e.target.value = "";
          }}
        />
      </label>
      <button
        type="button"
        className="btn"
        onClick={() => {
          if (
            window.confirm(
              "Replace this plan with the sample hall? The copy stored in this browser will be overwritten. A file you already saved is not touched.",
            )
          ) {
            resetProject();
            setNote("Sample hall restored.");
          }
        }}
      >
        <RotateCcw /> <span className="btn-label">Sample</span>
      </button>
      {note ? (
        <p className="banner top-note" role="status">
          {note}
        </p>
      ) : null}
      {copyText ? (
        <label className="field top-note">
          <span>Project text</span>
          <textarea className="input copy-box" readOnly value={copyText} onFocus={(e) => e.target.select()} />
        </label>
      ) : null}
      {fault ? <p className="banner bad top-note">{fault}</p> : null}
    </header>
  );
}

function ToolRail() {
  const tool = useDesk((s) => s.tool);
  const setTool = useDesk((s) => s.setTool);
  const showLabels = useDesk((s) => s.showLabels);
  const setShowLabels = useDesk((s) => s.setShowLabels);
  const showContours = useDesk((s) => s.showContours);
  const setShowContours = useDesk((s) => s.setShowContours);
  const showRuler = useDesk((s) => s.showRuler);
  const setShowRuler = useDesk((s) => s.setShowRuler);
  const items = [
    { id: "select" as const, label: "Move", icon: MousePointer2 },
    { id: "aim" as const, label: "Aim", icon: Crosshair },
    { id: "pin" as const, label: "Pin", icon: MapPin },
    { id: "barrier" as const, label: "Barrier", icon: Spline },
    { id: "scale" as const, label: "Scale", icon: Ruler },
  ];
  return (
    <div className="tools" role="toolbar" aria-label="Plan tools">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="tool"
          aria-label={item.label}
          aria-pressed={tool === item.id}
          title={item.label}
          onClick={() => setTool(item.id)}
        >
          <item.icon />
          <span>{item.label}</span>
        </button>
      ))}
      <button
        type="button"
        className="tool"
        aria-label="Speaker labels"
        aria-pressed={showLabels}
        title="Show tags beside loudspeakers"
        onClick={() => setShowLabels(!showLabels)}
      >
        <Tag />
        <span>Labels</span>
      </button>
      <button
        type="button"
        className="tool"
        aria-label="Colour contours"
        aria-pressed={showContours}
        title="Lines between colour ranges"
        onClick={() => setShowContours(!showContours)}
      >
        <span>Contours</span>
      </button>
      <button
        type="button"
        className="tool"
        aria-label="Room ruler"
        aria-pressed={showRuler}
        title="Dimension ruler"
        onClick={() => setShowRuler(!showRuler)}
      >
        <span>Ruler</span>
      </button>
    </div>
  );
}
