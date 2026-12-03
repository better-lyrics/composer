import { pluralize } from "@braccato/insync/pluralize";
import {
  IconAlbum,
  IconBrandYoutube,
  IconClock,
  IconFileText,
  IconMicrophone,
  IconUpload,
  IconUser,
} from "@tabler/icons-react";
import { useCallback, useMemo, useRef, useState } from "react";
import type { LyricsSearchResult } from "@/domain/lyrics-search/result";
import { useLyricsSearch } from "@/hooks/useLyricsSearch";
import { openProjectIdSnapshot } from "@/lib/open-project-session";
import type { SearchInputs } from "@/stores/import-modal-store";
import { Button } from "@/ui/button";
import type { LyricsSearchQuery } from "@/utils/lyrics-search/types";
import { formatDuration, parseDurationInput } from "@/views/lyrics-import-modal/duration-input-utils";
import { SearchField } from "@/views/lyrics-import-modal/search-field";
import { EMPTY_SEARCH_INPUTS, initialSearchInputs, saveSearchDraft } from "@/views/lyrics-import-modal/search-inputs";
import { SearchResults } from "@/views/lyrics-import-modal/search-results";

// -- Types --------------------------------------------------------------------

interface SearchSectionProps {
  initialPrefill: LyricsSearchQuery | null;
  expectedDurationSec?: number;
  onSelect: (result: LyricsSearchResult) => void;
  onSwitchToPaste: () => void;
  onSwitchToUpload: () => void;
}

// -- Helpers ------------------------------------------------------------------

function buildQuery(inputs: SearchInputs): LyricsSearchQuery {
  return {
    track: inputs.track.trim() || undefined,
    artist: inputs.artist.trim() || undefined,
    album: inputs.album.trim() || undefined,
    durationSec: parseDurationInput(inputs.duration),
    videoId: inputs.videoId.trim() || undefined,
    isrc: inputs.isrc,
  };
}

// -- Component ----------------------------------------------------------------

const SearchSection: React.FC<SearchSectionProps> = ({
  initialPrefill,
  expectedDurationSec,
  onSelect,
  onSwitchToPaste,
  onSwitchToUpload,
}) => {
  const [projectId] = useState(openProjectIdSnapshot);
  const [inputs, setInputs] = useState<SearchInputs>(() => initialSearchInputs(initialPrefill));
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [hoveredIndex, setHoveredIndex] = useState(-1);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const trackInputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);

  const query = useMemo(() => buildQuery(inputs), [inputs]);
  const effectiveExpectedDuration = expectedDurationSec ?? parseDurationInput(inputs.duration);
  const { results, isFetching } = useLyricsSearch(query, {
    expectedDurationSec: effectiveExpectedDuration,
  });

  const updateInputs = useCallback(
    (next: SearchInputs) => {
      setInputs(next);
      saveSearchDraft(projectId, next);
    },
    [projectId],
  );

  const handleDurationBlur = useCallback(() => {
    const parsed = parseDurationInput(inputs.duration);
    if (parsed === undefined) return;
    const formatted = formatDuration(parsed);
    if (formatted !== inputs.duration) updateInputs({ ...inputs, duration: formatted });
  }, [inputs, updateInputs]);

  const handleInputChange = useCallback(
    (key: Exclude<keyof SearchInputs, "isrc">) => {
      return (value: string) => {
        updateInputs({ ...inputs, [key]: value });
        setFocusedIndex(-1);
      };
    },
    [inputs, updateInputs],
  );

  const handleClearAll = useCallback(() => {
    updateInputs(EMPTY_SEARCH_INPUTS);
    setFocusedIndex(-1);
    trackInputRef.current?.focus();
  }, [updateInputs]);

  const hasAnyInput = Boolean(inputs.track || inputs.artist || inputs.album || inputs.duration || inputs.videoId);

  const handleSelectResult = useCallback(
    (result: LyricsSearchResult) => {
      setSelectingId(result.id);
      onSelect(result);
    },
    [onSelect],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (results.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = Math.min(focusedIndex + 1, results.length - 1);
        setFocusedIndex(next);
        (listboxRef.current?.children[next] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(focusedIndex - 1, 0);
        setFocusedIndex(next);
        (listboxRef.current?.children[next] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
        return;
      }
      if (e.key === "Enter") {
        if (focusedIndex < 0) return;
        e.preventDefault();
        const target = results[focusedIndex];
        if (!target) return;
        handleSelectResult(target);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setFocusedIndex(-1);
        trackInputRef.current?.focus();
      }
    },
    [results, focusedIndex, handleSelectResult],
  );

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => e.preventDefault()} role="search">
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-[1.4fr_1fr] gap-2">
          <SearchField
            label="Track"
            icon={<IconMicrophone size={14} stroke={1.75} />}
            value={inputs.track}
            placeholder="Bohemian Rhapsody"
            onChange={handleInputChange("track")}
            onKeyDown={handleKeyDown}
            inputRef={trackInputRef}
          />
          <SearchField
            label="Artist"
            icon={<IconUser size={14} stroke={1.75} />}
            value={inputs.artist}
            placeholder="Queen"
            onChange={handleInputChange("artist")}
            onKeyDown={handleKeyDown}
          />
          <SearchField
            label="Album"
            optional
            icon={<IconAlbum size={14} stroke={1.75} />}
            value={inputs.album}
            placeholder="A Night at the Opera"
            onChange={handleInputChange("album")}
            onKeyDown={handleKeyDown}
          />
          <SearchField
            label="Duration"
            optional
            mono
            icon={<IconClock size={14} stroke={1.75} />}
            value={inputs.duration}
            placeholder="3:45"
            onChange={handleInputChange("duration")}
            onBlur={handleDurationBlur}
            onKeyDown={handleKeyDown}
          />
          <SearchField
            label="Video ID"
            optional
            mono
            fullWidth
            icon={<IconBrandYoutube size={14} stroke={1.75} />}
            value={inputs.videoId}
            placeholder="dQw4w9WgXcQ"
            onChange={handleInputChange("videoId")}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>

      {hasAnyInput && (
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] text-composer-text-muted">
            {isFetching && results.length === 0
              ? "Searching"
              : results.length === 0
                ? "No results"
                : pluralize(results.length, "result")}
          </span>
          <button
            type="button"
            onClick={handleClearAll}
            className="text-[11px] text-composer-text-muted hover:text-composer-text cursor-pointer transition-colors"
          >
            Reset fields
          </button>
        </div>
      )}

      <div className="flex flex-col gap-1.5 p-1.5 bg-(--layer-1) border border-(--edge) rounded-xl min-h-[192px] max-h-[256px] overflow-y-auto overscroll-none">
        <SearchResults
          results={results}
          isFetching={isFetching}
          hasQuery={Boolean(query.track || query.videoId || query.isrc)}
          focusedIndex={focusedIndex}
          hoveredIndex={hoveredIndex}
          selectingId={selectingId}
          expectedDurationSec={effectiveExpectedDuration}
          listboxRef={listboxRef}
          onHover={setHoveredIndex}
          onSelect={handleSelectResult}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="lg" hasIcon onClick={onSwitchToPaste}>
          <IconFileText aria-hidden="true" className="size-4" />
          Paste lyrics instead
        </Button>
        <Button variant="secondary" size="lg" hasIcon onClick={onSwitchToUpload}>
          <IconUpload aria-hidden="true" className="size-4" />
          Upload file
        </Button>
      </div>
    </form>
  );
};

// -- Exports ------------------------------------------------------------------

export { SearchSection };
