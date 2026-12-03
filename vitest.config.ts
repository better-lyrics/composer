import { setDefaultResultOrder } from "node:dns";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import ortPkg from "./node_modules/onnxruntime-web/package.json";
import pkg from "./package.json";

// Node 17+ returns `localhost` as ::1 (IPv6) first. When the browser server and
// the headless-chrome tab land on mismatched loopback stacks the session never
// connects ("Failed to connect to the browser session within the timeout"). Pin
// IPv4 first so the handshake is deterministic; Linux/CI already resolve this way.
setDefaultResultOrder("ipv4first");

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __ORT_VERSION__: JSON.stringify(ortPkg.version),
    __APP_COMMIT__: JSON.stringify("test"),
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    include: [
      "@tabler/icons-react",
      "@braccato/core",
      "@kawarp/core",
      "@floating-ui/react",
      "overlayscrollbars-react",
      "motion/react",
      "@dnd-kit/core",
      "react-router-dom",
      "node-diff3",
      "diff",
      "react-dom/client",
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        // Separate Vite cache per project. The unit (jsdom) and browser
        // (chromium) projects pre-bundle dependencies for different targets;
        // sharing node_modules/.vite lets one run serve the other corrupted
        // transform output, which surfaced as intermittent import failures.
        cacheDir: "node_modules/.vite/vitest-unit",
        test: {
          name: "unit",
          environment: "jsdom",
          globals: true,
          include: ["src/**/*.test.{ts,tsx}", "packages/*/src/**/*.test.ts", "workers/**/*.test.ts"],
          exclude: ["src/**/*.browser.test.{ts,tsx}"],
          setupFiles: ["./src/test/setup-unit.ts"],
          // The setup file imports every store, which costs about 5s per test file when each file
          // reloads its modules. Sharing modules per worker cuts the run by more than half. Files
          // share state too: the setup file resets it before each test, so a module that keeps its
          // own state needs a reset there, and a test that replaces a global puts it back.
          isolate: false,
          testTimeout: 60000,
          hookTimeout: 60000,
        },
      },
      {
        extends: true,
        cacheDir: "node_modules/.vite/vitest-browser",
        test: {
          name: "browser",
          include: ["src/**/*.browser.test.{ts,tsx}"],
          setupFiles: ["./src/test/setup-browser.ts"],
          testTimeout: 20000,
          hookTimeout: 20000,
          browser: {
            enabled: true,
            provider: playwright({
              launchOptions: {
                args: [
                  "--autoplay-policy=no-user-gesture-required",
                  "--enable-unsafe-swiftshader",
                  "--js-flags=--expose-gc",
                ],
              },
            }),
            headless: true,
            screenshotFailures: false,
            // fileParallelism: false on the instance avoids the parallelism-
            // degradation flake documented in vitest-dev/vitest#7616 and the
            // userEvent timeout flake in #7871. Slower but deterministic.
            instances: [{ browser: "chromium", fileParallelism: false }],
          },
        },
      },
    ],
  },
});
