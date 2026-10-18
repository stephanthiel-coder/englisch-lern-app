/// <reference types="vitest" />
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Writes the list of built files into dist/sw.js so the whole app is cached for offline use. */
function precacheManifest(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precache-manifest',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    writeBundle(_opts, bundle) {
      const publicFiles = (readdirSync(resolve(__dirname, 'public'), { recursive: true }) as string[]).filter((f) => f.includes('.'));
      const files = [...Object.keys(bundle), ...publicFiles].filter((f) => !f.endsWith('.map') && f !== 'sw.js' && f !== 'index.html');
      const swPath = resolve(outDir, 'sw.js');
      const version = Date.now().toString(36);
      const sw = readFileSync(swPath, 'utf8');
      writeFileSync(swPath, `self.__PRECACHE__ = ${JSON.stringify(files.map((f) => './' + f))};\nself.__VERSION__ = '${version}';\n${sw}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
