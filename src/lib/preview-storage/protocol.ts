import type { ProjectIndexEntry } from "@/domain/project/index-entry";
import { MAIN_ORIGIN } from "@/lib/preview-storage/origins";
import type { ProjectSnapshot } from "@/lib/preview-storage/projects";

const LOG_PREFIX = "[PreviewStorage]";
const BRIDGE_URL = `${MAIN_ORIGIN}/storage-bridge`;
const BRIDGE = "composer-storage-v2";

type ModelRequest = { kind: "model"; action: "has" | "read" | "download"; url: string; sha256?: string };
type ModelBackup =
  | { kind: "model"; action: "offer"; url: string }
  | { kind: "model"; action: "store"; url: string; file: Blob };
type StorageRequest =
  | { kind: "list" }
  | { kind: "load"; id: string }
  | { kind: "save"; id: string; snapshot: ProjectSnapshot }
  | ModelRequest
  | ModelBackup;

interface StorageResults {
  list: ProjectIndexEntry[];
  load: ProjectSnapshot | null;
  save: string | null;
  model: boolean | ArrayBuffer | null;
}

export type { ModelBackup, ModelRequest, StorageRequest, StorageResults };
export { BRIDGE, BRIDGE_URL, LOG_PREFIX };
