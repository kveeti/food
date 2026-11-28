import { Temporal } from "@js-temporal/polyfill";

import { useI18n } from "../i18n/use-i18n.tsx";

export function useGoalDates() {
  const { locale, timeZone } = useI18n();
  const currentYear = Temporal.Now.plainDateISO(timeZone).year;

  function date(value: string, isYearRequired = false) {
    const plainDate = Temporal.PlainDate.from(value);
    return plainDate.toLocaleString(locale, {
      day: "numeric",
      month: "long",
      year:
        isYearRequired || plainDate.year !== currentYear
          ? "numeric"
          : undefined,
    });
  }

  function range(start: string, until: string | null) {
    if (until === null) return `${date(start)} onward`;
    const end = Temporal.PlainDate.from(until).subtract({ days: 1 }).toString();
    if (start === end) return date(start);
    const isCrossYear = start.slice(0, 4) !== end.slice(0, 4);
    return `${date(start, isCrossYear)} – ${date(end, isCrossYear)}`;
  }

  return { date, range };
}
