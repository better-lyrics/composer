import { useLayoutEffect, useRef, useState } from "react";
import { sharePreviewModels } from "@/lib/model-files";
import { type BackupStatus, startPreviewBackups } from "@/lib/preview-storage/backups";
import { setStorageFrame } from "@/lib/preview-storage/client";
import { MAIN_ORIGIN } from "@/lib/preview-storage/origins";
import { BRIDGE, BRIDGE_URL, LOG_PREFIX } from "@/lib/preview-storage/protocol";
import { useAlignmentStore } from "@/stores/alignment";
import { useSeparationStore } from "@/stores/separation";
import { Button } from "@/ui/button";
import { PreviewAccess } from "@/ui/projects/preview-access";

const STATUS = {
  connecting: "Connecting to main…",
  unavailable: "Main site unavailable. Projects and models are only saved on this preview.",
  saving: "Backing up to main…",
  saved: "Projects back up to main. Models are shared.",
  failed: "Backup failed. Your latest edits may only be on this preview.",
};

function refreshModels() {
  void useSeparationStore.getState().refreshModelCacheStatus();
  void useAlignmentStore.getState().refreshModelCached();
}

const Connection: React.FC<{ reset: () => void }> = ({ reset }) => {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<BackupStatus | "connecting" | "unavailable">("connecting");
  const [picking, setPicking] = useState(false);
  const params = new URLSearchParams({ preview: location.origin });

  useLayoutEffect(() => {
    let stop: (() => void) | undefined;
    const timer = window.setTimeout(() => setStatus("unavailable"), 8000);
    function onMessage(event: MessageEvent) {
      const target = iframe.current?.contentWindow;
      if (!target || event.source !== target || event.origin !== MAIN_ORIGIN || event.data?.bridge !== BRIDGE) return;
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
      setStorageFrame(null);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-1 bg-(--layer-1) text-[13px]">
      <iframe
        ref={iframe}
        hidden
        title="Composer storage"
        sandbox="allow-scripts allow-same-origin"
        src={`${BRIDGE_URL}#${params}`}
        referrerPolicy="no-referrer"
      />
      <strong className="text-composer-warning">Preview</strong>
      <span role="status" className="mr-auto text-(--label)">
        {STATUS[status]}
      </span>
      {(status === "unavailable" || status === "failed") && (
        <Button size="sm" onClick={reset}>
          Retry
        </Button>
      )}
      {status !== "unavailable" && (
        <Button size="sm" disabled={status === "connecting"} onClick={() => setPicking(true)}>
          Open from main
        </Button>
      )}
      {picking && <PreviewAccess onClose={() => setPicking(false)} />}
    </div>
  );
};

const PreviewStorage: React.FC = () => {
  const [session, reset] = useState(0);
  return <Connection key={session} reset={() => reset((n) => n + 1)} />;
};

export { PreviewStorage };
