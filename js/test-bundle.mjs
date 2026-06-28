import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
eval(readFileSync(path.join(__dirname, 'dist/bundle.js'), 'utf8'));

for (const [name, code] of [
  ['flowchart', 'flowchart LR\n  A[Start] --> B{Decision}\n  B -->|Yes| C[End]'],
  ['sequence', 'sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi!'],
  ['pie', 'pie title Languages\n  "Rust" : 42\n  "Go" : 28'],
]) {
  const svg = await globalThis.renderMermaid(code);
  const ok = svg.trimStart().startsWith('<svg');
  // Valid if SVG ends with </svg> (not a stray wrapper div/body).
  // </div> inside <foreignObject> is legitimate and not a sign of breakage.
  const valid = svg.trimEnd().endsWith('</svg>');
  console.log(`${ok && valid ? '✓' : '✗'} ${name}: ${svg.length} chars, valid=${valid}, starts-svg=${ok}`);
  if (!valid) {
    console.log('  tail:', JSON.stringify(svg.slice(-80)));
  }
}
