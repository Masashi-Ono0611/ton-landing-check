import { describe, expect, it } from 'vitest';
import { ordinal, say, voice } from '../src/voice.ts';

const read = (question: string) => String(voice({ text: '', question }).spoken_text);
describe('/voice', () => {
  it('says numbers', () => { expect(say(1_000_021)).toBe('one million twenty-one'); expect(ordinal(12)).toBe('twelfth'); expect(ordinal(40)).toBe('fortieth'); });
  it('writes each sign as it is spoken', () => {
    expect(read('Convert to speech: "Dr. Lee lives at 42 Elm Dr. and pays $1,250.50 on 2026-12-30."')).toBe('Doctor Lee lives at forty-two Elm Drive and pays one thousand two hundred fifty dollars and fifty cents on December thirtieth, twenty twenty-six.');
    expect(read('Read aloud: It starts at 9:05 am, lasts 1/2 hour and covers 10-20 km.')).toBe('It starts at nine oh five A M, lasts one half hour and covers ten to twenty kilometers.');
    expect(read('Text to speech: Call 555-867-5309 or visit example.com, NASA said.')).toBe('Call five five five, eight six seven, five three zero nine or visit example dot com, NASA said.');
    expect(read('Read aloud: 2026-13-45 and 99/99/2026')).not.toContain('December');
  });
  it('does not lose or change a word', () => {
    expect(read(`Read aloud: $${'9'.repeat(309)}`)).toContain('nine nine'); expect(read('Read aloud: Call Dr. Lee at 5 Oak Dr. now, 1,2,3 go.')).toBe('Call Doctor Lee at five Oak Drive now, one,two,three go.'); expect(read('Read aloud: She said "hello" and left.')).toBe('She said "hello" and left.');
    expect(read('Read aloud: Visit https://example.org/pay/42.')).toBe('Visit example dot org slash pay slash forty-two.'); expect(read('Read aloud: 1-2.5 kg')).toBe('one to two point five kilograms');
  });
  it('names what an engine can say wrong, and keeps the SSML whole', () => {
    const a = voice({ text: 'The lead singer <b> will read on 03/04/2026 & go.', question: 'Slow female voice' });
    expect((a.two_readings as { word: string }[]).map((x) => x.word)).toEqual(['03/04/2026', 'lead', 'read']); expect(a.voice_profile).toBe('female voice, 125 words per minute'); expect(a.ssml).toContain('&lt;b&gt;'); expect(a.audio_url).toBeNull();
  });
  it('leaves other languages as they are', () => { expect(voice({ text: '', question: 'Synthesize speech: Hola, son 5 euros in Spanish' })).toMatchObject({ language: 'es-ES', spoken_text: 'Hola, son 5 euros' }); expect(voice({ text: '', question: '「3時です。」を読み上げて' })).toMatchObject({ language: 'ja-JP', spoken_text: '3時です。' }); expect(() => voice({ text: '', question: ' ' })).toThrow(); });
});
it('says the short words for time', () => { expect(read('Read aloud: Leaves in 14 min, back in 1 hr.')).toMatch(/fourteen minutes.*one hour/); });
