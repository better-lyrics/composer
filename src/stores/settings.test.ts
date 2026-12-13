import {
  DEFAULTS,
  DEFAULT_COBALT_INSTANCE_ID,
  getActiveCobaltInstance,
  isUsingDefaultCobaltInstance,
  useSettingsStore,
} from "@/stores/settings";
import { migrateSettings } from "@/stores/settings-migration";
import { beforeEach, describe, expect, it } from "vitest";

describe("preview renderer settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults to braccato as the preview renderer", () => {
    expect(useSettingsStore.getState().previewRenderer).toBe("braccato");
  });

  it("defaults audioScrubPreview to true", () => {
    expect(useSettingsStore.getState().audioScrubPreview).toBe(true);
  });

  it("allows switching renderer via set()", () => {
    useSettingsStore.getState().set("previewRenderer", "am-lyrics");
    expect(useSettingsStore.getState().previewRenderer).toBe("am-lyrics");
  });

  it("resetToDefaults restores the renderer to braccato", () => {
    useSettingsStore.getState().set("previewRenderer", "am-lyrics");
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().previewRenderer).toBe("braccato");
  });
});

describe("audio pitch settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("preserves pitch by default and restores that default on reset", () => {
    expect(useSettingsStore.getState().preservePitch).toBe(true);
    useSettingsStore.getState().set("preservePitch", false);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().preservePitch).toBe(true);
  });
});

describe("vocal model settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults to Dichroic 4x", () => {
    expect(useSettingsStore.getState().vocalModelVariant).toBe("dichroic-4x");
  });
});

describe("background vocal extraction settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults autoExtractBackgroundVocals to true", () => {
    expect(DEFAULTS.autoExtractBackgroundVocals).toBe(true);
    expect(useSettingsStore.getState().autoExtractBackgroundVocals).toBe(true);
  });

  it("defaults mergeStandaloneBackgroundLines to true", () => {
    expect(DEFAULTS.mergeStandaloneBackgroundLines).toBe(true);
    expect(useSettingsStore.getState().mergeStandaloneBackgroundLines).toBe(true);
  });

  it("defaults preserveBracketsOnExtraction to true", () => {
    expect(DEFAULTS.preserveBracketsOnExtraction).toBe(true);
    expect(useSettingsStore.getState().preserveBracketsOnExtraction).toBe(true);
  });

  it("allows toggling preserveBracketsOnExtraction via set()", () => {
    useSettingsStore.getState().set("preserveBracketsOnExtraction", true);
    expect(useSettingsStore.getState().preserveBracketsOnExtraction).toBe(true);
    useSettingsStore.getState().set("preserveBracketsOnExtraction", false);
    expect(useSettingsStore.getState().preserveBracketsOnExtraction).toBe(false);
  });

  it("allows toggling autoExtractBackgroundVocals via set()", () => {
    useSettingsStore.getState().set("autoExtractBackgroundVocals", false);
    expect(useSettingsStore.getState().autoExtractBackgroundVocals).toBe(false);
    useSettingsStore.getState().set("autoExtractBackgroundVocals", true);
    expect(useSettingsStore.getState().autoExtractBackgroundVocals).toBe(true);
  });

  it("allows disabling mergeStandaloneBackgroundLines via set()", () => {
    useSettingsStore.getState().set("mergeStandaloneBackgroundLines", false);
    expect(useSettingsStore.getState().mergeStandaloneBackgroundLines).toBe(false);
  });

  it("resetToDefaults restores the background vocal toggles", () => {
    useSettingsStore.getState().set("autoExtractBackgroundVocals", false);
    useSettingsStore.getState().set("mergeStandaloneBackgroundLines", false);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().autoExtractBackgroundVocals).toBe(true);
    expect(useSettingsStore.getState().mergeStandaloneBackgroundLines).toBe(true);
  });
});

describe("vocal onset snap settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults vocalOnsetSnap to true", () => {
    expect(DEFAULTS.vocalOnsetSnap).toBe(true);
    expect(useSettingsStore.getState().vocalOnsetSnap).toBe(true);
  });

  it("allows toggling vocalOnsetSnap via set()", () => {
    useSettingsStore.getState().set("vocalOnsetSnap", false);
    expect(useSettingsStore.getState().vocalOnsetSnap).toBe(false);
    useSettingsStore.getState().set("vocalOnsetSnap", true);
    expect(useSettingsStore.getState().vocalOnsetSnap).toBe(true);
  });

  it("resetToDefaults restores vocalOnsetSnap to true", () => {
    useSettingsStore.getState().set("vocalOnsetSnap", false);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().vocalOnsetSnap).toBe(true);
  });
});

describe("snap playhead to points settings", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults snapPlayheadToPoints to true", () => {
    expect(DEFAULTS.snapPlayheadToPoints).toBe(true);
    expect(useSettingsStore.getState().snapPlayheadToPoints).toBe(true);
  });

  it("allows toggling snapPlayheadToPoints via set()", () => {
    useSettingsStore.getState().set("snapPlayheadToPoints", false);
    expect(useSettingsStore.getState().snapPlayheadToPoints).toBe(false);
    useSettingsStore.getState().set("snapPlayheadToPoints", true);
    expect(useSettingsStore.getState().snapPlayheadToPoints).toBe(true);
  });

  it("resetToDefaults restores snapPlayheadToPoints to true", () => {
    useSettingsStore.getState().set("snapPlayheadToPoints", false);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().snapPlayheadToPoints).toBe(true);
  });
});

describe("cobalt instance helpers", () => {
  beforeEach(() => {
    useSettingsStore.setState({
      ...DEFAULTS,
      cobaltInstances: [],
      selectedCobaltInstanceId: DEFAULT_COBALT_INSTANCE_ID,
    });
  });

  it("isUsingDefaultCobaltInstance returns true when default is selected", () => {
    expect(isUsingDefaultCobaltInstance()).toBe(true);
  });

  it("isUsingDefaultCobaltInstance returns false when a custom instance is active", () => {
    useSettingsStore.getState().addCobaltInstance({ label: "Custom", url: "https://example.test" });
    const custom = useSettingsStore.getState().cobaltInstances[0];
    useSettingsStore.getState().selectCobaltInstance(custom.id);
    expect(isUsingDefaultCobaltInstance()).toBe(false);
  });

  it("isUsingDefaultCobaltInstance falls back to default when selected id is missing", () => {
    useSettingsStore.setState({ selectedCobaltInstanceId: "ghost-id" });
    expect(isUsingDefaultCobaltInstance()).toBe(true);
  });

  it("getActiveCobaltInstance returns the built-in for the default id", () => {
    expect(getActiveCobaltInstance().id).toBe(DEFAULT_COBALT_INSTANCE_ID);
  });

  it("getActiveCobaltInstance returns the matching custom instance", () => {
    useSettingsStore.getState().addCobaltInstance({ label: "Custom", url: "https://example.test" });
    const custom = useSettingsStore.getState().cobaltInstances[0];
    useSettingsStore.getState().selectCobaltInstance(custom.id);
    expect(getActiveCobaltInstance().url).toBe("https://example.test");
  });
});

describe("timeline header toggle defaults", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults rollingEdit to false", () => {
    expect(DEFAULTS.rollingEdit).toBe(false);
    expect(useSettingsStore.getState().rollingEdit).toBe(false);
  });

  it("defaults previewSidebar to false", () => {
    expect(DEFAULTS.previewSidebar).toBe(false);
    expect(useSettingsStore.getState().previewSidebar).toBe(false);
  });

  it("set() persists rollingEdit", () => {
    useSettingsStore.getState().set("rollingEdit", true);
    expect(useSettingsStore.getState().rollingEdit).toBe(true);
  });

  it("set() persists previewSidebar", () => {
    useSettingsStore.getState().set("previewSidebar", true);
    expect(useSettingsStore.getState().previewSidebar).toBe(true);
  });

  it("resetToDefaults restores both to false", () => {
    useSettingsStore.getState().set("rollingEdit", true);
    useSettingsStore.getState().set("previewSidebar", true);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().rollingEdit).toBe(false);
    expect(useSettingsStore.getState().previewSidebar).toBe(false);
  });
});

describe("settings v2 -> v3 migration", () => {
  it("fills missing rollingEdit with false", async () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 2) as { rollingEdit: boolean };
    expect(migrated.rollingEdit).toBe(false);
  });

  it("fills missing previewSidebar with false", async () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 2) as { previewSidebar: boolean };
    expect(migrated.previewSidebar).toBe(false);
  });

  it("preserves user-set values when migrating from v3", async () => {
    const migrated = migrateSettings({ defaultRollingEdit: true, defaultPreviewSidebar: true }, 3) as {
      rollingEdit: boolean;
      previewSidebar: boolean;
    };
    expect(migrated.rollingEdit).toBe(true);
    expect(migrated.previewSidebar).toBe(true);
  });

  it("moves old HTDemucs defaults to Dichroic 4x but keeps a model someone picked", async () => {
    const fromV16 = migrateSettings({ vocalModelVariant: "fp32" }, 16) as { vocalModelVariant: string };
    expect(fromV16.vocalModelVariant).toBe("dichroic-4x");
    const fromV18 = migrateSettings({ vocalModelVariant: "fp16" }, 18) as { vocalModelVariant: string };
    expect(fromV18.vocalModelVariant).toBe("dichroic-4x");
    const fromV17 = migrateSettings({ vocalModelVariant: "fp32" }, 17) as { vocalModelVariant: string };
    expect(fromV17.vocalModelVariant).toBe("fp32");
    const fromV18RoFormer = migrateSettings({ vocalModelVariant: "roformer" }, 18) as { vocalModelVariant: string };
    expect(fromV18RoFormer.vocalModelVariant).toBe("roformer");
  });
});

describe("settings v3 -> v4 migration (vocalOnsetSnap)", () => {
  it("fills missing vocalOnsetSnap with true", async () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 3) as { vocalOnsetSnap: boolean };
    expect(migrated.vocalOnsetSnap).toBe(true);
  });

  it("preserves an explicitly disabled vocalOnsetSnap", async () => {
    const migrated = migrateSettings({ vocalOnsetSnap: false }, 3) as { vocalOnsetSnap: boolean };
    expect(migrated.vocalOnsetSnap).toBe(false);
  });
});

describe("settings v4 -> v5 migration (snapPlayheadToPoints)", () => {
  it("fills missing snapPlayheadToPoints with true", async () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 4) as { snapPlayheadToPoints: boolean };
    expect(migrated.snapPlayheadToPoints).toBe(true);
  });

  it("preserves an explicitly disabled snapPlayheadToPoints", async () => {
    const migrated = migrateSettings({ snapPlayheadToPoints: false }, 4) as { snapPlayheadToPoints: boolean };
    expect(migrated.snapPlayheadToPoints).toBe(false);
  });
});

describe("settings v14 -> v15 migration (snap distance per source)", () => {
  it("seeds every source's distance from the old single threshold and drops it", () => {
    const migrated = migrateSettings({ timelineSnapThreshold: 20 }, 14) as Record<string, unknown>;
    expect(migrated).toMatchObject({
      snapDistanceWords: 20,
      snapDistanceMarkers: 20,
      snapDistanceOnsets: 20,
      snapDistanceBeats: 20,
      snapDistancePlayhead: 20,
    });
    expect(migrated).not.toHaveProperty("timelineSnapThreshold");
  });

  it("leaves the defaults in place when no threshold was saved", () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 14) as Record<string, unknown>;
    expect(migrated).not.toHaveProperty("snapDistanceWords");
  });
});

describe("re-record pre-roll setting", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults to 1.5 seconds", () => {
    expect(useSettingsStore.getState().redoPreroll).toBe(1.5);
  });

  it("can be changed via set()", () => {
    useSettingsStore.getState().set("redoPreroll", 0.5);
    expect(useSettingsStore.getState().redoPreroll).toBe(0.5);
  });

  it("allows zero for an exact-begin seek", () => {
    useSettingsStore.getState().set("redoPreroll", 0);
    expect(useSettingsStore.getState().redoPreroll).toBe(0);
  });

  it("resetToDefaults restores the default pre-roll", () => {
    useSettingsStore.getState().set("redoPreroll", 3);
    useSettingsStore.getState().resetToDefaults();
    expect(useSettingsStore.getState().redoPreroll).toBe(1.5);
  });

  it("migration backfills a missing pre-roll to the default", async () => {
    const migrated = migrateSettings({ defaultZoom: 200 }, 5) as { redoPreroll: number };
    expect(migrated.redoPreroll).toBe(1.5);
  });

  it("migration preserves an explicitly set pre-roll", async () => {
    const migrated = migrateSettings({ redoPreroll: 0.25 }, 5) as { redoPreroll: number };
    expect(migrated.redoPreroll).toBe(0.25);
  });
});

describe("count-in setting", () => {
  beforeEach(() => {
    useSettingsStore.setState({ ...DEFAULTS });
  });

  it("defaults to 3 seconds", () => {
    expect(useSettingsStore.getState().syncCountIn).toBe(3);
  });

  it("migrates a blob from before the setting existed to 3 seconds", () => {
    const migrated = migrateSettings({ redoPreroll: 1.5 }, 8) as { syncCountIn: number };
    expect(migrated.syncCountIn).toBe(3);
  });

  it("keeps an explicit 0 (off) through migration", () => {
    const migrated = migrateSettings({ syncCountIn: 0 }, 8) as { syncCountIn: number };
    expect(migrated.syncCountIn).toBe(0);
  });
});
