import { formatTime } from "@braccato/insync/format-time";
import { pluralize } from "@braccato/insync/pluralize";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { manualGrid } from "@/domain/tempo/grid-edits";
import {
  EMPTY_TAPS,
  isValidBpm,
  MAX_BPM,
  MIN_BPM,
  sanitizeBpmInput,
  type TapState,
  tapAnchor,
  tapTempo,
} from "@/domain/tempo/tap-tempo";
import { tempoStats } from "@/domain/tempo/tempo-stats";
import { noteGuideSignal } from "@/lib/guide-signals";
import { livePlaybackTime, useAudioStore } from "@/stores/audio";
import { useBeatDetectionStore } from "@/stores/beat-detection";
import { useProjectStore } from "@/stores/project";
import { PopActions, PopButton, PopGroup, PopHead, PopRow } from "@/ui/pop-layout";
import { SegmentedControl } from "@/ui/segmented-control";
import { cn } from "@/utils/cn";
import { formatBpm } from "@/utils/format-bpm";
import { matchesShortcutBinding } from "@/utils/shortcut-matcher";
import { TapKey } from "@/views/timeline/beat-grid/tap-key";
import { BPM_NUMBER_CLASS, DISPLAY_SURFACE, StaticLeds } from "@/views/timeline/beat-grid/tempo-display";

// -- Types ---------------------------------------------------------------------

type Meter = "3" | "4";

// -- Constants -----------------------------------------------------------------

const TAPS_FOR_TEMPO = 4;
const MIN_FIELD_CH = 2;
const METER_OPTIONS: readonly { value: Meter; label: string }[] = [
  { value: "3", label: "3" },
  { value: "4", label: "4" },
];
const KEY_PRESS_FLASH_MS = 80;

// -- Helpers -------------------------------------------------------------------

function flashPressed(key: Element): void {
  key.setAttribute("data-pressed", "");
  setTimeout(() => key.removeAttribute("data-pressed"), KEY_PRESS_FLASH_MS);
}

function tapStatus(taps: TapState | null, text: string, valid: boolean, hasSong: boolean): string {
  if (!hasSong) return "Load the song first";
  if (!taps && text !== "" && !valid) return `Use ${MIN_BPM} to ${MAX_BPM} BPM`;
  if (!taps) return "Play, then tap along";
  const count = taps.taps.length;
  if (count < TAPS_FOR_TEMPO) return `Tap ${pluralize(TAPS_FOR_TEMPO - count, "more time")}`;
  return `From ${count} taps`;
}

// -- Components ----------------------------------------------------------------

const BarOneTime: React.FC<{ tappedAt: number | null }> = ({ tappedAt }) => {
  const currentTime = useAudioStore((s) => s.currentTime);
  return (
    <span className="text-[12.5px] text-(--muted) whitespace-nowrap">
      {tappedAt === null ? "At the playhead" : "At the first tap"}{" "}
      <span className="ml-1 font-mono text-xs font-medium tabular-nums text-(--label) select-text">
        {formatTime(tappedAt ?? currentTime, 2)}
      </span>
    </span>
  );
};

const SetTempoView: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [text, setText] = useState(() => {
    const grid = useProjectStore.getState().beatGrid;
    const stats = grid ? tempoStats(grid) : null;
    return stats ? formatBpm(stats.bpm) : "";
  });
  const [taps, setTaps] = useState<TapState | null>(null);
  const [meter, setMeter] = useState<Meter>(() => (useProjectStore.getState().beatGrid?.beatsPerBar === 3 ? "3" : "4"));
  const fieldRef = useRef<HTMLInputElement>(null);
  const bpm = Number.parseFloat(text);
  const valid = isValidBpm(bpm);
  const hasSong = useAudioStore((s) => s.duration > 0);
  const tappedAt = taps && valid ? tapAnchor(taps, bpm) : null;

  const applyTempo = () => {
    if (!valid || !hasSong) return;
    const anchor = Math.max(0, tappedAt ?? livePlaybackTime());
    const grid = manualGrid({ bpm, beatsPerBar: Number(meter), anchor, end: useAudioStore.getState().duration });
    useProjectStore.getState().applyBeatGridWithHistory(grid);
    noteGuideSignal("timeline.beats");
    const detection = useBeatDetectionStore.getState();
    if (detection.status === "error") detection.dismiss();
    onDone();
  };

  const tap = () => {
    if (!useAudioStore.getState().isPlaying) return;
    const next = tapTempo(taps ?? EMPTY_TAPS, livePlaybackTime() * 1000);
    setTaps(next);
    if (next.bpm !== null) setText(formatBpm(next.bpm));
  };

  const onTapKeyDown = (e: React.KeyboardEvent) => {
    if (matchesShortcutBinding(e.nativeEvent, "sync.tap")) {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      tap();
      flashPressed(e.currentTarget);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return;
    const typed = sanitizeBpmInput(e.key);
    if (typed === "") return;
    e.preventDefault();
    flushSync(() => {
      setText(typed);
      setTaps(null);
    });
    fieldRef.current?.focus();
    fieldRef.current?.setSelectionRange(typed.length, typed.length);
  };

  const backOnEscape = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onDone();
  };

  return (
    <div onKeyDown={backOnEscape}>
      <PopHead title="Set tempo" onBack={onDone} />
      <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 mt-2.5 p-2.5", DISPLAY_SURFACE)}>
        <span className="justify-self-start flex items-baseline gap-1.5 -mx-1 -my-[3px] px-1 py-[3px] rounded-md transition-[background-color,box-shadow] duration-150 hover:bg-(--layer-1) focus-within:shadow-[inset_0_0_0_1px_var(--lit-ring)]">
          <input
            ref={fieldRef}
            value={text}
            onChange={(e) => {
              setText(sanitizeBpmInput(e.target.value));
              setTaps(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") return;
              if (matchesShortcutBinding(e.nativeEvent, "global.playPauseWhileTyping")) return;
              e.stopPropagation();
              if (e.key !== "Enter") return;
              e.preventDefault();
              applyTempo();
            }}
            inputMode="decimal"
            maxLength={5}
            aria-label="Tempo in BPM"
            style={{ width: `${Math.max(MIN_FIELD_CH, text.length)}ch` }}
            className={cn(
              BPM_NUMBER_CLASS,
              "p-0 border-0 outline-none bg-transparent caret-composer-accent cursor-text select-text",
            )}
          />
          <span className="text-xs leading-[1.3] font-medium text-(--on-display-dim)">BPM</span>
        </span>
        <TapKey onTap={tap} onKeyDown={onTapKeyDown} className="col-start-2 row-start-1 row-span-2 self-center" />
        <span className="flex items-center gap-2.5 min-w-0">
          <StaticLeds lit={taps ? Math.min(taps.taps.length, TAPS_FOR_TEMPO) : 0} />
          <span className="text-[12.5px] leading-[1.2] text-(--muted) whitespace-nowrap" aria-live="polite">
            {tapStatus(taps, text, valid, hasSong)}
          </span>
        </span>
      </div>
      <PopGroup>
        <PopRow label="Beats per bar">
          <SegmentedControl
            size="sm"
            aria-label="Beats per bar"
            value={meter}
            options={METER_OPTIONS}
            onChange={setMeter}
          />
        </PopRow>
        <PopRow label="Downbeat">
          <BarOneTime tappedAt={tappedAt} />
        </PopRow>
      </PopGroup>
      <PopActions className="mt-4">
        <PopButton onClick={onDone}>Cancel</PopButton>
        <PopButton variant="primary" disabled={!valid || !hasSong} onClick={applyTempo}>
          {valid ? `Use ${bpm} BPM` : "Use tempo"}
        </PopButton>
      </PopActions>
    </div>
  );
};

// -- Exports -------------------------------------------------------------------

export { SetTempoView };
