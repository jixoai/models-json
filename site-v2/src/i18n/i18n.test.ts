import { describe, expect, it } from "vitest";
import { LOCALE_CODES, LOCALES, isLocaleCode, localeMeta, resolveMessage, translate } from "./index";

describe("i18n catalogs and runtime", () => {
  it("ships the twelve launch locales with Arabic RTL metadata", () => {
    expect(LOCALE_CODES).toEqual([
      "en",
      "zh-CN",
      "zh-TW",
      "ja",
      "ko",
      "fr",
      "de",
      "ru",
      "es",
      "ar",
      "pt-BR",
      "it",
    ]);
    expect(LOCALES).toHaveLength(12);
    expect(localeMeta("ar").dir).toBe("rtl");
    expect(LOCALES.filter((locale) => locale.dir === "rtl")).toHaveLength(1);
    expect(LOCALES.every((locale) => locale.nativeName && locale.englishName && locale.reviewStatus)).toBe(true);
    expect(isLocaleCode("ja")).toBe(true);
    expect(isLocaleCode("xx")).toBe(false);
  });

  it("keeps every locale key-complete with matching interpolation placeholders", () => {
    const en = JSON.parse(JSON.stringify(resolveMessage("en", "home.lead")));
    expect(en).toContain("{models}");
    for (const code of LOCALE_CODES) {
      const keys = [
        "nav.models",
        "home.hero",
        "home.lead",
        "model.pricing",
        "model.timeTierNote",
        "calc.totalPerTurn",
        "icons.title",
        "search.title",
      ];
      for (const key of keys) {
        expect(resolveMessage(code, key), code + " " + key).toBeDefined();
      }
      const lead = translate(code, "home.lead", { models: "1", providers: "2" });
      expect(lead).toContain("1");
      expect(lead).toContain("2");
    }
  });

  it("interpolates and falls back to English for unknown keys", () => {
    expect(translate("en", "browse.page", { page: 2, totalPages: 5 })).toBe("Page 2 of 5");
    expect(translate("de", "browse.page", { page: 2, totalPages: 5 })).toContain("2");
    expect(translate("ja", "missing.key")).toBe("missing.key");
  });

  it("selects plural categories with Intl.PluralRules", () => {
    expect(translate("en", "search.foundCount", { count: 1 })).toContain("1");
    expect(translate("en", "search.foundCount", { count: 5 })).toContain("5");
    const ru1 = translate("ru", "search.foundCount", { count: 1 });
    const ru2 = translate("ru", "search.foundCount", { count: 2 });
    const ru5 = translate("ru", "search.foundCount", { count: 5 });
    expect(ru1).not.toBe(ru5);
    expect(ru2).not.toBe(ru5);
    const ar0 = translate("ar", "search.foundCount", { count: 0 });
    const ar2 = translate("ar", "search.foundCount", { count: 2 });
    const ar5 = translate("ar", "search.foundCount", { count: 5 });
    expect(ar0).not.toBe(ar2);
    expect(ar2).not.toBe(ar5);
    const ja1 = translate("ja", "icons.selected", { count: 1, bytes: 100 });
    const ja5 = translate("ja", "icons.selected", { count: 5, bytes: 500 });
    expect(ja1).toContain("1");
    expect(ja5).toContain("5");
  });
});
