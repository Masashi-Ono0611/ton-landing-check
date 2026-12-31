import { original } from '../src/media.ts';
import { describe, expect, it } from 'vitest';
import { caption, copyOf, embed, speech, texts } from '../src/senses.ts';
const u = 'https://example.com/a', ascii = (s: string) => new TextEncoder().encode(s), says = (r: unknown) => ({ run: async () => r }), spent = { run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } };
const file = (bytes: Uint8Array, cut = false) => async () => ({ bytes, type: 'x/y', cut }), png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 5, 0, 0, 0, 4, 8, 2, 0, 0, 0, 0, 0, 0, 0]), wav = ascii('RIFF1234WAVEfmt data');
describe('/speech', () => {
  it('gives the text with times and leaves out what the model wrote into silence', async () => {
    const a = await speech({ audio: `Transcribe ${u}.wav` }, says({ text: 'x', transcription_info: { language: 'en', duration: 65 }, segments: [{ start: 0, end: 4, text: ' Hello there.', no_speech_prob: 0.01, avg_logprob: -0.2 }, { start: 61, end: 65, text: ' Thanks for watching!', no_speech_prob: 0.9, avg_logprob: -1.2 }] }), file(wav));
    expect(a).toMatchObject({ status: 'transcribed', transcript: 'Hello there.', language: 'en', word_count: 2 }); expect(a.answer).toContain('01:05');
    expect((await speech({ audio: u }, says({ text: 'Thank you.', segments: [{ start: 0, end: 1, text: 'Thank you.', no_speech_prob: 0.95, avg_logprob: -1 }] }), file(wav))).status).toBe('no_speech');
  });
  it('needs a sound file', async () => {
    expect((await speech({ audio: 'Transcribe my meeting' }, says({}), file(wav))).status).toBe('no_audio'); expect((await speech({ audio: u }, says({}), file(ascii('<!doctype html><html>')))).status).toBe('no_audio');
    expect(await speech({ audio: u }, says({ text: '', segments: [] }), file(wav, true))).toMatchObject({ status: 'no_speech_in_first_part' });
    expect((await speech({ audio: u }, spent, file(wav))).status).toBe('not_checked');
  });
});
describe('/caption', () => {
  it('describes the file and refuses to guess', async () => {
    expect(await caption({ image: `Alt text for ${u}.png` }, says({ response: '{"alt":"A red square","caption":"A red square on white.","subjects":["square"],"words":"STOP","unsure":"none"}' }), file(png))).toMatchObject({ status: 'described', alt_text: 'A red square', text_in_image: 'STOP', size: '5x4' });
    expect((await caption({ image: 'a photo of a dog on a beach' }, says({}), file(png))).status).toBe('no_image'); expect((await caption({ image: u }, says({}), file(wav))).status).toBe('no_image'); expect((await caption({ image: u }, says({}), file(png, true))).status).toBe('no_image');
    await expect(caption({ image: u }, says({ response: 'a square' }), file(png))).rejects.toThrow('no JSON');
  });
});
describe('/embed', () => {
  it('knows the smaller copy of a large picture', () => {
    const small = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour.jpg/1280px-Tour.jpg';
    expect(copyOf('https://upload.wikimedia.org/wikipedia/commons/a/a8/Tour.jpg')).toBe(small); expect(copyOf('https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour.jpg/4000px-Tour.jpg?x=1')).toBe(small);
    expect(copyOf('https://commons.wikimedia.org/wiki/File:Tour.jpg')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Tour.jpg?width=1280');
    expect(copyOf('https://images-assets.nasa.gov/image/PIA1/PIA1~orig.png')).toBe('https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg'); expect(copyOf('https://example.com/a.jpg')).toBeNull();
  });
  it('finds the text in the request', () => {
    expect(texts('Generate an embedding for: "The quick brown fox"')).toEqual(['The quick brown fox']); expect(texts('Embed "a" and "b"')).toEqual(['a', 'b']); expect(texts('Embed these ["x","y"]')).toEqual(['x', 'y']);
    expect(texts('Create a vector embedding for this text: Cats sleep a lot')).toEqual(['Cats sleep a lot']); expect(texts('Embeddings for ["cat","dog"]')).toEqual(['cat', 'dog']); expect(texts('The array ["a"] is valid')).toEqual(['The array ["a"] is valid']); expect(texts('The cat said "hi" to me')).toEqual(['The cat said "hi" to me']);
  });
  it('scales each vector to length 1', async () => {
    const v = Array.from({ length: 1024 }, () => 2), a = await embed({ text: 'Embed "a" and "b"' }, says({ data: [v, v] })); expect(a).toMatchObject({ dimensions: 1024, count: 2, similarity_to_first: [1] }); expect((a.embedding as number[])[0]).toBeCloseTo(1 / 32, 5);
    await expect(embed({ text: 'x' }, says({ data: [[1, 2]] }))).rejects.toThrow('no usable vectors'); await expect(embed({ text: 'x' }, says({ data: [Array.from({ length: 1024 }, () => 0)] }))).rejects.toThrow('no usable vectors');
    let asked = ''; await caption({ image: 'Describe (https://example.com/photo(1).png)' }, says({}), async (x) => { asked = x; return { problem: 'x' }; }); expect(asked).toBe('https://example.com/photo(1).png');
    await caption({ image: '**[photo](https://example.com/a.png)**' }, says({}), async (x) => { asked = x; return { problem: 'x' }; }); expect(asked).toBe('https://example.com/a.png');
  });
});
describe('a page about a file', () => { it('leads to the file', () => { expect(original('https://commons.wikimedia.org/wiki/File:A_(b).jpg')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/A_(b).jpg'); expect(original('https://example.com/wiki/File:A.jpg')).toBe('https://example.com/wiki/File:A.jpg'); }); });
