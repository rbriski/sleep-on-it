type Timing = { when: string; zone?: string };

const zones: Record<string, string> = {
  eastern: "E",
  central: "C",
  mountain: "M",
  pacific: "P",
  alaska: "AK",
  hawaii: "H",
};
function shortZone(zone: string) {
  const [region, kind] = zone.toLowerCase().split(/\s+/);
  if (!zones[region]) return zone.toUpperCase();
  if (region === "hawaii") return "HST";
  return `${zones[region] + (kind === "standard" ? "S" : kind === "daylight" ? "D" : "")}T`;
}

/** Only accept a zone printed right beside this clock time in a cited passage.
 * A model's suggested label, a state abbreviation or a different event is insufficient. */
export function zoneFrom(when: string, passages: string[]) {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(when)) return;
  const read =
    /\b(\d{1,2})(?::(\d\d))?\s*([ap]\.?\s*m\.?)?\s*[,([]?\s*((?:eastern|central|mountain|pacific|alaska|hawaii)\s+(?:(?:standard|daylight)\s+)?time|(?:[ecmp]|ak)[sd]?t|hst|utc|gmt)\b/gi;
  const found = new Set<string>();
  for (const quote of passages) {
    for (const [, hour, minute, half, zone] of quote.matchAll(read)) {
      if (!half && !minute) continue;
      if (zone.length <= 4 && zone !== zone.toUpperCase()) continue;
      const h = half ? (Number(hour) % 12) + (/p/i.test(half) ? 12 : 0) : Number(hour);
      if (h === Number(when.slice(11, 13)) && (minute ?? "00") === when.slice(14))
        found.add(shortZone(zone));
    }
  }
  if (found.size === 1) return [...found][0];
}

const clock = (timeZone: string) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
const west = clock("America/Los_Angeles");
export const pacific = (at: number) => west.format(at);
const local: Record<string, Intl.DateTimeFormat> = {
  ET: clock("America/New_York"),
  CT: clock("America/Chicago"),
  MT: clock("America/Denver"),
  PT: west,
  AKT: clock("America/Anchorage"),
};
const hoursWest: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  EDT: 4,
  EST: 5,
  CDT: 5,
  CST: 6,
  MDT: 6,
  MST: 7,
  PDT: 7,
  PST: 8,
  AKDT: 8,
  AKST: 9,
  HST: 10,
};

/** A sortable Pacific clock key for the local scheduler. Display the source
 * time unchanged. Unzoned events retain the existing scheduling convention. */
export function eventTime({ when, zone }: Timing) {
  if (!zone || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(when)) return when;
  const start = Date.parse(`${when.replace(" ", "T")}:00Z`);
  if (!Number.isFinite(start)) return when;
  if (Object.hasOwn(hoursWest, zone)) return pacific(start + hoursWest[zone] * 3600000);
  if (Object.hasOwn(local, zone)) {
    // Pick the earlier instant if the autumn clock repeats an hour.
    for (let offset = 4; offset <= 9; offset++) {
      const at = start + offset * 3600000;
      if (local[zone].format(at) === when) return pacific(at);
    }
  }
  return when;
}

export function timeSuffix({ when, zone }: Timing) {
  return /\d\d:\d\d$/.test(when) ? (zone ? ` ${zone}` : " · Verify time zone") : "";
}
