import { handleModelRequest } from "@/lib/preview-storage/models";
import { MAIN_ORIGIN, previewAlias } from "@/lib/preview-storage/origins";
import { readSnapshot, savePreviewCopy } from "@/lib/preview-storage/projects";
import { BRIDGE, LOG_PREFIX, type StorageRequest } from "@/lib/preview-storage/protocol";
import { subscribeProjectChanges } from "@/lib/project-channel";
import { listProjectIndex } from "@/lib/project-repository";

async function handle(origin: string, request: StorageRequest, port: MessagePort) {
  if (request.kind === "model") return handleModelRequest(request, port);
  if (request.kind === "list") return listProjectIndex();
  if (typeof request.id !== "string" || !request.id) throw new Error("Invalid project id");
  if (request.kind === "load") return readSnapshot(request.id);
  if (request.kind === "save") return savePreviewCopy(origin, request.id, request.snapshot);
  throw new Error("Unknown storage request");
}

function startFrame(origin: string): void {
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== origin || event.data?.bridge !== BRIDGE) return;
    const port = event.ports[0];
    if (!port) return;
    handle(origin, event.data.request, port)
      .then((result) => {
        port.postMessage({ result }, result instanceof ArrayBuffer ? [result] : []);
      })
      .catch((error) => {
        console.error(LOG_PREFIX, "request failed", error);
        port.postMessage({ error: "Main Composer storage unavailable" });
      })
      .finally(() => port.close());
  });
  const refresh = () => window.parent.postMessage({ bridge: BRIDGE, kind: "projects-changed" }, origin);
  const stop = subscribeProjectChanges(refresh, refresh);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) stop();
  });
  window.parent.postMessage({ bridge: BRIDGE, kind: "ready" }, origin);
}

const origin = new URLSearchParams(location.hash.slice(1)).get("preview") ?? "";
if (location.origin === MAIN_ORIGIN && window !== window.top && window.parent === window.top && previewAlias(origin)) {
  startFrame(origin);
}
