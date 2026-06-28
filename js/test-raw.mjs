// Test with raw mermaid import (not through bundle)
import { installShim } from './shim.js';
import DOMPurify from '../node_modules/dompurify/dist/purify.es.mjs';
import mermaid from '../node_modules/mermaid/dist/mermaid.esm.min.mjs';
import { writeFileSync } from 'node:fs';

installShim();
DOMPurify.sanitize = (dirty, _opts) => (typeof dirty === 'string' ? dirty : '');

mermaid.initialize({ startOnLoad: false, securityLevel: 'loose' });
DOMPurify.sanitize = (dirty, _opts) => (typeof dirty === 'string' ? dirty : '');

const { svg: raw } = await mermaid.render('typst-mermaid-1', 'flowchart LR\n  A --> B');

writeFileSync('/tmp/raw-mermaid.txt', raw, 'utf8');
console.log('Raw length:', raw.length);
console.log('First 150 chars:', JSON.stringify(raw.slice(0, 150)));
console.log('Last 300 chars:', JSON.stringify(raw.slice(-300)));
console.log('<style> count:', (raw.match(/<style/g) || []).length);
console.log('<svg count:', (raw.match(/<svg/g) || []).length);
console.log('</svg> count:', (raw.match(/<\/svg>/g) || []).length);
