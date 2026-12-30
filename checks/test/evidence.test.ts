import { afterEach, describe, expect, it, vi } from 'vitest';
import { conclusion, evidence, topics } from '../src/evidence.ts';

const paper = (title: string, abstractText: string, types: string[], more: object = {}) => ({ title, abstractText, pubYear: '2023', citedByCount: 5, doi: `10.1/${title.length}`, pubTypeList: { pubType: types }, source: 'MED', id: '1', ...more });
const web = (papers: unknown[], arxiv = '') => vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => (String(u instanceof Request ? u.url : u).includes('arxiv.org') ? new Response(`<feed><opensearch:totalResults>1</opensearch:totalResults>${arxiv}</feed>`) : Response.json({ hitCount: papers.length, resultList: { result: papers } }))));
afterEach(() => vi.unstubAllGlobals());
describe('/evidence', () => {
  it('finds the subject', () => { expect(topics('Does intermittent fasting help with weight loss?')).toEqual(['intermittent', 'fasting', 'weight', 'loss']); expect(topics('Does remote work increase productivity?')).toEqual(['remote work', 'productivity']); expect(topics('Did hydroxychloroquine work for COVID-19?')).toEqual(['hydroxychloroquine', 'covid']); });
  it('reads the conclusion of an abstract', () => {
    expect(conclusion('<h4>Methods</h4>We asked 90 people.<h4>Conclusions</h4>Creatine helped memory in older adults in this trial.<h4>Funding</h4>None.')).toBe('Creatine helped memory in older adults in this trial.');
    expect(conclusion('We asked 90 people about it in a room. Values were p < 0.05 for all of the tests. In conclusion, creatine did not help memory at all.')).toBe('In conclusion, creatine did not help memory at all.'); expect(conclusion('We asked 90 people about it. We found improved memory in the pilot cohort. No effect overall.')).toContain('No effect overall.');
  });
  it('puts a review before a single study, leaves a retracted paper out, and needs every word of the subject', async () => {
    web([paper('Creatine and memory in mice', 'We show that creatine helped the memory of the mice in this study.', ['Journal Article'], { citedByCount: 900 }), paper('Creatine and memory: a meta-analysis', 'Conclusions: Creatine enhanced measures of memory in healthy people.', ['Meta-Analysis']), paper('Creatine cures memory loss', 'We show that creatine cures every loss of memory in all people.', ['Retracted Publication']), paper('Memory and walking', 'We show that walking is good for the memory of older people.', ['Systematic Review']), paper('Creatine and memory: protocol for a systematic review', 'We will look at creatine and memory in trials of all kinds.', ['Journal Article'])]);
    const a = await evidence({ question: 'Does creatine help memory?' }); expect(a).toMatchObject({ status: 'found', source_count: 2, retracted_left_out: 1 }); expect((a.studies as { kind: string }[]).map((s) => s.kind)).toEqual(['meta-analysis', 'single study']); expect(a.answer).toContain('"Creatine enhanced measures of memory in healthy people."');
  });
  it('reads arXiv, calls it a preprint, and says when there is nothing', async () => {
    web([], '<entry><id>http://arxiv.org/abs/2401.01234v2</id><published>2024-01-02T00:00:00Z</published><title>On the Hubble tension</title><summary>We study it. Our results show that the Hubble tension stays at five sigma.</summary></entry>'); const a = await evidence({ question: 'What causes the Hubble tension?' });
    expect(a).toMatchObject({ status: 'found', sources: ['https://arxiv.org/abs/2401.01234'] }); expect(a.answer).toContain('preprint, not checked by reviewers'); web([]); expect(await evidence({ question: 'qwzx blorfing' })).toMatchObject({ status: 'none_found' });
  });
  it('takes a silent register for no answer', async () => { vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 503 }))); await expect(evidence({ question: 'creatine memory' })).rejects.toThrow(); });
  it('keeps a vitamin and a joined word as one term', () => { expect(topics('Does high-dose vitamin D prevent fractures?')[0]).toBe('vitamin d'); expect(topics('Is self-consistency good for accuracy?')[0]).toBe('self consistency'); });
});
