import { reportBlocked } from "@/lib/coverage/security-bridge";

export type SaveResult = "started" | "blocked";

/** Start a file download. On failure, the caller must show the text for the user to copy. */
export function trySaveText(filename: string, text: string, mime: string): SaveResult {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* Revoking a blob URL is optional. */
      }
    }, 1500);
    return "started";
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    const message = error instanceof Error ? error.message : "";
    reportBlocked({
      what: `Saving ${filename}`,
      rule: "Download policy: the browser blocked saving a file.",
      detail: message ? `${name}: ${message}` : name,
    });
    return "blocked";
  }
}
