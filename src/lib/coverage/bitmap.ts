import { reportBlocked } from "@/lib/coverage/security-bridge";

/** Decode a local data URL without fetch and without assigning an image URL. */
export async function bitmapFromDataUrl(dataUrl: string): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return null;
    const header = dataUrl.slice(0, comma);
    const payload = dataUrl.slice(comma + 1);
    const mime = /data:([^;,]+)/.exec(header)?.[1] ?? "image/png";
    let bytes: Uint8Array;
    if (/;base64/i.test(header)) {
      const binary = atob(payload);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(decodeURIComponent(payload));
    }
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const blob = new Blob([buffer], { type: mime });
    return await createImageBitmap(blob);
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    if (name === "SecurityError") {
      reportBlocked({
        what: "Plan picture",
        rule: "Image policy: external image blocked.",
        detail: error instanceof Error ? `${name}: ${error.message}` : name,
      });
    }
    return null;
  }
}
