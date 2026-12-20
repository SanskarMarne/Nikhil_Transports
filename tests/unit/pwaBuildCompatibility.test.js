import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDir = process.cwd();

describe('PWA and GitHub Pages subdirectory compatibility', () => {
  it('uses strictly relative paths in manifest.webmanifest and index.html', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'manifest.webmanifest'), 'utf8')
    );
    expect(manifest.start_url.startsWith('./')).toBe(true);
    expect(manifest.scope).toBe('./');
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('./')).toBe(true);
      expect(fs.existsSync(path.join(rootDir, icon.src.replace(/^\.\//, '')))).toBe(true);
    }

    const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    expect(indexHtml).toContain('href="./manifest.webmanifest"');
    expect(indexHtml).toContain('href="./assets/icons/icon-192.png"');
    expect(indexHtml).not.toMatch(/(?:href|src)="\/(?!\/)/);
  });

  it('produces a GitHub Pages compatible dist/ build with .nojekyll and build-versioned SW cache', () => {
    const distDir = path.join(rootDir, 'dist');
    expect(fs.existsSync(path.join(distDir, '.nojekyll'))).toBe(true);
    expect(fs.existsSync(path.join(distDir, 'manifest.webmanifest'))).toBe(true);
    expect(fs.existsSync(path.join(distDir, 'service-worker.js'))).toBe(true);

    const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    expect(distHtml).toContain('href="./manifest.webmanifest"');
    expect(distHtml).toContain('href="./assets/icons/icon-192.png"');
    // Built Vite bundle links must use the configured /Nikhil_Transports/ repository subpath (never bare root /assets/)
    expect(distHtml).toContain('/Nikhil_Transports/assets/');
    expect(distHtml).not.toMatch(/(?:href|src)="\/(?!Nikhil_Transports\/|\/)/);

    const distSw = fs.readFileSync(path.join(distDir, 'service-worker.js'), 'utf8');
    const match = distSw.match(/self\.__PRECACHE_URLS__\s*=\s*(\[[\s\S]*?\]);/);
    expect(match).toBeTruthy();
    const urls = JSON.parse(match[1]);
    expect(urls.length).toBeGreaterThanOrEqual(7);
    for (const u of urls) {
      expect(u.startsWith('./')).toBe(true);
    }
    expect(urls.some((u) => u.includes('NotoSans_400Regular') && u.endsWith('.ttf'))).toBe(true);
    expect(urls.some((u) => u.includes('NotoSans_700Bold') && u.endsWith('.ttf'))).toBe(true);
    expect(urls.some((u) => u.includes('billPdfService') && u.endsWith('.js'))).toBe(true);
    expect(distSw).toMatch(/const CACHE_VERSION = 'v1\.0\.0-[a-z0-9]+';/);
  });
});
