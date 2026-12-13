// -- Types --------------------------------------------------------------------

interface ModelFile {
  url: string;
  bytes: number;
}

type ModelKind = "vocal" | "alignment" | "beat";

type GroupedModelFiles = Record<ModelKind, ModelFile[]>;

interface KnownModelUrls {
  vocalFileNames: readonly string[];
  /** Vocal model files known by their whole URL: Hugging Face serves each Dichroic model as model.tflite. */
  vocalUrls: readonly string[];
  beatUrl: string;
}

// -- Derivations --------------------------------------------------------------

// Alignment is the fallback: it writes many files (model, dictionary, kuromoji), the others one each.
function modelFileName(url: string): string {
  return new URL(url).pathname.split("/").at(-1) ?? url;
}

// What a file is called in Settings. Hugging Face names a repo's files alike (Dichroic's are all model.tflite), so a
// file served from a repo is named with its repo: Voc_FT_4x/model.tflite.
function modelFileLabel(url: string): string {
  const segments = new URL(url).pathname.split("/");
  const resolve = segments.indexOf("resolve");
  return resolve >= 2 ? `${segments[resolve - 1]}/${segments.at(-1)}` : modelFileName(url);
}

function modelKindOf(url: string, known: KnownModelUrls): ModelKind {
  if (known.vocalFileNames.includes(modelFileName(url)) || known.vocalUrls.includes(url)) return "vocal";
  if (url === known.beatUrl) return "beat";
  return "alignment";
}

function groupModelFiles(files: readonly ModelFile[], known: KnownModelUrls): GroupedModelFiles {
  const grouped: GroupedModelFiles = { vocal: [], alignment: [], beat: [] };
  for (const file of files) grouped[modelKindOf(file.url, known)].push(file);
  return grouped;
}

function modelFilesBytes(files: readonly ModelFile[]): number {
  let bytes = 0;
  for (const file of files) bytes += file.bytes;
  return bytes;
}

// -- Exports ------------------------------------------------------------------

export { groupModelFiles, modelFileLabel, modelFileName, modelFilesBytes };
export type { KnownModelUrls, ModelFile, ModelKind };
