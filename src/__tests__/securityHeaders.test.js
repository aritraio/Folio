import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function parseCloudflareHeaders(raw) {
  const map = new Map();
  let inWildcard = false;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      inWildcard = line.trim() === '/*';
      continue;
    }
    if (inWildcard) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
      }
    }
  }
  return map;
}

describe('security headers parity & self-hosted fonts (P1-8)', () => {
  it('keeps vercel.json and public/_headers identical for /* security headers', () => {
    const vercel = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
    const cfRaw = fs.readFileSync(path.resolve('public/_headers'), 'utf8');

    const vercelRule = vercel.headers.find((h) => h.source === '/(.*)');
    const vercelMap = new Map(vercelRule.headers.map((h) => [h.key, h.value]));
    const cfMap = parseCloudflareHeaders(cfRaw);

    const required = [
      'Content-Security-Policy',
      'Strict-Transport-Security',
      'Permissions-Policy',
      'Cross-Origin-Opener-Policy',
      'Cross-Origin-Resource-Policy',
      'X-Content-Type-Options',
      'Referrer-Policy',
      'X-Frame-Options',
    ];

    for (const key of required) {
      expect(vercelMap.get(key)).toBeTruthy();
      expect(cfMap.get(key)).toBe(vercelMap.get(key));
    }

    expect(vercelMap.get('Content-Security-Policy')).toContain("font-src 'self'");
    expect(vercelMap.get('Content-Security-Policy')).not.toContain('fonts.googleapis.com');
  });

  it('index.html has zero third-party Google Fonts requests', () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });
});
