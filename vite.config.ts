import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Every build of the page gets a name of its own. It is written into the page's code (`__BUILD_ID__`)
 * and next to it as dist/build-id.json, which the server reads and tells every open page. A page whose
 * own name differs from the server's was opened before an update, and offers to refresh itself
 * (src/lib/appUpdate.ts). The development server has no build, so there the name is empty and nothing is compared.
 */
function buildId(): Plugin {
  let id = '';
  return {
    name: 'roya-build-id',
    config(_config, { command }) {
      if (command === 'build') id = process.env.BUILD_ID || `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
      return { define: { __BUILD_ID__: JSON.stringify(id) } };
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-id.json', source: `${JSON.stringify({ id })}\n` });
    },
  };
}

/**
 * The files pdf.js fetches by name while it draws a PDF (src/components/common/PdfViewer.tsx): character maps,
 * the standard fonts a PDF may leave out, and the JavaScript decoders of scanned pictures. Their folder carries
 * the version of pdf.js, because the server lets browsers keep files for a week.
 */
function pdfjsAssets(): Plugin {
  const root = path.resolve('node_modules/pdfjs-dist');
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
  const base = `pdfjs-${version}/`;
  const files = ['cmaps', 'standard_fonts', 'wasm'].flatMap((dir) =>
    readdirSync(path.join(root, dir))
      .filter((name) => dir !== 'wasm' || name.endsWith('_nowasm_fallback.js') || name.startsWith('LICENSE'))
      .map((name) => `${dir}/${name}`),
  );
  return {
    name: 'roya-pdfjs-assets',
    config: () => ({ define: { __PDFJS_ASSETS__: JSON.stringify(base) } }),
    configureServer(server) {
      server.middlewares.use(`/${base}`, (req, res, next) => {
        const file = files.find((f) => `/${f}` === req.url?.split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(readFileSync(path.join(root, file)));
      });
    },
    generateBundle() {
      for (const file of files) this.emitFile({ type: 'asset', fileName: base + file, source: readFileSync(path.join(root, file)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), buildId(), pdfjsAssets()],
  build: {
    chunkSizeWarningLimit: 700,
  },
});
