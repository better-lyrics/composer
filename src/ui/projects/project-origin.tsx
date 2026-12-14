import { IconAlertTriangle } from "@tabler/icons-react";
import type { AvailableProject } from "@/domain/project/available-projects";
import { MAIN_ORIGIN, previewAlias } from "@/lib/preview-storage/origins";
import { Tooltip } from "@/ui/tooltip";

const ProjectOrigin: React.FC<{ project: AvailableProject }> = ({ project }) => {
  if (!project.mainId && !project.previewOrigin) return null;
  const alias = project.previewOrigin && previewAlias(project.previewOrigin);
  const source = alias ? `preview ${alias}` : new URL(MAIN_ORIGIN).host;
  const message = project.mainId
    ? `Last opened on ${source}. Opens a separate copy here.`
    : `Backed up from ${source}. Open to keep this version on main.`;
  return (
    <Tooltip
      content={<span className="wrap-anywhere">{message}</span>}
      className="relative z-1 shrink-0 align-middle"
      placement="right"
    >
      <IconAlertTriangle role="img" aria-label={message} className="size-4 text-composer-warning" />
    </Tooltip>
  );
};

export { ProjectOrigin };
