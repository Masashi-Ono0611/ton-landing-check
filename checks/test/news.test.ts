import { afterEach, describe, expect, it, vi } from 'vitest';
import { account, bot, measure, says, told } from '../src/bots.ts';
import { credit, money, scores } from '../src/credit.ts';
import { forgetNews, headlines, keys, news, parse, pick, span } from '../src/news.ts';

const now = Date.UTC(2026, 11, 29, 12), DAY = 86_400_000;
afterEach(() => { vi.unstubAllGlobals(); forgetNews(); });
const TEXT = `{{Current events|year=2026}}
'''Armed conflicts and attacks'''
*[[Crisis]]
**[[Exampleland war|War]]
***Troops of [[Exampleland]] leave the [[city]] of Exampletown after two weeks. [https://a.example/1 (Reuters)] [https://a.example/2 (AP)]
'''Disasters and accidents'''
*Six [[cricket]] players are hurt in a road crash in Exampleshire. [https://a.example/3 (The Hindu)]
'''Sports'''
*[[Chess]]: Ana Example wins the world title in Madrid, Spain. [https://a.example/4 (BBC)]
`;
describe('/headlines and /news', () => {
  it('reads the list with its headings, stories and links', () => {
    const p = parse(TEXT, '2026-12-28'); expect(p).toHaveLength(3); expect(p[0]).toEqual({ day: '2026-12-28', category: 'Armed conflicts and attacks', story: 'War', text: 'Troops of Exampleland leave the city of Exampletown after two weeks.', url: 'https://a.example/1', paper: 'Reuters' });
    expect(pick(p, ['sports']).map((x) => x.url)).toEqual(['https://a.example/4']); expect(pick(p, ['openai', 'title'], ['openai'])).toEqual([]);
  });
  it('reads the topic and the days of a question', () => {
    expect(keys("Give me today's top headlines about the tech industry.")).toEqual(['tech']); expect(keys('crypto last 14 days')).toEqual(['crypto']);
    expect(() => span('2026-02-30', now, 3)).toThrow('calendar'); expect(span('Japan today', now, 21)).toMatchObject({ from: Date.UTC(2026, 11, 28), today: true });
    expect(span('news on 2026-12-01', now, 3)).toEqual({ from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 1), named: true }); expect(span('earthquake in November 2026', now, 3)).toMatchObject({ from: Date.UTC(2026, 10, 1), to: Date.UTC(2026, 10, 30) }); expect(span('tech', now, 3)).toMatchObject({ from: Date.UTC(2026, 11, 27), named: false });
  });
  it('gives each line its paper and link, and says when nothing fits', async () => {
    vi.stubGlobal('fetch', async (u: string) => { const t = new URL(String(u)).searchParams.get('titles'); return String(u).includes('wikipedia') ? Response.json(t ? { query: { pages: t.split('|').map((title) => (title.endsWith('December 28') ? { title, revisions: [{ slots: { main: { content: TEXT } } }] } : { title })) } } : {}) : Response.json({}); });
    expect(await headlines({ topic: 'world' }, now)).toMatchObject({ status: 'found', urls: expect.arrayContaining(['https://a.example/1', 'https://a.example/4']) });
    expect(await news({ query: 'Exampleland troops' }, now)).toMatchObject({ status: 'found', result_count: 1, sources: ['https://a.example/1'] }); expect(await news({ query: 'Zorbia merger' }, now)).toMatchObject({ status: 'none_found', result_count: 0 });
  });
});
describe('/bot', () => {
  it('finds the platform and the name', () => {
    expect(account('https://bsky.app/profile/nytimes.com')).toMatchObject({ place: 'bluesky', name: 'nytimes.com' }); expect(account('dang on Hacker News')).toMatchObject({ place: 'hacker-news', name: 'dang' });
    expect(account('@someone on X')).toMatchObject({ place: 'closed', name: 'someone' }); expect(says('This is not a bot account')).toBeNull(); expect(says('I am a bot. Beep.')).toBe('I am a bot'); expect(account('Is @handle a bot?')).toMatchObject({ place: null, name: 'handle' });
  });
  it('tells a clock from a person', () => {
    const f = { made: now - 900 * DAY, total: 100, followers: 5, follows: 5 }, clock = [...Array(100).keys()].map((i) => ({ at: now - i * 600_000, text: `Block ${i} was mined with a value`, link: true, reply: false }));
    const man = [...Array(60).keys()].map((i) => ({ at: now - i * 9 * 3_600_000 - ((i * 7919) % 5400) * 1000 - (((i * 9) % 24) > 14 ? 8 * 3_600_000 : 0), text: `thought ${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'qwertyuiop'[i % 10]}${'zxcvbnm'[i % 7]} about many things`, link: false, reply: i % 2 === 0 })), sum = (p: typeof man) => measure({ ...f, posts: p }, now).reduce((a, b) => a + b.points, 0);
    expect(sum(clock)).toBeGreaterThan(0.7); expect(sum(man)).toBeLessThan(0.25); expect(told('posts 400 times a day, every 3 minutes').reduce((a, b) => a + b.points, 0)).toBeGreaterThan(0.5);
  });
  it('does not judge an account that it cannot read', async () => { expect(await bot({ account: '@someone on X' }, now)).toMatchObject({ verdict: 'unknown', bot_score: null }); });
});
describe('/credit', () => {
  it('reads scores and money', () => {
    expect(scores('VantageScore 4.0 of 690')).toEqual([690]); expect(scores('FICO 8 score is 912')).toEqual([912]); expect(money('annual income $120000, monthly debt $3000')).toMatchObject({ income: 10_000, debt: 3000 }); expect(money('income 120k, debt 3000')).toMatchObject({ income: 120_000 }); expect(scores('a FICO score range of 300 to 850')).toEqual([]);
    expect(money('Income is $96k per year, mortgage $1,800, monthly debt payments $3,000')).toMatchObject({ income: 8000, housing: 1800, debt: 3000 });
  });
  it('finds an impossible score and a wrong ratio', () => {
    expect(credit({ question: 'Is a FICO score of 912 valid?' }, now)).toMatchObject({ valid: false, status: 'numbers_do_not_fit' }); expect(credit({ question: 'Canadian credit score of 880' }, now)).toMatchObject({ valid: true });
    expect(credit({ question: 'Monthly debts $2,400, gross income $6,000 a month. Is a DTI of 35% correct?' }, now)).toMatchObject({ debt_to_income_percent: 40, status: 'numbers_do_not_fit' }); expect(credit({ question: 'What are adverse factors?' }, now)).toMatchObject({ status: 'rules_only', valid: null });
  });
});
