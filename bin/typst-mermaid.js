#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';
import { compile } from '../src/compile.js';
import { watch } from '../src/watch.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));

const program = new Command();

program
  .name('typst-mermaid')
  .description('Typst wrapper with real Mermaid.js diagram support')
  .version(pkg.version);

program
  .command('compile <input> [output]')
  .description('Compile a Typst document with Mermaid diagrams')
  .option('--root <dir>', 'root directory for Typst')
  .option('--font-path <path>', 'font search path')
  .option('--input <value...>', 'Typst --input key=value pairs')
  .option('--format <format>', 'output format (pdf, png, svg)')
  .option('--ppi <ppi>', 'pixels per inch for raster output')
  .option('--no-cache', 'disable SVG caching, always re-render')
  .action(async (input, output, opts) => {
    try {
      await compile(input, output, opts);
    } catch (err) {
      console.error('Error:', err.message);
      process.exit(1);
    }
  });

program
  .command('watch <input> [output]')
  .description('Watch and recompile a Typst document with Mermaid diagrams')
  .option('--root <dir>', 'root directory for Typst')
  .option('--font-path <path>', 'font search path')
  .option('--input <value...>', 'Typst --input key=value pairs')
  .option('--format <format>', 'output format (pdf, png, svg)')
  .option('--ppi <ppi>', 'pixels per inch for raster output')
  .option('--no-cache', 'disable SVG caching, always re-render')
  .action(async (input, output, opts) => {
    try {
      await watch(input, output, opts);
    } catch (err) {
      console.error('Error:', err.message);
      process.exit(1);
    }
  });

program.parse();
