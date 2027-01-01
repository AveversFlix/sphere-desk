export type BlockReport = {
  what: string;
  rule: string;
  detail?: string;
};

type SecurityApi = {
  report: (entry: BlockReport) => void;
};

/** Tell the page banner which security rule failed. No-op when the banner script is absent. */
export function reportBlocked(entry: BlockReport): void {
  try {
    const api = (window as Window & { __sphereSecurity?: SecurityApi }).__sphereSecurity;
    if (api && typeof api.report === "function") api.report(entry);
    else console.error(`${entry.what} — ${entry.rule}${entry.detail ? ` (${entry.detail})` : ""}`);
  } catch {
    /* Reporting must not stop the rest of the desk. */
  }
}
