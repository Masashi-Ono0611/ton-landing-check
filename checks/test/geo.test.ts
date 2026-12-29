import { describe, expect, it } from 'vitest';
import { geo, row } from '../src/geo.ts';

const b36 = (n: bigint) => n.toString(36), v4 = (s: string) => s.split('.').reduce((a, x) => a * 256n + BigInt(x), 0n), here = 'GB\tEngland\tLondon\t51.514\t-0.091', none = 'ZZ\t\t\t0.000\t0.000';
const files: Record<string, string> = {
  'index.json': JSON.stringify({ month: '2026-12', c4: [b36(0n), b36(v4('81.0.0.0'))], c6: [b36(0n)], a4: [b36(v4('81.0.0.0'))], a6: [b36(0n)] }),
  'c4-0.txt': `${none}\n\n0 0`, 'c4-1.txt': `-\n${here}\n\n${b36(v4('81.0.0.0'))} 0\n${b36(v4('81.2.69.0'))} 1\n${b36(v4('81.2.70.0'))} 0`, 
  'a4-0.txt': `20712\tAndrews & Arnold Ltd.\n\n${b36(v4('81.0.0.0'))} 0`, 'c6-0.txt': `${here}\n\n0 0`, 'a6-0.txt': '1\tX\n\n0 0',
};
const file = async (n: string) => { const t = files[n]; if (t === undefined) throw new Error(n); return t; };

describe('/geo', () => {
  it('finds the range of an address, at both of its ends', async () => {
    for (const ip of ['81.2.69.0', '81.2.69.255', 'Where is 81.2.69.142 located?']) expect(await geo({ ip }, file), ip).toMatchObject({ status: 'located', country: 'United Kingdom', country_code: 'GB', city: 'London', latitude: 51.514, asn: 20712, isp: 'Andrews & Arnold Ltd.' });
    for (const ip of ['81.2.68.255', '81.2.70.0', '9.9.9.8']) expect(await geo({ ip }, file), ip).toMatchObject({ status: 'unknown', country: null });
    expect(await geo({ ip: '2a00::1' }, file)).toMatchObject({ status: 'located', city: 'London' }); expect((await geo({ ip: '2001:4860:4860:0:0:0:0:8888' }, file)).anycast_service).toBe('Google Public DNS'); expect(await row(file, 'c4', [b36(100n)], 5n)).toBeNull();
  });
  it('gives no place for a private address, and none for a text without one', async () => {
    for (const ip of ['ff02::1', '::']) expect(await geo({ ip }, file)).toMatchObject({ status: 'not_public' }); expect(await geo({ ip: '192.168.1.1' }, file)).toMatchObject({ status: 'not_public', country: null }); await expect(geo({ ip: 'my house' }, file)).rejects.toThrow('No IP address'); await expect(geo({ ip: '81.2.69.1 and 81.2.69.2' }, file)).rejects.toThrow('one at a time');
  });
});
