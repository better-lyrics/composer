// -- Types --------------------------------------------------------------------

type ToolContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "audio"; data: string; mimeType: string };

// -- Classes ------------------------------------------------------------------

/** A tool reply that carries more than JSON: an image or audio clip, with text beside it. */
class MediaResult {
  constructor(readonly content: ToolContent[]) {}
}

// -- Functions ----------------------------------------------------------------

function textContent(value: unknown): ToolContent {
  return { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 1) };
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

// -- Exports ------------------------------------------------------------------

export type { ToolContent };
export { base64Of, MediaResult, textContent };
