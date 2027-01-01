import { reportBlocked } from "@/lib/coverage/security-bridge";

type Writable = {
  write: (data: Blob | string) => Promise<void>;
  close: () => Promise<void>;
};

type SavePicker = (options: {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
}) => Promise<{ createWritable: () => Promise<Writable> }>;

/** The folder window only works in a top-level tab. Embedded previews reject it. */
export function canShowSaveWindow(): boolean {
  const host = window as Window & { showSaveFilePicker?: SavePicker };
  if (typeof host.showSaveFilePicker !== "function") return false;
  if (window.parent === window) return true;
  try {
    return window.top?.location.origin === window.location.origin;
  } catch {
    return false;
  }
}

export function savePickerExtensions(filename: string): string[] {
  const dotted = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")) : ".json";
  return Array.from(new Set([dotted.startsWith(".") ? dotted : ".json", ".json"]));
}

/** Point a real link at the project file before the browser follows the click. */
export function armDownload(link: HTMLAnchorElement, filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
  link.href = url;
  link.download = filename;
  window.setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* Revoking a blob URL is optional. */
    }
  }, 60000);
}

export async function saveWithPicker(filename: string, text: string): Promise<"saved" | "cancelled" | "failed"> {
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  if (typeof picker !== "function") return "failed";
  try {
    const handle = await picker({
      suggestedName: filename,
      types: [{ description: "Sphere Desk project", accept: { "application/json": savePickerExtensions(filename) } }],
    });
    const writable = await handle.createWritable();
    await writable.write(new Blob([text], { type: "application/json" }));
    await writable.close();
    return "saved";
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "AbortError") return "cancelled";
    const message = error instanceof Error ? error.message : "";
    reportBlocked({
      what: `Saving ${filename}`,
      rule: "Download policy: the browser blocked the save window.",
      detail: message ? `${name}: ${message}` : name || "Error",
    });
    return "failed";
  }
}
