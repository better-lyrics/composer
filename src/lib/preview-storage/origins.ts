const MAIN_ORIGIN = "https://composer.betterlyrics.org";
const PREVIEW_SUFFIX = ".dev.composer.betterlyrics.org";
const PREVIEW_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function previewAlias(origin: string): string | null {
  if (!origin.startsWith("https://") || !origin.endsWith(PREVIEW_SUFFIX)) return null;
  const alias = origin.slice("https://".length, -PREVIEW_SUFFIX.length);
  return PREVIEW_LABEL.test(alias) ? alias : null;
}

function composerOrigin(value: unknown): string | undefined {
  return typeof value === "string" && (value === MAIN_ORIGIN || previewAlias(value)) ? value : undefined;
}

function onPreview(): boolean {
  return typeof location !== "undefined" && previewAlias(location.origin) !== null;
}

export { composerOrigin, MAIN_ORIGIN, onPreview, previewAlias };
