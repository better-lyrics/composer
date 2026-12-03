import { formatTime } from "@braccato/insync/format-time";
import { IconDots, IconDownload, IconReplace, IconTrash, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import type { StemOrigin, StemSlot } from "@/domain/stems/stem-slot";
import { downloadUrl, sanitizeFileName } from "@/lib/download-file";
import { useConfirm } from "@/stores/confirm-store";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import type { ImportedStemDetails } from "@/stores/stem-sources";
import { IconButton } from "@/ui/icon-button";
import { KEEPS_POPOVERS_OPEN_PROPS } from "@/ui/keeps-popovers-open";
import { Menu, type MenuAnchor, MenuHeader, MenuItem } from "@/ui/menu";
import { menuTriggerProps } from "@/ui/menu-trigger-props";
import { STEM_LABELS } from "@/ui/stem-labels";
import { fileExtensionLabel, fileNameWithoutExtension } from "@/utils/file-name";
import { formatFileSize } from "@/utils/format-file-size";

// -- Types --------------------------------------------------------------------

interface StemRowMenuProps {
  slot: StemSlot;
  origin: StemOrigin;
  onImportFile: (slot: StemSlot) => void;
}

// -- Functions ----------------------------------------------------------------

// MP3 and raw AAC imports are stored as WAV, so the name must not promise the original format.
function importedFileName({ name, type }: ImportedStemDetails): string {
  if (type !== "audio/wav" || fileExtensionLabel(name, "") === "WAV") return name;
  return `${fileNameWithoutExtension(name)}.wav`;
}

// -- Components ---------------------------------------------------------------

const StemRowMenu: React.FC<StemRowMenuProps> = ({ slot, origin, onImportFile }) => {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const details = useSeparationStore((s) => s.stemDetails[slot]);
  const confirm = useConfirm();
  const label = STEM_LABELS[slot];
  const lowerLabel = label.toLowerCase();

  const toggleMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (anchor) {
      setAnchor(null);
      return;
    }
    setAnchor({ kind: "element", element: event.currentTarget });
  };

  const confirmRemove = async () => {
    const confirmed = await confirm({
      title: `Remove imported ${lowerLabel}?`,
      description: details ? (
        <>This deletes “{details.name}” from the project. To use it again, import the file again.</>
      ) : (
        "This deletes the file from the project. To use it again, import the file again."
      ),
      confirmLabel: `Remove ${lowerLabel}`,
      variant: "destructive",
    });
    if (confirmed) await useSeparationStore.getState().removeImportedStem(slot);
  };

  const downloadStem = () => {
    const url = useSeparationStore.getState().stemUrls[slot];
    if (!url) return;
    const songTitle = sanitizeFileName(useProjectStore.getState().metadata.title, "song");
    downloadUrl(url, origin === "imported" && details ? importedFileName(details) : `${songTitle} (${lowerLabel}).wav`);
  };

  const downloadItem = <MenuItem icon={IconDownload} label={`Download ${lowerLabel}`} onSelect={downloadStem} />;

  return (
    <>
      <IconButton
        label={`${label} stem options`}
        icon={<IconDots aria-hidden="true" className="size-4" />}
        variant="ghost"
        {...menuTriggerProps(anchor !== null)}
        onClick={toggleMenu}
        className="size-7 shrink-0 mr-[3px] rounded-md text-(--muted) transition-colors duration-150 motion-reduce:transition-none hover:bg-(--layer-3) hover:text-composer-text aria-expanded:bg-(--layer-3) aria-expanded:text-composer-text"
      />
      <Menu anchor={anchor} onClose={() => setAnchor(null)} aria-label={`${label} stem`}>
        <div {...KEEPS_POPOVERS_OPEN_PROPS} className="contents">
          {origin === "imported" ? (
            <>
              {details && (
                <MenuHeader
                  title={details.name}
                  detail={`${formatTime(details.durationSeconds, 2)} ・ ${formatFileSize(details.bytes)}`}
                />
              )}
              {downloadItem}
              <MenuItem icon={IconReplace} label="Replace file…" onSelect={() => onImportFile(slot)} />
              <MenuItem
                icon={IconTrash}
                label={`Remove ${lowerLabel}`}
                tone="danger"
                onSelect={() => void confirmRemove()}
              />
            </>
          ) : (
            <>
              <MenuHeader title={`Separated ${lowerLabel}`} detail="Made by the vocal model" />
              {downloadItem}
              <MenuItem icon={IconUpload} label="Import a file instead…" onSelect={() => onImportFile(slot)} />
            </>
          )}
        </div>
      </Menu>
    </>
  );
};

// -- Exports ------------------------------------------------------------------

export { StemRowMenu };
