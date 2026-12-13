import { BEST_PRACTICE_GROUPS } from "@/best-practices/groups";
import type { Rule } from "@/best-practices/model";
import { settingEntry } from "@/stores/settings-catalog";

// -- Functions ----------------------------------------------------------------

// The guide starts an aside with a link to its setting; in text, the setting's catalog label stands in for it.
function asideText(rule: Rule): string | null {
  const setting = rule.asideSetting && `The "${settingEntry(rule.asideSetting).label}" setting`;
  const text = [setting, rule.aside].filter(Boolean).join(" ");
  return text || null;
}

// -- Tool ---------------------------------------------------------------------

/** The rules the Lyric best practices guide shows, from the same registry, as text an agent can follow. */
function getBestPractices(): unknown {
  return {
    groups: BEST_PRACTICE_GROUPS.map((group) => ({
      id: group.id,
      label: group.label,
      rules: group.rules.map((rule) => {
        const aside = asideText(rule);
        return { id: rule.id, title: rule.title, body: rule.body, ...(aside ? { aside } : {}) };
      }),
    })),
  };
}

// -- Exports ------------------------------------------------------------------

export { getBestPractices };
