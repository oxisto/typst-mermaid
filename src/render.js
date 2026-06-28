import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Resolve mmdc binary: prefer local node_modules, fall back to PATH */
function getMmdcPath() {
  const local = resolve(__dirname, '..', 'node_modules', '.bin', 'mmdc');
  if (existsSync(local)) return local;
  return 'mmdc';
}

function loadManifest(cacheDir) {
  const p = join(cacheDir, 'manifest.json');
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return {};
  }
}

function saveManifest(cacheDir, manifest) {
  writeFileSync(join(cacheDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

function hashDiagram(diagram) {
  return createHash('sha256')
    .update(JSON.stringify({
      code: diagram.code,
      theme: diagram.theme ?? null,
      background: diagram.background ?? null,
    }))
    .digest('hex')
    .slice(0, 16);
}

function spawnMmdc(mmdc, code, outputPath, diagram) {
  return new Promise((resolve, reject) => {
    const args = ['--input', '-', '--output', outputPath];
    if (diagram.theme) args.push('--theme', diagram.theme);
    if (diagram.background) args.push('--backgroundColor', diagram.background);

    const child = spawn(mmdc, args, { stdio: ['pipe', 'pipe', 'pipe'] });

    let stderr = '';
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.stdout.on('data', () => {});

    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`mmdc exited ${code}:\n${stderr}`));
    });
    child.on('error', err => {
      if (err.code === 'ENOENT') {
        reject(new Error('mmdc not found. Install with: npm install (in this repo) or npm install -g @mermaid-js/mermaid-cli'));
      } else {
        reject(err);
      }
    });

    child.stdin.write(code);
    child.stdin.end();
  });
}

/**
 * Render diagram descriptors to SVG files in cacheDir.
 * diagrams: Array<{ code, theme?, background? }> — in document order, 1-indexed filenames.
 * Returns the number of diagrams that were (re-)rendered.
 */
export async function renderDiagrams(diagrams, cacheDir, { noCache = false } = {}) {
  if (!existsSync(cacheDir)) {
    mkdirSync(cacheDir, { recursive: true });
  }

  const mmdc = getMmdcPath();
  const manifest = noCache ? {} : loadManifest(cacheDir);
  let rendered = 0;

  for (let i = 0; i < diagrams.length; i++) {
    const diagram = diagrams[i];
    const n = i + 1; // 1-indexed to match Typst counter
    const hash = hashDiagram(diagram);
    const svgPath = join(cacheDir, `diagram-${n}.svg`);

    if (!noCache && manifest[String(n)] === hash && existsSync(svgPath)) {
      continue; // cache hit
    }

    process.stdout.write(`  [${n}/${diagrams.length}] rendering...`);
    await spawnMmdc(mmdc, diagram.code, svgPath, diagram);
    process.stdout.write(' done\n');

    manifest[String(n)] = hash;
    rendered++;
  }

  saveManifest(cacheDir, manifest);
  return rendered;
}
