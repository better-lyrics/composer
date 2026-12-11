import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { wordsFromSpaced } from "@braccato/insync/word-spaced-words";
import type { WordTiming } from "@braccato/insync/word-timing";
import { DEFAULT_SYLLABLE_SPLIT_DEFAULTS } from "@/domain/project/syllable-split-defaults";
import { type SnapPoint, toSnapPoints } from "@/domain/snap-point/model";
import type { ProjectSaveInput } from "@/lib/persistence";

interface FactoryLineOptions {
  id?: string;
  text?: string;
  agentId?: string;
  begin?: number;
  end?: number;
  words?: FactoryWordOptions[];
  backgroundText?: string;
  backgroundWords?: FactoryWordOptions[];
  backgroundTextSource?: "extraction" | "manual";
  groupId?: string;
  instanceIdx?: number;
  templateLineIdx?: number;
}

// Words as tests spell them: without `sep` the text's trailing whitespace is the separator, and
// without `joinsNext` the joins follow ids or spacing exactly as a saved track loads.
type FactoryWordOptions = Omit<WordTiming, "id" | "sep" | "joinsNext"> & {
  id?: string;
  sep?: string;
  joinsNext?: boolean;
  syllableGroupId?: string;
};

interface FactoryGroupOptions {
  id?: string;
  label?: string;
  color?: string;
  templateVersion?: number;
  sharesTiming?: true;
  ownTimingInstances?: number[];
}

let lineCounter = 0;
let groupCounter = 0;

function createWords(words: readonly FactoryWordOptions[]): WordTiming[] {
  const spaced = words.map(({ sep, joinsNext: _joins, ...word }) =>
    sep === undefined ? word : { ...word, text: word.text + sep },
  );
  return wordsFromSpaced(spaced).map((word, index) => {
    const { joinsNext } = words[index];
    return joinsNext === undefined ? word : { ...word, joinsNext };
  });
}

function createWord(opts: FactoryWordOptions): WordTiming {
  return createWords([opts])[0];
}

function createLine(opts: FactoryLineOptions = {}): LyricLine {
  const id = opts.id ?? `line-${++lineCounter}`;
  const text = opts.text ?? (opts.words ? "" : "Test lyric line");
  const agentId = opts.agentId ?? DEFAULT_AGENTS[0]?.id ?? "v1";
  return lineFromFields(
    {
      id,
      text,
      agentId,
      ...(opts.begin !== undefined ? { begin: opts.begin } : {}),
      ...(opts.end !== undefined ? { end: opts.end } : {}),
      ...(opts.words ? { words: createWords(opts.words) } : {}),
      ...(opts.backgroundText ? { backgroundText: opts.backgroundText } : {}),
      ...(opts.backgroundWords ? { backgroundWords: createWords(opts.backgroundWords) } : {}),
      ...(opts.backgroundTextSource ? { backgroundTextSource: opts.backgroundTextSource } : {}),
      ...(opts.groupId ? { groupId: opts.groupId } : {}),
      ...(opts.instanceIdx !== undefined ? { instanceIdx: opts.instanceIdx } : {}),
      ...(opts.templateLineIdx !== undefined ? { templateLineIdx: opts.templateLineIdx } : {}),
    },
    DEFAULT_SPLIT_CHARACTER,
  );
}

function snapPoints(times: number[]): SnapPoint[] {
  return toSnapPoints(times);
}

function createGroup(opts: FactoryGroupOptions = {}) {
  const id = opts.id ?? `group-${++groupCounter}`;
  return {
    id,
    label: opts.label ?? `Group ${groupCounter}`,
    color: opts.color ?? "#a3c9ff",
    templateVersion: opts.templateVersion ?? 0,
    ...(opts.sharesTiming ? { sharesTiming: opts.sharesTiming } : {}),
    ...(opts.ownTimingInstances ? { ownTimingInstances: opts.ownTimingInstances } : {}),
  };
}

function createProjectSaveInput(overrides: Partial<ProjectSaveInput> = {}): ProjectSaveInput {
  return {
    metadata: { title: "t", artists: [], album: "", duration: 0 },
    agents: DEFAULT_AGENTS,
    lines: [createLine({ id: "L1", text: "hi", agentId: DEFAULT_AGENTS[0].id })],
    groups: [],
    granularity: "word",
    exportTiming: "word",
    syllableSplitDefaults: DEFAULT_SYLLABLE_SPLIT_DEFAULTS,
    audioSource: { kind: "file", name: "silence.mp3" },
    dismissedSuggestions: [],
    dismissedExplicitSuggestions: [],
    dismissedMetadataMatches: [],
    currentStem: "original",
    primingStripped: false,
    primingCorrected: true,
    customSnapPoints: [],
    beatGrid: null,
    hasUnexportedImport: false,
    importedMetadataKeys: [],
    ttmlEditState: null,
    alignedTimings: {},
    agentTimings: {},
    agentModels: [],
    reviewFlags: {},
    alignedWith: [],
    alignedRuns: {},
    unisonLyricId: null,
    alignmentNoticeDismissed: false,
    playedRanges: [],
    ...overrides,
  };
}

export type { FactoryLineOptions };
export { createGroup, createLine, createProjectSaveInput, createWord, createWords, snapPoints };
