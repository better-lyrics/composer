import { setMcpBridgeStatus } from "@/lib/mcp/bridge-status";
import { useSettingsStore } from "@/stores/settings";
import { useEffect, useRef } from "react";

const LOG_PREFIX = "[McpBridge]";

// -- Hook ---------------------------------------------------------------------

function useMcpBridge(isEditor: boolean): void {
  const release = useRef<(() => void) | null>(null);
  const enabled = useSettingsStore((s) => s.mcpAccess);
  const bridgeUrl = useSettingsStore((s) => s.composerBridgeUrl);

  useEffect(() => {
    if (!isEditor) release.current?.();
  }, [isEditor]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let disconnect: (() => void) | undefined;
    setMcpBridgeStatus("connecting");
    void import("@/lib/mcp/bridge-session")
      .then(({ startMcpBridgeSession, releaseMedia }) => {
        if (stopped) return;
        disconnect = startMcpBridgeSession(bridgeUrl);
        release.current = releaseMedia;
      })
      .catch((error: unknown) => {
        console.error(LOG_PREFIX, "Could not load bridge tools", error);
        if (!stopped) setMcpBridgeStatus("off");
      });
    return () => {
      stopped = true;
      disconnect?.();
      release.current = null;
      setMcpBridgeStatus("off");
    };
  }, [enabled, bridgeUrl]);
}

// -- Exports ------------------------------------------------------------------

export { useMcpBridge };
