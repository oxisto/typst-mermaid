/**
 * Bundles js/entry.js → js/dist/bundle.js
 *
 * The output is a self-executing IIFE (Immediately Invoked Function Expression)
 * that runs in any plain JS engine (Node, Boa, QuickJS) without a module
 * loader. When evaluated it installs the DOM shim, patches DOMPurify, and
 * exposes `globalThis.renderMermaid(code, config?) → Promise<string>`.
 *
 * Usage:
 *   node js/build.mjs           # default: minified release build
 *   node js/build.mjs --dev     # unminified, with source-map, for debugging
 */

import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dev = process.argv.includes('--dev');

await mkdir(path.join(__dirname, 'dist'), { recursive: true });

const result = await build({
  entryPoints: [path.join(__dirname, 'entry.js')],
  bundle: true,
  format: 'iife',
  // No global-name: we install exports directly on globalThis inside entry.js
  platform: 'browser',
  target: ['es2020'],
  outfile: path.join(__dirname, 'dist', 'bundle.js'),
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  treeShaking: true,
  // Let esbuild know there's no Node.js built-ins (we shim everything)
  conditions: ['browser'],
  define: {
    // Silence process.env checks inside mermaid/d3
    'process.env.NODE_ENV': '"production"',
  },
  // Suppress noise from mermaid's optional peer deps
  logLevel: 'warning',
  // Inject a minimal console before any module code runs.
  // Boa (and other headless JS engines) have no built-in console.
  banner: {
    js: [
      '(function(){',
      '  var _noop = function(){};',
      '  if(typeof console==="undefined"){',
      '    globalThis.console={log:_noop,warn:_noop,error:_noop,info:_noop,debug:_noop,',
      '      group:_noop,groupEnd:_noop,groupCollapsed:_noop,time:_noop,timeEnd:_noop};',
      '  }',
      '})();',
    ].join('\n'),
  },
});

if (result.errors.length) {
  console.error('Build failed:', result.errors);
  process.exit(1);
}

console.log(`Bundle written to js/dist/bundle.js (${dev ? 'dev' : 'minified'})`);
