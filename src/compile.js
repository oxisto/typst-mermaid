import { spawn } from 'child_process';
import { join, dirname } from 'path';
import { queryDiagrams } from './query.js';
import { renderDiagrams } from './render.js';
import { buildTypstArgs } from './args.js';

/** Cache directory is a sibling of the input file */
function cacheDir(inputFile) {
  return join(dirname(inputFile), '.mermaid-cache');
}

/**
 * Two-pass compile:
 * 1. typst query  → extract diagram content from document metadata
 * 2. mmdc         → render each diagram to SVG (with caching)
 * 3. typst compile --input mermaid-rendered=true → final document
 */
export async function compile(inputFile, output, opts = {}) {
  const { queryArgs, compileArgs } = buildTypstArgs(opts, output);

  // Pass 1: extract diagram metadata
  console.log('querying mermaid diagrams...');
  const diagrams = await queryDiagrams(inputFile, queryArgs);

  if (diagrams.length === 0) {
    console.log('no mermaid diagrams found, compiling directly...');
  } else {
    console.log(`found ${diagrams.length} diagram(s), rendering...`);
    const dir = cacheDir(inputFile);
    const count = await renderDiagrams(diagrams, dir, { noCache: opts.cache === false });
    if (count === 0) {
      console.log('  all diagrams up-to-date (cached)');
    }
  }

  // Pass 2: full compile with pre-rendered SVGs
  await typstRun(['compile', inputFile, '--input', 'mermaid-rendered=true', ...compileArgs]);
}

function typstRun(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('typst', args, { stdio: 'inherit' });
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`typst exited with code ${code}`));
    });
    child.on('error', err => {
      if (err.code === 'ENOENT') reject(new Error('typst not found in PATH'));
      else reject(err);
    });
  });
}
