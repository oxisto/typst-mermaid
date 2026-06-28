import chokidar from 'chokidar';
import { join, dirname, extname } from 'path';
import { compile } from './compile.js';

/**
 * Watch mode: compile on start, then re-run whenever .typ or .mmd files change.
 * Debounces rapid changes and serialises concurrent compile runs.
 */
export async function watch(inputFile, output, opts = {}) {
  const dir = dirname(inputFile) || '.';

  async function runCompile() {
    const start = Date.now();
    try {
      await compile(inputFile, output, opts);
      console.log(`compiled in ${Date.now() - start}ms`);
    } catch (err) {
      console.error('compile error:', err.message);
    }
  }

  // Initial compile
  await runCompile();

  const watcher = chokidar.watch([
    join(dir, '**/*.typ'),
    join(dir, '**/*.mmd'),
  ], {
    ignored: join(dir, '.mermaid-cache/**'),
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
  });

  console.log(`\nwatching ${dir} for changes... (Ctrl+C to stop)`);

  let pending = false;
  let queued = false;

  async function onChange(path) {
    if (extname(path) !== '.typ' && extname(path) !== '.mmd') return;

    if (pending) {
      queued = true;
      return;
    }

    pending = true;
    console.log(`\nchanged: ${path}`);
    await runCompile();
    pending = false;

    if (queued) {
      queued = false;
      await onChange(path);
    }
  }

  watcher.on('change', onChange);
  watcher.on('add', onChange);

  // Keep process alive
  await new Promise(() => {});
}
