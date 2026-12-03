import { getAgentColor } from "@braccato/insync/agent-colors";
import { mainTrack } from "@braccato/insync/line-track";
import { sameAddress } from "@braccato/insync/selection-identity";
import { addressAt, resolveAddresses } from "@braccato/insync/selection-resolve";
import { DndContext } from "@dnd-kit/core";
import { IconMusic } from "@tabler/icons-react";
import { useOverlayScrollbars } from "overlayscrollbars-react";
import { FileDropZone } from "@/audio/file-drop-zone";
import { AUDIO_FORMATS_PROSE } from "@/domain/audio-file/supported-formats";
import { useLoadAudioFile } from "@/hooks/useLoadAudioFile";
import { useAudioStore } from "@/stores/audio";
import { useImportModal } from "@/stores/import-modal-store";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { BeatGridCorner } from "@/views/timeline/beat-grid/beat-grid-corner";
import { BoundaryModeChip } from "@/views/timeline/boundary-mode-chip";
import { HoverSizedDragGhost, TimelineDragOverlay } from "@/views/timeline/drag-ghost";
import { dragGhostCells } from "@/views/timeline/drag-ghost-cells";
import { makeDragOverlapCheck } from "@/views/timeline/drag-overlap-check";
import { trackSnapModifier } from "@/views/timeline/drag-track-snap";
import { EmptyTimelineImport } from "@/views/timeline/empty-timeline-import";
import { GroupFocusBar } from "@/views/timeline/group-focus-bar";
import { forgetPointer, rememberPointer } from "@/views/timeline/last-pointer";
import { useLineRevealRequest } from "@/views/timeline/line-reveal-request";
import { LoopRegionBar } from "@/views/timeline/loop-region-bar";
import { LoopRegionGuides } from "@/views/timeline/loop-region-guides";
import { LoopRegionReadout } from "@/views/timeline/loop-region-readout";
import { EditLoupe } from "@/views/timeline/loupe/edit-loupe";
import { MarqueeSelection } from "@/views/timeline/marquee-selection";
import { PastePreview } from "@/views/timeline/paste-preview";
import { followRulerScroll } from "@/views/timeline/ruler-scroll";
import { keepsTimelineScrollSize } from "@/views/timeline/scroll-size-mutation";
import { SelectionPlaybackBar } from "@/views/timeline/selection-playback-bar";
import { selfKey } from "@/views/timeline/snap";
import { SnapGuideline } from "@/views/timeline/snap-guideline";
import { SnapMarkersOverlay } from "@/views/timeline/snap-markers-overlay";
import { StepViewPublisher } from "@/views/timeline/step-timing/step-next";
import { TimelineContextMenu } from "@/views/timeline/timeline-context-menu";
import { useTimelineDrawnLines } from "@/views/timeline/timeline-drawn-lines";
import { TimelineHeader } from "@/views/timeline/timeline-header";
import { TimelineInfoPanel } from "@/views/timeline/timeline-info-panel";
import { TimelinePlayhead } from "@/views/timeline/timeline-playhead";
import { TimelinePreviewSidebar } from "@/views/timeline/timeline-preview-sidebar";
import { TimelineRows } from "@/views/timeline/timeline-rows";
import { TimelineRuler } from "@/views/timeline/timeline-ruler";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { TimelineSyllableSplitter } from "@/views/timeline/timeline-syllable-splitter";
import { TimelineWaveform } from "@/views/timeline/timeline-waveform";
import { useGestureInputReplay } from "@/views/timeline/use-gesture-input-replay";
import { useGroupFocusScroll } from "@/views/timeline/use-group-focus-scroll";
import { useGroupFocusShortcuts } from "@/views/timeline/use-group-focus-shortcuts";
import { useMarquee } from "@/views/timeline/use-marquee";
import { useResumeView } from "@/views/timeline/use-resume-view";
import { useSeekReveal } from "@/views/timeline/use-seek-reveal";
import { useSharedTimingPing } from "@/views/timeline/use-shared-timing-ping";
import { useTimelineDnd } from "@/views/timeline/use-timeline-dnd";
import { useTimelineFrameWake } from "@/views/timeline/use-timeline-frame-wake";
import { useTimelineKeyboard } from "@/views/timeline/use-timeline-keyboard";
import { useTimelinePan } from "@/views/timeline/use-timeline-pan";
import { useTimelineSnap } from "@/views/timeline/use-timeline-snap";
import { useTimelineWheel } from "@/views/timeline/use-timeline-wheel";
import { syncViewScroll, viewScrollLeft } from "@/views/timeline/view-scroll";
import { WordEditOverlay } from "@/views/timeline/word-edit-overlay";
import "overlayscrollbars/overlayscrollbars.css";
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSplitCharacter } from "@/utils/split-character";

// -- Components ----------------------------------------------------------------

const TimelinePanel: React.FC = () => {
  const source = useAudioStore((s) => s.source);
  const duration = useAudioStore((s) => s.duration);
  const lines = useProjectStore((s) => s.lines);
  const previewSidebar = useSettingsStore((s) => s.previewSidebar);
  const pasteMode = useTimelineStore((s) => s.pasteMode);
  const editingWord = useTimelineStore((s) => s.editingWord);
  const ghostSnapped = useTimelineStore((s) => s.snappedBlockId !== null);

  const contentRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rulerTrackRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(400);
  const [rulerLane, setRulerLane] = useState<HTMLDivElement | null>(null);
  const [rulerMarkerHost, setRulerMarkerHost] = useState<HTMLDivElement | null>(null);
  const openImportModal = useImportModal();

  const drawnLines = useTimelineDrawnLines(lines);
  const stepTiming = useTimelineStore((s) => s.stepTiming);
  const timelineShown = !!source && lines.length > 0;

  const [initOverlayScrollbars, overlayScrollbars] = useOverlayScrollbars({
    defer: true,
    options: {
      scrollbars: {
        theme: "os-theme-light",
        autoHide: "scroll",
        autoHideDelay: 800,
      },
      update: { ignoreMutation: keepsTimelineScrollSize },
    },
  });

  useEffect(() => {
    const target = contentRef.current;
    const viewport = scrollContainerRef.current;
    if (!timelineShown || !target || !viewport) return;
    syncViewScroll(viewport);
    // The scroll container remounts when the lyrics are cleared and added back; init skips while the old instance lives.
    const instance = overlayScrollbars();
    if (instance && instance.elements().viewport !== viewport) instance.destroy();
    initOverlayScrollbars({ target, elements: { viewport } });
  }, [initOverlayScrollbars, overlayScrollbars, timelineShown]);

  const { handlePanMouseDown } = useTimelinePan(scrollContainerRef);
  const { sensors, activeDrag, handleDragStart, handleDragEnd, handleDragCancel } = useTimelineDnd(drawnLines);
  const dragZoom = useTimelineStore((s) => (activeDrag ? s.zoom : null));
  // DndContext runs the snap modifier only when it renders, so a bypass change during a held drag must re-render it.
  useTimelineStore((s) => activeDrag !== null && s.isBypassing);
  const { dragSnapModifier, beginGesture, endGesture, syncDragSnap } = useTimelineSnap();
  const lastDragPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const getLastDragPointer = useCallback(() => lastDragPointerRef.current, []);
  useGestureInputReplay({ active: activeDrag !== null, getLastPointer: getLastDragPointer });
  useSharedTimingPing();

  useEffect(() => {
    if (!activeDrag) return;
    const onMove = (e: PointerEvent) => {
      lastDragPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [activeDrag]);

  const { marqueeRect, handleMarqueeMouseDown } = useMarquee(scrollContainerRef);
  const openLyricsModal = useCallback(() => openImportModal(), [openImportModal]);
  useTimelineKeyboard(scrollContainerRef, drawnLines, duration, openLyricsModal);
  useLineRevealRequest(scrollContainerRef, drawnLines);
  useGroupFocusShortcuts();
  useGroupFocusScroll(scrollContainerRef);
  useTimelineWheel(scrollContainerRef, timelineShown);
  useSeekReveal(scrollContainerRef, timelineShown);
  useTimelineFrameWake(scrollContainerRef, contentRef, timelineShown);
  useResumeView(scrollContainerRef, timelineShown && duration > 0);

  useEffect(() => {
    if (!timelineShown || !contentRef.current) return;
    const observer = new ResizeObserver((entries) => {
      setContentHeight(entries[0].contentRect.height);
    });
    // react-doctor-disable-next-line react-doctor/no-initialize-state
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [timelineShown]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    syncViewScroll(e.currentTarget);
    if (rulerTrackRef.current) followRulerScroll(rulerTrackRef.current, viewScrollLeft());
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      handlePanMouseDown(e);
      if (e.button === 0 && pasteMode.status !== "preview") {
        handleMarqueeMouseDown(e);
      }
    },
    [handlePanMouseDown, handleMarqueeMouseDown, pasteMode],
  );

  const handleAudioDrop = useLoadAudioFile();

  const dragLine = activeDrag ? drawnLines.find((l) => l.id === activeDrag.lineId) : undefined;
  const dragColor = activeDrag ? getAgentColor(dragLine ? mainTrack(dragLine).agentId : "") : "#888";

  const dragCells = useMemo(
    () => (activeDrag && dragZoom !== null ? dragGhostCells(activeDrag, dragZoom, drawnLines) : null),
    [activeDrag, dragZoom, drawnLines],
  );

  if (!source) {
    return (
      <div className="flex flex-col flex-1 overflow-hidden select-none">
        <TimelineHeader />
        <div className="flex-1 flex flex-col items-center justify-center p-4">
          <FileDropZone accept="audio/*" onFileDrop={handleAudioDrop}>
            <IconMusic className="size-12 mb-4 opacity-50 text-composer-text" stroke={1.5} />
            <p className="text-composer-text-secondary">Drop audio file here</p>
            <p className="mt-1 text-sm text-composer-text-muted">or click to browse</p>
            <p className="mt-4 text-xs text-composer-text-muted">Supports {AUDIO_FORMATS_PROSE}</p>
          </FileDropZone>
        </div>
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <div className="flex flex-col flex-1 overflow-hidden select-none">
        <TimelineHeader onImportLyrics={openLyricsModal} />
        <EmptyTimelineImport openLyricsModal={openLyricsModal} />
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      modifiers={[trackSnapModifier, dragSnapModifier]}
      onDragMove={syncDragSnap}
      onDragStart={(e) => {
        handleDragStart(e);
        const data = e.active.data.current as
          | {
              lineId: string;
              wordIndex: number;
              trackType: "word" | "bg";
              begin: number;
              end: number;
              snap?: { edgesAtStart: number[] };
            }
          | undefined;
        if (!data?.snap) return;
        const { selectedWords } = useTimelineStore.getState();
        const lines = useProjectStore.getState().lines;
        const leader = addressAt(lines, data.lineId, data.trackType, data.wordIndex, getSplitCharacter());
        const isLeaderInSelection = leader !== null && selectedWords.some((selected) => sameAddress(selected, leader));
        const draggedSet = isLeaderInSelection
          ? resolveAddresses(lines, selectedWords, getSplitCharacter())
          : [{ lineId: data.lineId, wordIndex: data.wordIndex, type: data.trackType }];
        const selfIds = new Set(draggedSet.map((s) => selfKey(s.lineId, s.wordIndex, s.type)));
        const leaderKey = selfKey(data.lineId, data.wordIndex, data.trackType);
        beginGesture({
          selfIds,
          leaderKey,
          overlapCheck: makeDragOverlapCheck(data, lines),
        });
      }}
      onDragEnd={(e) => {
        endGesture();
        handleDragEnd(e);
      }}
      onDragCancel={() => {
        endGesture();
        handleDragCancel();
      }}
    >
      {/* display: contents so the mask root adds a query anchor without a layout box. */}
      <div data-timeline-mask-root className="contents">
        <div data-tour="timeline-panel" className="flex flex-col flex-1 overflow-hidden select-none">
          <TimelineHeader onImportLyrics={openLyricsModal} scrollContainerRef={scrollContainerRef} />
          <GroupFocusBar />
          <SelectionPlaybackBar />
          <LoopRegionBar />

          <div className="flex flex-1 overflow-hidden">
            <div className="flex flex-col flex-1 overflow-hidden">
              <TimelineRuler
                scrollContainerRef={scrollContainerRef}
                trackRef={rulerTrackRef}
                laneRef={setRulerLane}
                markerHostRef={setRulerMarkerHost}
              />
              <div
                ref={contentRef}
                data-timeline-scroll-host
                onPointerMove={rememberPointer}
                onPointerLeave={forgetPointer}
                className="relative flex-1 flex flex-col overflow-hidden isolate"
              >
                <div
                  ref={scrollContainerRef}
                  role="application"
                  aria-label="Timeline"
                  data-scroll-container
                  data-step-timing={stepTiming || undefined}
                  className="flex-1 overflow-auto overscroll-none static! z-[unset] overflow-anchor-none paste-cursor"
                  onScroll={handleScroll}
                  onMouseDown={handleMouseDown}
                  onAuxClick={(e) => e.preventDefault()}
                  onKeyDown={(e) => {
                    const fromOwnContent = e.target instanceof Node && e.currentTarget.contains(e.target);
                    if (fromOwnContent && (e.key === " " || e.key === "Enter")) e.preventDefault();
                  }}
                >
                  <BeatGridCorner />
                  <TimelineWaveform />

                  <StepViewPublisher lines={drawnLines} />
                  <TimelineRows scrollContainerRef={scrollContainerRef} />
                </div>

                <TimelinePlayhead
                  containerHeight={contentHeight}
                  scrollContainerRef={scrollContainerRef}
                  capHost={rulerLane}
                  rulerTrackRef={rulerTrackRef}
                />

                <SnapGuideline />

                <LoopRegionGuides />
                <LoopRegionReadout host={rulerLane} />

                <SnapMarkersOverlay scrollContainerRef={scrollContainerRef} headHost={rulerMarkerHost} />

                {marqueeRect && <MarqueeSelection rect={marqueeRect} scrollContainerRef={scrollContainerRef} />}

                {pasteMode.status === "preview" && (
                  <PastePreview clipboard={pasteMode.clipboard} scrollContainerRef={scrollContainerRef} />
                )}

                {editingWord && (
                  <WordEditOverlay
                    lineId={editingWord.lineId}
                    syllableId={editingWord.syllableId}
                    type={editingWord.type}
                    scrollContainerRef={scrollContainerRef}
                  />
                )}

                <EditLoupe scrollContainerRef={scrollContainerRef} />
              </div>

              <TimelineInfoPanel />
              <BoundaryModeChip />
            </div>

            <Activity mode={previewSidebar ? "visible" : "hidden"}>
              <TimelinePreviewSidebar />
            </Activity>
          </div>
        </div>

        <TimelineDragOverlay>
          {activeDrag && dragCells && (
            <HoverSizedDragGhost
              lines={drawnLines}
              cells={dragCells.cells}
              anchorWidth={dragCells.anchorWidth}
              anchorHeight={dragCells.anchorHeight}
              color={dragColor}
              isSnapped={ghostSnapped}
            />
          )}
        </TimelineDragOverlay>
      </div>

      <TimelineContextMenu />
      <TimelineSyllableSplitter />
    </DndContext>
  );
};

// -- Exports -------------------------------------------------------------------

export { TimelinePanel };
