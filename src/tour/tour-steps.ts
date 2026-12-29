import { isLineTimed } from "@braccato/insync/line-sync-progress";
import { escapeXmlText } from "@braccato/insync/xml-node";
import type { DriveStep } from "driver.js";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { getEffectiveKeysArray } from "@/stores/shortcut-bindings";
import { importLyricsButtonStep, importLyricsDialogStep } from "@/tour/import-lyrics-steps";
import { elementOnTab, TAB_PANEL_RENDER_WAIT_MS } from "@/tour/tab-panel-step";
import { formatShortcut } from "@/utils/format-key";
import { MOD_KEY } from "@/utils/platform";
import { getSplitCharacter } from "@/utils/split-character";

// -- Types --------------------------------------------------------------------

type TourStepId = (typeof TOUR_STEP_IDS)[number];

interface GatedStep {
  stepId: TourStepId;
  stepIndex: number;
  task: string;
  gateCheck: () => boolean;
  tabId: string;
}

// -- Step order ---------------------------------------------------------------

const TOUR_STEP_IDS = [
  "welcome",
  "import",
  "import-gate",
  "edit",
  "edit-import",
  "edit-import-modal",
  "edit-gate",
  "languages",
  "sync",
  "sync-gate",
  "timeline",
  "preview",
  "export",
  "best-practices",
  "outro",
] as const;

// -- Helpers ------------------------------------------------------------------

const BEST_PRACTICES_STEP_TITLE = "One thing before you do this for real";

const YOUTUBE_EMBED_HTML = `<div class="composer-tour-video-embed"><iframe credentialless src="https://www.youtube.com/embed/to138zXZ0nc?rel=0" title="Composer demo" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" allowfullscreen></iframe></div>`;

// -- Gate checks --------------------------------------------------------------

const gateAudioLoaded = () => useAudioStore.getState().source !== null;
const gateLyricsExist = () => useProjectStore.getState().lines.length > 0;
const gateFirstLineSynced = () =>
  useProjectStore.getState().lines.some((value) => isLineTimed(value, getSplitCharacter()));

// -- Tour Steps ---------------------------------------------------------------

// Steps are built when the tour starts, so they name the keys the user has right now.
const keysOf = (id: string) => escapeXmlText(formatShortcut(getEffectiveKeysArray(id)));

function createTourSteps(onOpenBestPractices: () => void): DriveStep[] {
  const stepsById: Record<TourStepId, DriveStep> = {
    welcome: {
      popover: {
        title: "Welcome to Composer",
        description:
          "A tool for creating synchronized lyrics in TTML format. Let's walk through the workflow together.",
        popoverClass: "composer-tour composer-tour-modal",
        showButtons: ["next", "close"],
        showProgress: false,
      },
    },
    import: {
      element: elementOnTab("import", '[data-tour="import-dropzone"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Bring in your audio",
        description:
          "Drop an audio file (MP3, WAV, M4A, OGG, FLAC) onto this area, or paste a YouTube URL below to pull the audio straight from a video.",
        side: "bottom",
        align: "center",
      },
    },
    "import-gate": {
      element: elementOnTab("import", '[data-tour="import-dropzone"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Import your audio",
        description: "Drop an audio file or paste a YouTube URL to continue.",
        showButtons: [],
      },
    },
    edit: {
      element: elementOnTab("edit", '[data-tour="edit-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Type or paste lyrics",
        description:
          "Enter your lyrics in the text area on the left. Each line becomes a sync target. Paste a whole lyrics or project file to import it.",
        side: "right",
        align: "start",
      },
    },
    "edit-import": importLyricsButtonStep(),
    "edit-import-modal": importLyricsDialogStep(),
    "edit-gate": {
      element: elementOnTab("edit", '[data-tour="edit-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Add your lyrics",
        description: "Type or paste at least one line to continue.",
        showButtons: [],
      },
    },
    languages: {
      element: elementOnTab("languages", '[data-tour="languages-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Translate and transliterate",
        description:
          "Generate transliterations and translations, then edit them like any lyric. The arrow next to Regenerate all redoes only the languages you pick. If a line gets flagged, press Align and click where each syllable starts.",
        side: "bottom",
        align: "center",
      },
    },
    sync: {
      element: elementOnTab("sync", '[data-tour="sync-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Sync your lyrics",
        description: `Press Start, then tap ${keysOf("sync.tap")} in time with each line or word. Use the granularity toggle for line vs word precision.`,
        side: "left",
        align: "start",
      },
    },
    "sync-gate": {
      element: elementOnTab("sync", '[data-tour="sync-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Sync at least one line",
        description: `Press Start, play the audio, then tap ${keysOf("sync.tap")} to set timing.`,
        showButtons: [],
      },
    },
    timeline: {
      element: elementOnTab("timeline", '[data-tour="timeline-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Fine-tune on the timeline",
        description: `Drag words to adjust timing, or select words and nudge them with ${keysOf("timeline.nudgeLeft")} and ${keysOf("timeline.nudgeRight")}. ${MOD_KEY} + scroll to zoom, ${keysOf("timeline.toggleFollow")} to toggle playhead follow. Group repeating sections with ${keysOf("timeline.createGroup")}, then duplicate them as linked instances with ${keysOf("timeline.duplicateAsLinked")} so edits propagate everywhere.`,
        side: "top",
        align: "center",
      },
    },
    preview: {
      element: elementOnTab("preview", '[data-tour="preview-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Preview your work",
        description: "Watch lyrics play back in sync with the audio. Click any line to jump there.",
        side: "left",
        align: "start",
      },
    },
    export: {
      element: elementOnTab("export", '[data-tour="export-panel"]'),
      waitForElement: TAB_PANEL_RENDER_WAIT_MS,
      popover: {
        title: "Export your TTML",
        description: "Copy or download the finished TTML file. You can also export the full project as JSON.",
        side: "left",
        align: "start",
      },
    },
    "best-practices": {
      popover: {
        title: BEST_PRACTICES_STEP_TITLE,
        description:
          "That's the tour. When you come back to sync an actual song, there's a short list of conventions worth reading first, mostly about where lines break and how backgrounds get written. Read them now, or carry on to the walkthrough video.",
        popoverClass: "composer-tour composer-tour-modal",
        showButtons: ["previous", "next", "close"],
        nextBtnText: "Read them",
        showProgress: false,
        onNextClick: () => onOpenBestPractices(),
      },
    },
    outro: {
      popover: {
        title: "See a full walkthrough",
        description: `You're all set! Here's a video of the full process.${YOUTUBE_EMBED_HTML}`,
        popoverClass: "composer-tour composer-tour-video",
        showButtons: ["previous", "close"],
        doneBtnText: "Done",
        showProgress: false,
      },
    },
  };
  return TOUR_STEP_IDS.map((id) => stepsById[id]);
}

// -- Gated Steps Config -------------------------------------------------------

const TOUR_GATES: Omit<GatedStep, "stepIndex">[] = [
  {
    stepId: "import-gate",
    task: "Drop an audio file",
    gateCheck: gateAudioLoaded,
    tabId: "import",
  },
  {
    stepId: "edit-gate",
    task: "Type or paste lyrics",
    gateCheck: gateLyricsExist,
    tabId: "edit",
  },
  {
    stepId: "sync-gate",
    task: "Sync at least one line",
    gateCheck: gateFirstLineSynced,
    tabId: "sync",
  },
];

const TOUR_GATED_STEPS: GatedStep[] = TOUR_GATES.map((gate) => ({
  ...gate,
  stepIndex: TOUR_STEP_IDS.indexOf(gate.stepId),
}));

// -- Exports ------------------------------------------------------------------

export type { GatedStep };
export { BEST_PRACTICES_STEP_TITLE, createTourSteps, TOUR_GATED_STEPS, TOUR_STEP_IDS };
