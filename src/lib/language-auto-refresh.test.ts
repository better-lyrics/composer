import { lineEditCommand } from "@braccato/insync/commands/line-edits";
import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useProjectStore } from "@/stores/project";
import { fieldUpdates } from "@/test/field-updates";
import {
  createRefresher,
  disposeRefreshers,
  gate,
  lineById,
  romanizedWords,
  timedLine,
} from "@/test/generated-language-lines";
import { stubGoogleLanguageFetch } from "@/test/google-language-fetch";
import { legacyLanguages, legacyLine } from "@/test/legacy-languages";

// -- Setup --------------------------------------------------------------------

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  disposeRefreshers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// -- Tests --------------------------------------------------------------------

describe("createLanguageAutoRefresh", () => {
  it("regenerates a generated transliteration and translation after the lyrics change", async () => {
    stubGoogleLanguageFetch({
      detectedLanguage: "ru",
      romanizations: { "Здравствуй мой друг": "Zdravstvuy moy drug" },
      translations: { "Здравствуй мой друг": "Hello my friend" },
    });
    useProjectStore.setState({
      lines: [timedLine("a", ["Здравствуй", "мой", "друг"], ["Privet", "moy", "drug"], "Привет мой друг")],
    });

    await createRefresher().refreshNow();

    const line = lineById("a");
    expect(line.languages?.transliteration?.main.text).toBe("Zdravstvuy  moy  drug");
    expect(line.languages?.transliteration?.sourceFingerprint).toBe(
      languageSourceFingerprint(DEFAULT_SPLIT_CHARACTER, lineText(line, DEFAULT_SPLIT_CHARACTER)),
    );
    expect(line.languages?.translations?.en.main.text).toBe("Hello my friend");
    expect(romanizedWords("a")).toEqual(["Zdravstvuy", "moy", "drug"]);
  });

  it("requests only the lines whose generated tracks are out of date", async () => {
    const requests = stubGoogleLanguageFetch({
      detectedLanguage: "ru",
      romanizations: { "Где же ты": "Gde zhe ty" },
      translations: { "Где же ты": "Where are you" },
    });
    const fresh = timedLine("fresh", ["Спокойной", "ночи"], ["Spokoynoy", "nochi"]);
    useProjectStore.setState({ lines: [fresh, timedLine("stale", ["Где", "же", "ты"], ["Gde", "ty"], "Где ты")] });

    await createRefresher().refreshNow();

    expect(requests.map((request) => request.text)).toEqual(["Где же ты", "Где же ты"]);
    expect(lineById("fresh")).toBe(fresh);
    expect(romanizedWords("stale")).toEqual(["Gde", "zhe", "ty"]);
  });

  describe("edge cases", () => {
    it("sends nothing when every generated track matches its line", async () => {
      const requests = stubGoogleLanguageFetch({ detectedLanguage: "ru", romanizations: {}, translations: {} });
      const line = timedLine("a", ["Белый", "снег"], ["Belyy", "sneg"]);
      useProjectStore.setState({ lines: [line] });

      await createRefresher().refreshNow();

      expect(requests).toEqual([]);
      expect(lineById("a")).toBe(line);
    });

    it("never overwrites a transliteration the user wrote", async () => {
      const requests = stubGoogleLanguageFetch({ detectedLanguage: "ru", romanizations: {}, translations: {} });
      const stale = timedLine("a", ["Тёмная", "ночь"], ["Svetlaya", "noch"], "Светлая ночь");
      const track = stale.languages?.transliteration;
      const line: LyricLine = {
        ...stale,
        languages: { transliteration: track && { ...track, origin: "manual" }, translations: {} },
      };
      useProjectStore.setState({ lines: [line] });

      await createRefresher().refreshNow();

      expect(requests).toEqual([]);
      expect(lineById("a")).toBe(line);
    });

    it("leaves the tracks alone when Google fails", async () => {
      stubGoogleLanguageFetch({ detectedLanguage: "ru", romanizations: {}, translations: {} });
      const line = timedLine("a", ["Холодный", "ветер"], ["Tyoplyy", "veter"], "Тёплый ветер");
      useProjectStore.setState({ lines: [line] });

      await createRefresher().refreshNow();

      expect(lineById("a")).toBe(line);
    });

    it("drops a result when the line text changed during the request", async () => {
      const answer = gate();
      const requests = stubGoogleLanguageFetch(
        {
          detectedLanguage: "ru",
          romanizations: { "Летний дождь": "Letniy dozhd" },
          translations: { "Летний дождь": "Summer rain" },
        },
        answer.opened,
      );
      useProjectStore.setState({ lines: [timedLine("a", ["Летний", "дождь"], ["Zimniy", "dozhd"], "Зимний дождь")] });

      const refreshing = createRefresher().refreshNow();
      await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));
      useProjectStore.getState().commit(
        lineEditCommand(
          { command: "edit lines", args: [] },
          () => fieldUpdates([{ id: "a", updates: { text: "Летний ливень" } }]),
          {
            copiesSharedTiming: false,
          },
        ),
        "pending",
      );
      answer.open();
      await refreshing;

      expect(lineById("a").languages?.transliteration?.main.text).toBe("Zimniy  dozhd");
    });

    it("drops a result when another project opened during the request", async () => {
      const answer = gate();
      const requests = stubGoogleLanguageFetch(
        {
          detectedLanguage: "ru",
          romanizations: { "Новый день": "Novyy den" },
          translations: { "Новый день": "New day" },
        },
        answer.opened,
      );
      useProjectStore.setState({ lines: [timedLine("a", ["Новый", "день"], ["Staryy", "den"], "Старый день")] });

      const refreshing = createRefresher().refreshNow();
      await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));
      useProjectStore.getState().startProjectSession();
      answer.open();
      await refreshing;

      expect(lineById("a").languages?.transliteration?.main.text).toBe("Staryy  den");
    });

    it("writes nothing after dispose", async () => {
      const answer = gate();
      const requests = stubGoogleLanguageFetch(
        {
          detectedLanguage: "ru",
          romanizations: { "Морской берег": "Morskoy bereg" },
          translations: { "Морской берег": "Sea shore" },
        },
        answer.opened,
      );
      useProjectStore.setState({ lines: [timedLine("a", ["Морской", "берег"], ["Rechnoy", "bereg"], "Речной берег")] });
      const refresher = createRefresher();

      const refreshing = refresher.refreshNow();
      await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));
      refresher.dispose();
      answer.open();
      await refreshing;

      expect(lineById("a").languages?.transliteration?.main.text).toBe("Rechnoy  bereg");
    });
  });

  describe("scheduling", () => {
    it("waits for the lyrics to settle before it asks Google", async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const requests = stubGoogleLanguageFetch({
        detectedLanguage: "ru",
        romanizations: { "Ясное небо": "Yasnoye nebo" },
        translations: { "Ясное небо": "Clear sky" },
      });
      useProjectStore.setState({ lines: [timedLine("a", ["Ясное", "небо"], ["Seroye", "nebo"], "Серое небо")] });
      const refresher = createRefresher();

      refresher.schedule();
      await vi.advanceTimersByTimeAsync(600);
      refresher.schedule();
      await vi.advanceTimersByTimeAsync(999);
      expect(requests).toEqual([]);

      await vi.advanceTimersByTimeAsync(1);
      await vi.waitFor(() => expect(lineById("a").languages?.transliteration?.main.text).toBe("Yasnoye  nebo"));
    });
  });

  describe("regressions", () => {
    it("regression: settles when Google returns the line unchanged instead of a translation", async () => {
      stubGoogleLanguageFetch({
        detectedLanguage: "en",
        romanizations: {},
        translations: { "Okay baby": "Okay baby" },
      });
      const line = timedLine("a", ["Okay", "baby"], ["Okey", "detka"], "Окей детка");
      useProjectStore.setState({ lines: [{ ...line, languages: { translations: line.languages?.translations } }] });
      const refresher = createRefresher();

      await refresher.refreshNow();
      const settled = lineById("a");
      await refresher.refreshNow();

      // Untranslatable text has no translation, so the old one is removed (#309).
      expect(settled.languages?.translations?.en).toBeUndefined();
      expect(lineById("a")).toBe(settled);
    });

    it("regression: never brings back a track the user removed from a line", async () => {
      stubGoogleLanguageFetch({
        detectedLanguage: "ru",
        romanizations: { "Снова дома": "Snova doma" },
        translations: { "Снова дома": "Home again", "Опять одна": "Alone again" },
      });
      const removedTranslation = timedLine("b", ["Снова", "дома"], ["Opyat", "doma"], "Опять дома");
      const removedTransliteration = timedLine("c", ["Опять", "одна"], ["Opyat", "odin"], "Опять один");
      useProjectStore.setState({
        lines: [
          { ...removedTranslation, languages: { ...removedTranslation.languages, translations: {} } },
          { ...removedTransliteration, languages: { translations: removedTransliteration.languages?.translations } },
        ],
      });

      await createRefresher().refreshNow();

      expect(lineById("b").languages?.transliteration?.main.text).toBe("Snova  doma");
      expect(lineById("b").languages?.translations?.en).toBeUndefined();
      expect(lineById("c").languages?.translations?.en.main.text).toBe("Alone again");
      expect(lineById("c").languages?.transliteration).toBeUndefined();
    });

    it("regression: #283 a lyrics edit outside Languages refreshes the word transliteration", async () => {
      stubGoogleLanguageFetch({
        detectedLanguage: "ru",
        romanizations: { "Здравствуй, мир": "Zdravstvuy, mir" },
        translations: { "Здравствуй, мир": "Hello, world" },
      });
      useProjectStore.setState({ lines: [timedLine("a", ["Привет,", "мир"], ["Privet,", "mir"])] });
      const edited = legacyLine({
        ...fieldsOfLine(lineById("a"), DEFAULT_SPLIT_CHARACTER),
        text: "Здравствуй, мир",
        words: [
          { id: "w1", text: "Здравствуй,", sep: " ", begin: 1, end: 2, transliteration: "Privet,", joinsNext: false },
          { id: "w2", text: "мир", sep: "", begin: 2, end: 3, transliteration: "mir", joinsNext: false },
        ],
        ...legacyLanguages(lineById("a").languages),
      });
      useProjectStore.getState().commit(
        lineEditCommand(
          { command: "edit lines", args: [] },
          () => [{ id: "a", updates: { tracks: edited.tracks, languages: edited.languages } }],
          { copiesSharedTiming: false },
        ),
        "pending",
      );

      await createRefresher().refreshNow();

      expect(romanizedWords("a")).toEqual(["Zdravstvuy,", "mir"]);
    });
  });
});
