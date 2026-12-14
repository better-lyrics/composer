import { IconAlertTriangle } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { MAIN_PROJECTS_KEY, useMainProjects } from "@/hooks/useAvailableProjects";
import { sharePreviewModels } from "@/lib/model-files";
import { type BackupStatus, startPreviewBackups } from "@/lib/preview-storage/backups";
import { setStorageFrame } from "@/lib/preview-storage/client";
import { MAIN_ORIGIN, onPreview } from "@/lib/preview-storage/origins";
import { BRIDGE, BRIDGE_URL, LOG_PREFIX } from "@/lib/preview-storage/protocol";
import { useAlignmentStore } from "@/stores/alignment";
import { useSeparationStore } from "@/stores/separation";
import { IconButton } from "@/ui/icon-button";
import { Tooltip } from "@/ui/tooltip";

function refreshModels() {
  void useSeparationStore.getState().refreshModelCacheStatus();
  void useAlignmentStore.getState().refreshModelCached();
}

const Connection: React.FC<{ reset: () => void }> = ({ reset }) => {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<BackupStatus | "connecting" | "unavailable">("connecting");
  const queryClient = useQueryClient();
  const { isError } = useMainProjects(false);
  const failure =
    status === "unavailable"
      ? "Main site unavailable. Projects and models are only saved on this preview."
      : status === "failed"
        ? "Backup failed. Your latest edits may only be on this preview."
        : isError
          ? "Couldn’t load projects from main."
          : null;
  const params = new URLSearchParams({ preview: location.origin });

  useLayoutEffect(() => {
    let stop: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      setStorageFrame(null);
      setStatus("unavailable");
    }, 8000);
    function onMessage(event: MessageEvent) {
      const target = iframe.current?.contentWindow;
      if (!target || event.source !== target || event.origin !== MAIN_ORIGIN || event.data?.bridge !== BRIDGE) return;
      if (event.data.kind === "projects-changed" && stop) {
        void queryClient.invalidateQueries({ queryKey: MAIN_PROJECTS_KEY });
        return;
      }
      if (event.data.kind !== "ready" || stop) return;
      clearTimeout(timer);
      setStorageFrame(target);
      stop = startPreviewBackups(setStatus);
      refreshModels();
      void sharePreviewModels().catch((error) => console.warn(LOG_PREFIX, "model cache unavailable", error));
    }
    window.addEventListener("message", onMessage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      stop?.();
      setStorageFrame(undefined);
    };
  }, [queryClient]);

  return (
    <>
      <iframe
        ref={iframe}
        hidden
        title="Composer storage"
        // react-doctor-disable-next-line react-doctor/iframe-missing-sandbox -- Only preview subdomains embed main. Its script needs the main origin for IndexedDB and Cache Storage.
        sandbox="allow-scripts allow-same-origin"
        src={`${BRIDGE_URL}#${params}`}
        referrerPolicy="no-referrer"
      />
      {failure && (
        <Tooltip content={`${failure} Click to retry.`}>
          <IconButton
            variant="ghost"
            className="text-composer-warning"
            label={`${failure} Retry`}
            onClick={reset}
            icon={<IconAlertTriangle aria-hidden="true" className="size-[18px]" />}
          />
        </Tooltip>
      )}
    </>
  );
};

const PreviewStorage: React.FC = () => {
  const [session, reset] = useState(0);
  if (!onPreview()) return null;
  return <Connection key={session} reset={() => reset((n) => n + 1)} />;
};

export { PreviewStorage };
