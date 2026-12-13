import { fnv1a } from "@braccato/insync/fnv1a";
import { ROOT_TT_TAG_REGEX } from "@braccato/insync/ttml/read-helpers";
import { escapeXmlAttribute } from "@braccato/insync/xml-node";

// -- Types --------------------------------------------------------------------

interface AlignmentCounts {
  untouched: number;
  played: number;
  fixed: number;
  handSynced: number;
}

interface BuildTag extends AlignmentCounts {
  handEdited: boolean;
}

/** What an export says about auto-align beside the counts, written only when auto-aligned lines are in it. */
interface AlignmentDetails {
  /** Every aligner stamp (`alignerStamp`) that timed lines of the project. */
  aligners: readonly string[];
  /** One letter per exported line (`alignmentBreakdown`). */
  lineStates: string;
  /** Every agent (model, version, harness) that timed lines of the project over MCP. */
  agents?: readonly string[];
}

/** The alignment model a run used: its manifest id and its file's pinned checksum, when the manifest pins one. */
interface AlignerModel {
  id: string;
  sha256: string | null;
}

// -- Constants ----------------------------------------------------------------

const COUNT_LIMIT = 512;
const CHECK_LIMIT = 16;
const TAG_SPACE = 2 ** 41;
const TAG_LENGTH = 8;
const BUILD_ATTRIBUTE = /\scomposer:build="([0-9a-z]{8})"/;
const ANY_BUILD_ATTRIBUTE = /\scomposer:(?:build|aligner|aligned|agents)="[^"]*"/g;
const COMPOSER_NAMESPACE_DECLARATION = "xmlns:composer=";

// -- Functions ----------------------------------------------------------------

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

function seedOf(ttml: string): string {
  return `${occurrences(ttml, "<p ")}:${occurrences(ttml, '<span begin="')}`;
}

function maskOf(seed: string): number {
  return (fnv1a(seed) * COUNT_LIMIT + (fnv1a(`${seed}#`) % COUNT_LIMIT)) % TAG_SPACE;
}

function packCounts(tag: BuildTag): number {
  const counts = [tag.untouched, tag.played, tag.fixed, tag.handSynced];
  const packed = counts.reduce(
    (total, count) => total * COUNT_LIMIT + Math.min(Math.max(0, Math.round(count)), COUNT_LIMIT - 1),
    0,
  );
  return packed * 2 + (tag.handEdited ? 1 : 0);
}

function unpackCounts(packed: number): BuildTag {
  let rest = Math.floor(packed / 2);
  const counts: number[] = [];
  for (let i = 0; i < 4; i++) {
    counts.unshift(rest % COUNT_LIMIT);
    rest = Math.floor(rest / COUNT_LIMIT);
  }
  const [untouched, played, fixed, handSynced] = counts;
  return { untouched, played, fixed, handSynced, handEdited: packed % 2 === 1 };
}

function checkOf(packed: number, seed: string): number {
  return fnv1a(`${packed}:${seed}`) % CHECK_LIMIT;
}

function encodeBuildTag(tag: BuildTag, seed: string): string {
  const packed = packCounts(tag);
  const value = (packed * CHECK_LIMIT + checkOf(packed, seed) + maskOf(seed)) % TAG_SPACE;
  return value.toString(36).padStart(TAG_LENGTH, "0");
}

function decodeBuildTag(value: string, seed: string): BuildTag | null {
  const raw = (Number.parseInt(value, 36) - maskOf(seed) + TAG_SPACE) % TAG_SPACE;
  const packed = Math.floor(raw / CHECK_LIMIT);
  return raw % CHECK_LIMIT === checkOf(packed, seed) ? unpackCounts(packed) : null;
}

/** What auto-aligned a project's lines: the Composer version, the model's id and its checksum when pinned. */
function alignerStamp(version: string, model: AlignerModel): string {
  return [version, model.id, ...(model.sha256 ? [`sha256:${model.sha256}`] : [])].join(" ");
}

function withBuildTag(
  ttml: string,
  tag: BuildTag,
  details: AlignmentDetails = { aligners: [], lineStates: "" },
): string {
  const untagged = ttml.replace(ROOT_TT_TAG_REGEX, (root) => root.replace(ANY_BUILD_ATTRIBUTE, ""));
  const root = untagged.match(ROOT_TT_TAG_REGEX)?.[0];
  if (!root?.includes(COMPOSER_NAMESPACE_DECLARATION)) return untagged;
  const value = encodeBuildTag(tag, seedOf(untagged));
  const attributes = [`composer:build="${value}"`];
  if (tag.untouched + tag.fixed > 0) {
    const { aligners, lineStates } = details;
    // A project aligned before runs were recorded names no aligner.
    if (aligners.length > 0) attributes.push(`composer:aligner="${escapeXmlAttribute(aligners.join("; "))}"`);
    // TTML edited by hand can hold other lines than the project's, and then the letters would name the wrong ones.
    if (lineStates.length === occurrences(untagged, "<p ")) attributes.push(`composer:aligned="${lineStates}"`);
  }
  // Written whether or not Auto-align ran: an agent can time a song by hand too.
  if (details.agents?.length) attributes.push(`composer:agents="${escapeXmlAttribute(details.agents.join("; "))}"`);
  return untagged.replace(ROOT_TT_TAG_REGEX, () => `${root.slice(0, -1)} ${attributes.join(" ")}>`);
}

function readBuildTag(ttml: string): BuildTag | null {
  const value = ttml.match(ROOT_TT_TAG_REGEX)?.[0].match(BUILD_ATTRIBUTE)?.[1];
  return value === undefined ? null : decodeBuildTag(value, seedOf(ttml));
}

// -- Exports ------------------------------------------------------------------

export type { AlignerModel, AlignmentCounts };
export { alignerStamp, readBuildTag, withBuildTag };
