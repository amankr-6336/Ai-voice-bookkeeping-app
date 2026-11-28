import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = resolve(process.cwd());

describe('PWA Manifest, Service Worker, and Install Assets', () => {
  it('provides a valid installable web app manifest and icon', () => {
    const manifestRaw = readFileSync(
      resolve(rootDir, 'public/manifest.webmanifest'),
      'utf8',
    );
    const manifest = JSON.parse(manifestRaw) as {
      name: string;
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string }>;
    };

    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

    const iconSvg = readFileSync(resolve(rootDir, 'public/icon.svg'), 'utf8');
    expect(iconSvg).toContain('<svg');
  });

  it('links manifest and registers service worker while bypassing Supabase API routes', () => {
    const html = readFileSync(resolve(rootDir, 'index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('<script src="/env-config.js"></script>');

    const sw = readFileSync(resolve(rootDir, 'public/sw.js'), 'utf8');
    expect(sw).toContain("url.pathname === '/env-config.js'");
    expect(sw).toContain("url.pathname.startsWith('/rest/')");
    expect(sw).toContain("url.pathname.startsWith('/auth/')");
    expect(sw).toContain("url.pathname.startsWith('/functions/')");

    const mainTsx = readFileSync(resolve(rootDir, 'src/main.tsx'), 'utf8');
    expect(mainTsx).toContain("serviceWorker.register('/sw.js')");

    const compose = readFileSync(resolve(rootDir, 'docker-compose.yml'), 'utf8');
    expect(compose).toContain('5173:80');
    expect(compose).toContain('VITE_SUPABASE_URL');
    expect(compose).toContain('VITE_SUPABASE_ANON_KEY');
    expect(compose).not.toContain('OPENAI_API_KEY');
    expect(compose).not.toContain('ANTHROPIC_API_KEY');
  });
});
