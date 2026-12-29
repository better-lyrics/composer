import { expect, it } from "vitest";
import { SeparationWorker } from "@/audio/separation/worker-host";

it("regression: a failed separation waits for the worker to release its GPU before allowing a retry", async () => {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const host = new SeparationWorker(() => worker);
  let shutDown = false;
  worker.addEventListener("message", ({ data: message }) => {
    if (message.type === "shut-down") shutDown = true;
  });

  // Processing before init triggers a real worker error without downloading a model.
  await expect(host.process({ channels: [], totalFrames: 0 })).rejects.toThrow("Session not initialized");
  expect(shutDown).toBe(true);
});
