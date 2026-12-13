import { hasAlignedLine } from "@/domain/alignment/timing-share";
import { submitsProjectTiming } from "@/lib/unison/timing-share";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { settingEntry } from "@/stores/settings-catalog";
import { Checkbox } from "@/ui/checkbox";
import { IconButton } from "@/ui/icon-button";
import { Popover } from "@/ui/popover";
import { IconInfoCircle } from "@tabler/icons-react";

// -- Components ----------------------------------------------------------------

const WhatsShared: React.FC = () => (
  <Popover
    placement="top-end"
    trigger={
      <IconButton
        label="What's shared"
        icon={<IconInfoCircle className="size-[15px]" />}
        variant="ghost"
        className="size-7 rounded-lg"
      />
    }
  >
    <div className="flex w-80 flex-col gap-2 p-3.5 text-[12.5px] leading-[1.55] text-(--label) select-text text-pretty">
      <p>
        <b>Why:</b> only to train and test future auto-align models. Nothing else.
      </p>
      <p>
        <b>What:</b> for every line, its text, the rough timing auto-align started from, the timing it gave, the timing
        you're submitting, and whether you changed it. With it, the Unison lyric ID, the Composer version, which
        auto-align models and AI agents timed the lyrics, how long your audio is and whether it's a file or from
        YouTube, and a SHA-256 hash of the TTML you're submitting.
      </p>
      <p>
        <b>When:</b> once, after Unison accepts this submission. Nothing is sent if you uncheck this first.
      </p>
      <p>
        <b>Never:</b> the audio, its file name or your email. The lyric ID links to your public Unison submission.
      </p>
    </div>
  </Popover>
);

/** Shown above the submit button when auto-align timed any line of the project and its timing is what is submitted. */
const ShareTimingRow: React.FC = () => {
  const aligned = useProjectStore(
    (state) => hasAlignedLine(state.lines, state.alignedTimings) && submitsProjectTiming(state),
  );
  const enabled = useSettingsStore((state) => state.shareAlignmentTiming);
  if (!aligned) return null;
  return (
    <div className="flex items-center justify-between gap-2">
      <Checkbox
        checked={enabled}
        onCheckedChange={(checked) => useSettingsStore.getState().set("shareAlignmentTiming", checked)}
      >
        {settingEntry("shareAlignmentTiming").label}
      </Checkbox>
      <WhatsShared />
    </div>
  );
};

// -- Exports -------------------------------------------------------------------

export { ShareTimingRow };
