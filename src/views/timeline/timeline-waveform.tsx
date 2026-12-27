import type { PlaybackMedia } from "@/audio/playback-media";
import { useFrameLoop } from "@/hooks/use-frame-loop";
import { notePlacement } from "@/lib/replay-cue";
import { livePlaybackTime, useAudioStore } from "@/stores/audio";
import { useSettingsStore } from "@/stores/settings";
import { useThemeStore } from "@/stores/theme";
import { cn } from "@/utils/cn";
import { readToken } from "@/utils/theme/read-token";
import { BeatGridCanvas } from "@/views/timeline/beat-grid/beat-grid-canvas";
import { EngineScrubLine } from "@/views/timeline/engine-scrub-line";
import { startLoopRegionDrag } from "@/views/timeline/loop-region-drag";
import { LoopRegionEdges } from "@/views/timeline/loop-region-edges";
import { useOverviewBandHeight } from "@/views/timeline/overview-band-height";
import { OverviewBand } from "@/views/timeline/overview/overview-band";
import { placeSnapPoint } from "@/views/timeline/place-snap-point";
import { snapPlayheadTime } from "@/views/timeline/playhead-snap";
import { holdsSnapBypass } from "@/views/timeline/snap-bypass-key";
import { noteReplaySpot } from "@/views/timeline/replay-spot-signal";
import { clearLoopRegion } from "@/views/timeline/selection-playback";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { WaveformFocusShade } from "@/views/timeline/waveform-focus-shade";
import { keepWaveformData, mediaSource, readWaveformData } from "@/views/timeline/waveform-data-cache";
import { WaveformBackground, WaveformSkeleton } from "@/views/timeline/waveform-loading-layers";
import { WAVEFORM_WINDOW_WIDTH, useWaveformWindow } from "@/views/timeline/waveform-window";
import WavesurferPlayer from "@wavesurfer/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type WaveSurfer from "wavesurfer.js";

// -- Interfaces ----------------------------------------------------------------

interface WaveformBarsProps {
  media: HTMLMediaElement;
  source: string;
  width: number;
  shown: boolean;
  colors: { wave: string; progress: string };
  initialZoom: number;
  hostRef: React.RefObject<HTMLDivElement | null>;
  onDestroy: () => void;
  onReady: (wavesurfer: WaveSurfer) => void;
}

// -- Constants -----------------------------------------------------------------

const FADE_SETTLE_MS = 260;
// The bars sit in a 13px margin inside the 80px band.
const WAVEFORM_BARS_HEIGHT = 54;

// -- Helpers -------------------------------------------------------------------

// WaveSurfer types its media as an element. Given one from outside, it only listens to its events and reads src,
// currentTime, duration, paused, ended, seeking, volume, muted and playbackRate (wavesurfer.js 7.12, player.js),
// which Bibby playback provides; it never plays, seeks or rewires it here (interact is off).
function waveSurferMedia(media: PlaybackMedia): HTMLMediaElement {
  return media instanceof HTMLMediaElement ? media : (media as unknown as HTMLMediaElement);
}

// -- Component -----------------------------------------------------------------

const WaveformBars: React.FC<WaveformBarsProps> = ({
  media,
  source,
  width,
  shown,
  colors,
  initialZoom,
  hostRef,
  onDestroy,
  onReady,
}) => {
  // Read again only when the instance is destroyed (a hidden tab), so the options never change while it lives.
  const [decoded, setDecoded] = useState(() => readWaveformData(source));
  const handleDestroy = useCallback(
    (wavesurfer: WaveSurfer) => {
      keepWaveformData(source, media, wavesurfer.getDecodedData(), () => setDecoded(null));
      setDecoded(readWaveformData(source));
      onDestroy();
    },
    [media, source, onDestroy],
  );
  return (
    <div
      data-waveform-fade
      className="pt-[13px] overflow-clip transition-opacity duration-150 ease-in"
      style={{ width, opacity: shown ? 1 : 0 }}
    >
      <div ref={hostRef} className="[&_div::part(scroll)]:overflow-x-hidden!" style={{ width: WAVEFORM_WINDOW_WIDTH }}>
        <WavesurferPlayer
          height={WAVEFORM_BARS_HEIGHT}
          waveColor={colors.wave}
          progressColor={colors.progress}
          cursorColor="transparent"
          barWidth={2}
          barGap={1}
          barRadius={12}
          media={media}
          interact={false}
          hideScrollbar={true}
          fillParent={false}
          autoScroll={false}
          autoCenter={false}
          minPxPerSec={initialZoom}
          peaks={decoded?.peaks}
          duration={decoded?.duration}
          barHeight={decoded?.barHeight}
          onDestroy={handleDestroy}
          onReady={onReady}
        />
      </div>
    </div>
  );
};

const TimelineWaveform: React.FC = () => {
  const bandHeight = useOverviewBandHeight();
  const source = useAudioStore((s) => s.source);
  const duration = useAudioStore((s) => s.duration);
  const audioElement = useAudioStore((s) => s.audioElement);
  const seekTo = useAudioStore((s) => s.seekTo);

  const zoom = useTimelineStore((s) => s.zoom);
  const activeThemeId = useThemeStore((s) => s.activeThemeId);
  const markerMode = useTimelineStore((s) => s.markerMode);
  const showSpectrum = useSettingsStore((s) => s.showSpectrum);

  const [ws, setWs] = useState<WaveSurfer | null>(null);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const drawnProgressTime = useRef<number | null>(null);
  const [settledFor, setSettledFor] = useState<WaveSurfer | null>(null);
  const [altHeld, setAltHeld] = useState(false);
  const waveformHostRef = useRef<HTMLDivElement>(null);
  useWaveformWindow(ws, waveformHostRef, !showSpectrum);

  const totalWidth = duration > 0 ? duration * zoom : 0;

  // Drawn in the frame loop so progress and playhead move on the same frame time.
  useFrameLoop(
    () => {
      if (!ws) return;
      const time = livePlaybackTime();
      drawnProgressTime.current = time;
      ws.getRenderer().renderProgress(time / ws.getDuration(), true);
    },
    "waveform-progress",
    isPlaying && ws !== null,
  );

  useEffect(() => {
    if (!isPlaying) drawnProgressTime.current = null;
  }, [isPlaying]);

  // Rebuild on loadstart, keyed on currentSrc: wavesurfer loads currentSrc, which lags src until then.
  const subscribeToMediaSource = useCallback(
    (onSourceChange: () => void) => {
      audioElement?.addEventListener("loadstart", onSourceChange);
      return () => audioElement?.removeEventListener("loadstart", onSourceChange);
    },
    [audioElement],
  );
  const readMediaSource = () => mediaSource(audioElement);
  const waveformKey = useSyncExternalStore(subscribeToMediaSource, readMediaSource, readMediaSource);

  const [initialColors] = useState(() => ({
    wave: readToken("wave"),
    progress: readToken("wave-progress"),
  }));
  // @wavesurfer/react rebuilds the instance whenever any option changes; later zooms go through ws.setOptions() in useWaveformWindow, which unlike ws.zoom() never throws mid-reload.
  const [initialZoom] = useState(() => useTimelineStore.getState().zoom);

  // biome-ignore lint/correctness/useExhaustiveDependencies: activeThemeId re-applies DOM-resolved colors on theme change without remounting WaveSurfer
  useEffect(() => {
    if (!ws) return;
    ws.setOptions({ waveColor: readToken("wave"), progressColor: readToken("wave-progress") });
  }, [ws, activeThemeId]);

  useEffect(() => {
    if (!ws) return;
    const timer = setTimeout(() => setSettledFor(ws), FADE_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ws]);

  const timeFromClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      return (x / totalWidth) * duration;
    },
    [duration, totalWidth],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (!duration || totalWidth <= 0) return;
      const time = timeFromClick(e);
      if (useTimelineStore.getState().markerMode) {
        if (e.detail <= 1) placeSnapPoint(time);
        return;
      }
      if (e.altKey) {
        placeSnapPoint(time);
        return;
      }
      clearLoopRegion();
      const target = snapPlayheadTime(time, holdsSnapBypass(e));
      seekTo(target);
      notePlacement(target, "pointer");
      noteReplaySpot(target);
    },
    [duration, totalWidth, timeFromClick, seekTo],
  );

  const onDestroy = useCallback(() => {
    setWs(null);
    setSettledFor(null);
    useTimelineStore.getState().setWaveformReady(false);
  }, []);

  useEffect(() => () => useTimelineStore.getState().setWaveformReady(false), []);

  const onReady = useCallback((wavesurfer: WaveSurfer) => {
    // WaveSurfer's own timer repaints progress every frame; keep it on the time the frame loop drew.
    wavesurfer.getCurrentTime = () =>
      (useAudioStore.getState().isPlaying ? drawnProgressTime.current : null) ?? livePlaybackTime();
    setWs(wavesurfer);
    useTimelineStore.getState().setWaveformReady(true);
    const audio = useAudioStore.getState().audioElement;
    if (audio && audio.currentTime > 0) {
      wavesurfer.setTime(audio.currentTime);
    }
  }, []);

  if (!source) return null;

  // A bunch of heights here are -1 to account for the 1px border at the bottom of the waveform container.
  return (
    <OverviewBand>
      <WaveformBackground width={totalWidth} />
      <BeatGridCanvas />
      {/* Never derive these in an effect: opacity and the sweep gate must land in the same commit. */}
      <WaveformSkeleton width={totalWidth} waveformSettled={settledFor === ws} />
      {audioElement && (
        <WaveformBars
          key={waveformKey}
          media={waveSurferMedia(audioElement)}
          source={waveformKey}
          width={totalWidth}
          shown={ws !== null && !showSpectrum}
          colors={initialColors}
          initialZoom={initialZoom}
          hostRef={waveformHostRef}
          onDestroy={onDestroy}
          onReady={onReady}
        />
      )}
      <WaveformFocusShade />
      <div
        role="button"
        tabIndex={-1}
        aria-label={markerMode ? "Place snap point" : "Seek to position"}
        className={cn(
          "absolute top-0 left-0 z-10",
          markerMode ? "waveform-armed" : altHeld || showSpectrum ? "cursor-crosshair" : "cursor-pointer",
        )}
        key="waveform-click-layer"
        style={{
          width: totalWidth,
          height: bandHeight - 1,
        }}
        onMouseDown={(e) => {
          if (useTimelineStore.getState().pasteMode.status === "preview") return;
          const container = e.currentTarget.closest<HTMLElement>("[data-scroll-container]");
          if (container) startLoopRegionDrag(e, container, null);
        }}
        onClick={handleClick}
        onPointerMove={(e) => setAltHeld(e.altKey)}
        onKeyDown={() => {}}
      />
      <LoopRegionEdges />
      <EngineScrubLine />
    </OverviewBand>
  );
};

// -- Exports -------------------------------------------------------------------

export { FADE_SETTLE_MS, TimelineWaveform };
