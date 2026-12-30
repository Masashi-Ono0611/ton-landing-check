import { plain } from './get.ts';
import NATIONS from './nations.json' with { type: 'json' };

/** Results from two public domain collections, one file for each team. They fill the gaps of the season pages of Wikipedia. */
export type Match = { day: string; home: string; away: string; hs: number; as: number; shootout: string; cup: string; place: string; neutral: boolean };
export type Files = (name: string) => Promise<string | null>;
export const keyOf = (name: string) => plain(name).replace(/ /g, '-');
export const parse = (file: string): Match[] => file.split('\n').filter(Boolean).map((l) => { const c = l.split('\t'); return { day: c[0]!, home: c[1]!, away: c[2]!, hs: Number(c[3]), as: Number(c[4]), shootout: c[5] ?? '', cup: c[6] ?? '', place: c[7] ?? '', neutral: c[8] === 'neutral' }; });

const ALSO: Record<string, string> = { usa: 'United States', usmnt: 'United States', 'united states of america': 'United States', uae: 'United Arab Emirates', holland: 'Netherlands', turkiye: 'Turkey', czechia: 'Czech Republic', 'cote d ivoire': 'Ivory Coast', 'korea republic': 'South Korea', 'korea dpr': 'North Korea', 'cabo verde': 'Cape Verde', bosnia: 'Bosnia and Herzegovina', macedonia: 'North Macedonia', ireland: 'Republic of Ireland', swaziland: 'Eswatini', 'congo dr': 'DR Congo', 'democratic republic of the congo': 'DR Congo', 'china pr': 'China', 'ir iran': 'Iran', 'el tri': 'Mexico', 'west germany': 'Germany' };
/** These words name another sport or another team of the same country. */
const OTHER = /\b(?:women'?s?|ladies|girls|U[-\s]?(?:1[5-9]|2[0-3])|under[-\s]?(?:1[5-9]|2[0-3])|youth|olympics?|cricket|T20I?|ODI|test match|wickets?|innings|rugby|six nations|basketball|FIBA|hockey|handball|volleyball|baseball|softball|tennis|davis cup|futsal|beach|war|military|troops|tariffs?|treaty|ceasefire|economy|GDP)\b/i;
export const nationsIn = (text: string): string[] => {
  if (OTHER.test(text)) return [];
  const t = ` ${plain(text)} `, hit = [...(NATIONS as string[]).map((n) => [plain(n), n] as const), ...Object.entries(ALSO)].flatMap(([w, n]) => { const at = t.indexOf(` ${w} `); return at < 0 ? [] : [{ n, at, len: w.length }]; });
  return [...new Set(hit.filter((h) => !hit.some((o) => o !== h && o.len > h.len && o.at <= h.at && o.at + o.len >= h.at + h.len)).sort((a, b) => a.at - b.at).map((h) => h.n))];
};
const CUPS: [RegExp, RegExp][] = [[/\bworld cup\b/i, /world cup/i], [/\bcopa am[eé]rica\b/i, /copa am[eé]rica/i], [/\b(?:euros?|european championship)\b/i, /uefa euro\b/i], [/\bnations league\b/i, /nations league/i], [/\bgold cup\b/i, /gold cup/i], [/\basian cup\b/i, /asian cup/i], [/\b(?:african? cup of nations|afcon)\b/i, /african cup of nations/i], [/\bfriendly\b/i, /friendly/i], [/\bchampions league\b/i, /champions league/i],
  [/\b(?:2\.?|2nd|second|zweite)\s*bundesliga\b/i, /2\. bundesliga/i], [/(?<!austrian )\bbundesliga\b(?! \(austria)/i, /deutsche bundesliga/i], [/\b(?:english premier league|epl)\b|(?<!\b(?:scottish|russian|ukrainian|egyptian|welsh|irish|israeli|kazakhstan|belarusian|indian|women'?s) )\bpremier league\b/i, /english premier league/i], [/\b(?:efl|english) championship\b/i, /english championship/i], [/\bla ?liga\b(?! ?2\b)/i, /primera divisi/i], [/\bserie a\b(?! (?:femminile|women))/i, /serie a/i], [/\bligue 1\b/i, /ligue 1/i], [/\beredivisie\b/i, /eredivisie/i]];
/** Only the games of the competition that the question names. A qualifier is not a game of the cup itself. */
/** "Home goals first" says that the first team of the question played at home. */
export const HOME_FIRST = /\bhome(?:[- ](?:goals?|teams?|sides?|scores?))? (?:is |are |comes? |listed |given )?first\b/i;
export function ofCup(all: Match[], text: string): Match[] {
  const c = CUPS.find(([q]) => q.test(text)), q = /\bqualif/i.test(text); return !c && !q ? all : all.filter((m) => (!c || c[1].test(m.cup)) && q === /qualif/i.test(m.cup));
}
/** The games of these two teams, the newest first. */
export async function between(files: Files, keys: [string, string], is: [(name: string) => boolean, (name: string) => boolean]): Promise<Match[]> {
  const file = await files(`games/${keys[0]}.txt`) ?? await files(`games/${keys[1]}.txt`); if (!file) return [];
  return parse(file).filter((m) => (is[0](m.home) && is[1](m.away)) || (is[1](m.home) && is[0](m.away))).sort((a, b) => b.day.localeCompare(a.day));
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** A full date of any century, "18 June 1997" or "June 18, 1997", or a month with its year. The dates of the news start in 2000. */
export function dated(text: string): { from: string; to: string } | null {
  const M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?', Y = '(1[89]\\d\\d|20\\d\\d)', i = new RegExp(`\\b${Y}-(\\d\\d)-(\\d\\d)\\b`).exec(text), a = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M},?\\s+${Y}\\b`, 'i').exec(text), b = new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+${Y}\\b`, 'i').exec(text), c = new RegExp(`\\b${M}\\s+${Y}\\b`, 'i').exec(text);
  const no = (m: string) => MONTHS.findIndex((x) => x.startsWith(m.slice(0, 3).toLowerCase())) + 1, day = (y: string, m: number, d: string) => { const s = `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`, t = Date.parse(`${s}T00:00:00Z`); return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : { from: s, to: s }; };
  if (i) return day(i[1]!, Number(i[2]), i[3]!); if (a) return day(a[3]!, no(a[2]!), a[1]!); if (b) return day(b[3]!, no(b[1]!), b[2]!);
  return c ? { from: `${c[2]}-${String(no(c[1]!)).padStart(2, '0')}-01`, to: `${c[2]}-${String(no(c[1]!)).padStart(2, '0')}-31` } : null;
}
