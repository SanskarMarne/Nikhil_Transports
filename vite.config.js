import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Ensures root PWA assets (manifest.webmanifest, service-worker.js, assets/icons/*)
 * stay at predictable root-relative paths in `dist/` and injects the built precache
 * manifest into `dist/service-worker.js`.
 */
function pwaPrecacheManifestPlugin() {
  return {
    name: 'nikhil-pwa-precache-manifest',
    generateBundle(_options, bundle) {
      // Remove duplicate hashed manifest/icon copies emitted by Vite so root paths are canonical.
      for (const fileName of Object.keys(bundle)) {
        if (fileName.endsWith('.webmanifest') || /assets\/icon-192-.*\.png$/.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
    closeBundle() {
      const rootDir = process.cwd();
      const distDir = path.resolve(rootDir, 'dist');
      const distIndexPath = path.join(distDir, 'index.html');

      if (fs.existsSync(distIndexPath)) {
        let html = fs.readFileSync(distIndexPath, 'utf8');
        html = html
          .replace(/(?:href|src)="(\.?\/?(?:Nikhil_Transports\/)?assets\/manifest-[^"]+\.webmanifest)"/g, 'href="./manifest.webmanifest"')
          .replace(/href="(\.?\/?(?:Nikhil_Transports\/)?assets\/icon-192-[^"]+\.png)"/g, 'href="./assets/icons/icon-192.png"');
        fs.writeFileSync(distIndexPath, html, 'utf8');
      }

      const filesToCopy = [
        'manifest.webmanifest',
        'service-worker.js',
        'assets/icons/icon-192.png',
        'assets/icons/icon-512.png',
        'assets/icons/icon-maskable-512.png'
      ];

      for (const relPath of filesToCopy) {
        const src = path.join(rootDir, relPath);
        const dest = path.join(distDir, relPath);
        if (fs.existsSync(src)) {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest);
        }
      }

      // Create .nojekyll for GitHub Pages compatibility
      fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

      const swDistPath = path.join(distDir, 'service-worker.js');
      if (!fs.existsSync(swDistPath)) {
        return;
      }

      const urls = ['./', './index.html', './manifest.webmanifest'];
      function walk(currentDir) {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            walk(fullPath);
          } else {
            const rel = './' + path.relative(distDir, fullPath).replace(/\\/g, '/');
            if (
              rel !== './service-worker.js' &&
              rel !== './index.html' &&
              rel !== './manifest.webmanifest' &&
              rel !== './.nojekyll'
            ) {
              urls.push(rel);
            }
          }
        }
      }

      walk(distDir);
      const uniqueUrls = Array.from(new Set(urls));
      const buildStamp = Date.now().toString(36);
      let swContent = fs.readFileSync(swDistPath, 'utf8');
      swContent = swContent
        .replace(
          "const CACHE_VERSION = 'v1.0.0';",
          `const CACHE_VERSION = 'v1.0.0-${buildStamp}';`
        )
        .replace(
          'self.__PRECACHE_URLS__ = [];',
          `self.__PRECACHE_URLS__ = ${JSON.stringify(uniqueUrls, null, 2)};`
        );
      fs.writeFileSync(swDistPath, swContent, 'utf8');
    }
  };
}

export default defineConfig({
  base: '/Nikhil_Transports/',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  plugins: [pwaPrecacheManifestPlugin()]
});
