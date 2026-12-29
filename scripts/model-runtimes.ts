import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import type { Plugin, PreviewServer, ViteDevServer } from "vite";
import { version as liteRtVersion } from "../node_modules/@litertjs/core/package.json";
import { version as ortVersion } from "../node_modules/onnxruntime-web/package.json";

const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

// The lyrics preview intentionally runs on a second site, including localhost paired with 127.0.0.1.
function allowPreviewFrame(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((req, res, next) => {
    const path = req.url?.split("?")[0];
    if (path === "/preview-frame" || path === "/preview-frame.html") {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    }
    next();
  });
}

// Keep each loader beside its matching binary, including the scripts that spawn WASM threads.
function modelRuntimes(): Plugin {
  const files = new Map<string, string>();
  const ortPath = `runtimes/ort-${ortVersion}/`;
  const liteRtPath = `runtimes/litert-${liteRtVersion}/`;
  for (const suffix of [".mjs", ".wasm", ".asyncify.mjs", ".asyncify.wasm"]) {
    const name = `ort-wasm-simd-threaded${suffix}`;
    // WebGPU's asyncify binary exceeds Cloudflare's 25 MiB per-asset limit.
    // Vite preview adds Content-Encoding to .gz and the browser would decompress it twice.
    const output = suffix === ".asyncify.wasm" ? `${name}.gzip` : name;
    files.set(ortPath + output, `node_modules/onnxruntime-web/dist/${name}`);
  }
  for (const build of ["", "compat_", "threaded_"]) {
    for (const extension of ["js", "wasm"]) {
      const name = `litert_wasm_${build}internal.${extension}`;
      files.set(liteRtPath + name, `node_modules/@litertjs/core/wasm/${name}`);
    }
  }

  function asset(name: string, path: string) {
    const bytes = readFileSync(path);
    return name.endsWith(".gzip") ? gzipSync(bytes) : bytes;
  }

  return {
    name: "composer-model-runtimes",
    config: () => ({
      define: {
        __ORT_PATH__: JSON.stringify(`/${ortPath}`),
        __LITERT_PATH__: JSON.stringify(`/${liteRtPath}`),
      },
      server: { headers: isolationHeaders },
      preview: { headers: isolationHeaders },
    }),
    configurePreviewServer: allowPreviewFrame,
    configureServer(server) {
      allowPreviewFrame(server);
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split("?")[0].slice(1) ?? "";
        const path = files.get(name);
        if (!path) return next();
        const mime = name.endsWith("js")
          ? "text/javascript"
          : name.endsWith(".wasm")
            ? "application/wasm"
            : "application/gzip";
        res.writeHead(200, { ...isolationHeaders, "Content-Type": mime });
        res.end(asset(name, path));
      });
    },
    generateBundle() {
      if (this.environment.config.build.ssr) return;
      for (const [fileName, path] of files) {
        this.emitFile({ type: "asset", fileName, source: asset(fileName, path) });
      }
    },
  };
}

export { modelRuntimes };
