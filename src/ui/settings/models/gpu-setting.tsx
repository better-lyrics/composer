import { useGpuChoice } from "@/hooks/useGpuChoice";
import { Popover } from "@/ui/popover";
import { IconCpu } from "@tabler/icons-react";

// -- Constants ----------------------------------------------------------------

const POPOVER_STYLES = "flex w-80 flex-col gap-2 p-3.5 text-[12.5px] leading-[1.55] text-(--label) select-text";
const TRIGGER_STYLES =
  "text-composer-accent-text underline-offset-2 hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-composer-accent";

// -- Components ---------------------------------------------------------------

const HelpPopover: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <Popover
    placement="bottom-start"
    trigger={
      <button type="button" className={TRIGGER_STYLES}>
        {label}
      </button>
    }
  >
    <div className={POPOVER_STYLES}>{children}</div>
  </Popover>
);

const SwitchGpuSteps: React.FC = () => (
  <>
    <p className="text-pretty">
      If your computer has a faster GPU, have the system give it to your browser, then restart the browser.
    </p>
    <p className="text-pretty">
      <span className="font-semibold text-composer-text">Windows:</span> Settings › System › Display › Graphics, pick
      your browser, and set it to High performance.
    </p>
    <p className="text-pretty">
      <span className="font-semibold text-composer-text">Linux:</span> start the browser with prime-run (NVIDIA) or
      DRI_PRIME=1 (AMD).
    </p>
    <p className="text-pretty">On a laptop, the NVIDIA or AMD control panel can set it too.</p>
  </>
);

// Browsers can pick the integrated GPU on a laptop with two, and a slow run is the only other sign of it.
const GpuSetting: React.FC = () => {
  const choice = useGpuChoice();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3.5 pb-1 text-[12.5px] text-(--muted)">
      <IconCpu className="size-3.5 shrink-0" aria-hidden />
      {!choice && <span>Checking the GPU…</span>}
      {choice?.backend === "webgpu" && (
        <>
          <span>
            Models run on <span className="text-composer-text">{choice.adapterLabel}</span>
          </span>
          <span aria-hidden>·</span>
          <HelpPopover label="Wrong GPU?">
            <SwitchGpuSteps />
          </HelpPopover>
        </>
      )}
      {choice?.backend === "wasm" && (
        <>
          <span>
            Models run on the <span className="text-composer-text">CPU</span>
          </span>
          <span aria-hidden>·</span>
          <HelpPopover label="Why?">
            <p className="text-pretty">Composer can't use WebGPU here: {choice.reason}.</p>
          </HelpPopover>
        </>
      )}
    </div>
  );
};

// -- Exports ------------------------------------------------------------------

export { GpuSetting };
