/**
 * Entry point for the mermaid.js WASM plugin bundle.
 *
 * Built with esbuild into a single IIFE (js/dist/bundle.js) that is embedded
 * in the Rust binary. When evaluated by Boa, it:
 *   1. Installs the minimal DOM shim so mermaid can build SVGs headlessly
 *   2. Patches DOMPurify to passthrough (trusted context — no user HTML)
 *   3. Initialises mermaid
 *   4. Exposes globalThis.renderMermaid(code, config?) → Promise<string>
 *
 * Rust drives the Promise by calling context.run_jobs() after invoking the
 * function, which drains Boa's micro-task queue and resolves the Promise.
 */

import { installShim } from './shim.js';
import DOMPurify from 'dompurify';
import mermaid from 'mermaid';

// ── 1. Install DOM shim ──────────────────────────────────────────────────────
installShim();

// ── 2. Patch DOMPurify to passthrough ───────────────────────────────────────
// We fully trust the diagram source (it comes from the typst document author,
// not from the web), so HTML sanitisation is both unnecessary and harmful —
// DOMPurify's sanitiser walks a real parsed DOM that our shim cannot provide.
DOMPurify.sanitize = (dirty, _opts) => (typeof dirty === 'string' ? dirty : '');

// ── 3. Initialise mermaid ────────────────────────────────────────────────────
mermaid.initialize({
  startOnLoad: false,
  // 'loose' allows HTML labels; 'antiscript' strips onclick etc. but needs DOM.
  securityLevel: 'loose',
});

// Re-patch after initialize() in case mermaid re-imported a fresh DOMPurify.
DOMPurify.sanitize = (dirty, _opts) => (typeof dirty === 'string' ? dirty : '');

// ── 4. Expose renderMermaid ──────────────────────────────────────────────────
/**
 * Render a Mermaid diagram to an SVG string.
 *
 * @param {string} code   - Mermaid diagram source
 * @param {object} config - Optional: { theme?: string }
 * @returns {Promise<string>} Raw SVG markup
 */
// Sync result holder — populated by mermaid.render() .then() chain
globalThis._mermaidResult = null;
globalThis._mermaidError = null;

globalThis.renderMermaid = function renderMermaid(code, config) {
  globalThis._mermaidResult = null;
  globalThis._mermaidError = null;

  if (config && config.theme) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: config.theme,
    });
    DOMPurify.sanitize = (dirty, _opts) => (typeof dirty === 'string' ? dirty : '');
  }

  let _renderCount = (globalThis._renderCount = (globalThis._renderCount || 0) + 1);
  const id = 'typst-mermaid-' + _renderCount;

  // Schedule rendering via a resolved Promise so the entry is in the queue
  return Promise.resolve().then(() => mermaid.render(id, code))
    .then(({ svg: raw }) => {
      const svg = extractSVG(raw);
      globalThis._mermaidResult = svg;
      return svg;
    })
    .catch(err => {
      globalThis._mermaidError = String(err && err.message ? err.message : err);
      throw err;
    });
};

/**
 * mermaid.render() returns a string like:
 *   <div id="d{id}"><style>…CSS…</style><svg …>…</svg></div>
 *
 * Typst's image() function needs a standalone SVG. This function:
 *   1. Pulls the <style> block out of the wrapper div
 *   2. Injects it as <defs><style>…</style></defs> inside the <svg>
 *   3. Returns the self-contained SVG string
 *
 * If the input is already a bare <svg …> string (future mermaid versions),
 * it is returned as-is.
 */
function extractSVG(raw) {
  const svgStart = raw.indexOf('<svg');
  if (svgStart === -1) return raw; // unexpected — pass through

  // Check if there's a wrapping div with a <style> block before the <svg>
  const prefix = raw.slice(0, svgStart);
  const styleMatch = prefix.match(/<style>([\s\S]*?)<\/style>/);

  let svg = raw.slice(svgStart);
  // Strip trailing </div> if present
  if (svg.endsWith('</div>')) svg = svg.slice(0, -6);

  if (!styleMatch) return svg; // no outer styles — already standalone

  const css = styleMatch[1];
  // Inject inside <svg …> as the first child
  const svgTagEnd = svg.indexOf('>') + 1;
  return svg.slice(0, svgTagEnd)
    + `<defs><style>${css}</style></defs>`
    + svg.slice(svgTagEnd);
}
