/**
 * Minimal DOM shim for mermaid.js rendering in a headless JS engine (Boa/QuickJS).
 * Provides enough of the DOM/browser API surface for mermaid to build and
 * serialise SVG diagrams without a real browser.
 */

// ── Utilities ──────────────────────────────────────────────────────────────
function escapeAttr(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function serialize(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.data ?? node.textContent ?? '';
  if (node.nodeType === 8) return `<!--${node.data ?? ''}-->`;
  if (!node.tagName) return '';
  const tag = node.tagName;
  const attrs = Object.entries(node._attrs ?? {})
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  const styleStr = node._style?.cssText ? ` style="${escapeAttr(node._style.cssText)}"` : '';
  const inner = (node._directHTML !== null && (node._children ?? []).length === 0)
    ? (node._directHTML ?? '')
    : (node._children ?? []).map(serialize).join('');
  const selfClose = ['path','circle','rect','line','polyline','polygon','ellipse',
                     'use','image','br','hr','input','area','base','col','embed',
                     'link','meta','param','source','track','wbr'].includes(tag.toLowerCase());
  if (selfClose && !inner) return `<${tag}${attrs}${styleStr}/>`;
  return `<${tag}${attrs}${styleStr}>${inner}</${tag}>`;
}

// ── Selector matcher ───────────────────────────────────────────────────────
// Minimal CSS selector engine used by querySelector/querySelectorAll.
// Supports: tag, #id, .class, [attr], [attr=val], compound selectors,
// comma-separated groups, and the descendant combinator (space).

// Test a single simple selector token (no spaces, no commas).
function _matchSimple(el, s) {
  s = s.trim();
  if (!s || s === '*') return true;
  // #id
  if (s.startsWith('#')) return el._attrs?.id === s.slice(1);
  // .class
  if (s.startsWith('.')) {
    const cls = s.slice(1);
    return el.classList?.contains(cls) || el.className?.includes(cls);
  }
  // [attr] / [attr=val]
  if (s.startsWith('[')) {
    const m = s.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
    if (!m) return false;
    const [, attr, val] = m;
    return val !== undefined ? el._attrs?.[attr] === val : attr in (el._attrs ?? {});
  }
  // tag[#id][.class]… compound
  const tagMatch = s.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  const idMatch  = s.match(/#([^.[\s:]+)/);
  const clsMatch = s.match(/\.([^.[\s:]+)/g);
  const tag = tagMatch?.[1]?.toLowerCase() ?? '';
  const id  = idMatch?.[1] ?? '';
  const classes = clsMatch?.map(c => c.slice(1)) ?? [];
  if (tag && el.tagName?.toLowerCase() !== tag) return false;
  if (id  && el._attrs?.id !== id) return false;
  if (classes.some(c => !el.classList?.contains(c))) return false;
  return true;
}

// Collect all element nodes in a subtree (including root) that satisfy test.
function _walkAll(test, el) {
  const results = [];
  const walk = node => {
    if (node.nodeType !== 8 && test(node)) results.push(node);
    for (const c of (node._children ?? [])) walk(c);
  };
  walk(el);
  return results;
}

// Full selector query: supports commas and descendant combinators (space).
function _queryAll(selector, root) {
  // Comma groups — union of each group's results
  const groups = selector.split(',').map(s => s.trim()).filter(Boolean);
  if (groups.length > 1) return groups.flatMap(g => _queryAll(g, root));

  // Split by whitespace → descendant combinator tokens
  const tokens = selector.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  // Seed with elements matching the first token anywhere in the root subtree
  let candidates = _walkAll(el => _matchSimple(el, tokens[0]), root);

  // Narrow: for each subsequent token, keep only descendants of current candidates
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = [];
    for (const c of candidates) {
      for (const child of (c._children ?? [])) {
        next.push(..._walkAll(el => _matchSimple(el, tok), child));
      }
    }
    candidates = next;
  }
  return candidates;
}

// Legacy: single-simple-selector test function (used internally by matches()).
function _makeTest(sel) {
  const s = sel.trim();
  // Comma groups
  const parts = s.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length > 1) {
    return el => parts.some(p => _matchSimple(el, p));
  }
  return el => _matchSimple(el, s);
}

// ── CSSStyleDeclaration ────────────────────────────────────────────────────
class CSSStyleDeclaration {
  constructor() { this._d = {}; }
  setProperty(k, v) { this._d[k] = String(v); }
  getPropertyValue(k) { return this._d[k] ?? ''; }
  removeProperty(k) { delete this._d[k]; }
  get cssText() { return Object.entries(this._d).map(([k, v]) => `${k}:${v}`).join(';'); }
  set cssText(v) {
    this._d = {};
    for (const p of String(v).split(';')) {
      const i = p.indexOf(':');
      if (i > 0) this._d[p.slice(0, i).trim()] = p.slice(i + 1).trim();
    }
  }
}

// ── DOMTokenList ───────────────────────────────────────────────────────────
class DOMTokenList {
  constructor() { this._s = new Set(); }
  add(...c) { c.forEach(x => this._s.add(x)); }
  remove(...c) { c.forEach(x => this._s.delete(x)); }
  contains(c) { return this._s.has(c); }
  toggle(c, force) {
    if (force !== undefined) { force ? this._s.add(c) : this._s.delete(c); return !!force; }
    if (this._s.has(c)) { this._s.delete(c); return false; }
    this._s.add(c); return true;
  }
  toString() { return [...this._s].join(' '); }
}

// ── Element ────────────────────────────────────────────────────────────────
class Element {
  constructor(ns, tag) {
    this._ns = ns ?? 'http://www.w3.org/1999/xhtml';
    this.tagName = tag;
    this.localName = tag.includes(':') ? tag.split(':')[1] : tag;
    this.nodeName = tag;
    this.nodeType = 1;
    this._children = [];
    this.childNodes = [];
    this._attrs = {};
    this._style = new CSSStyleDeclaration();
    this.classList = new DOMTokenList();
    this.parentNode = null;
    this.parentElement = null;
    this._directHTML = null;
    this.data = '';
  }

  get style() { return this._style; }
  set style(v) { if (typeof v === 'string') this._style.cssText = v; }

  // ── Attributes ────────────────────────────────────────────────────────────
  setAttribute(k, v)      { this._attrs[k] = String(v ?? ''); }
  setAttributeNS(_, k, v) { this._attrs[k] = String(v ?? ''); }
  getAttribute(k)         { return this._attrs[k] ?? null; }
  getAttributeNS(_, k)    { return this._attrs[k] ?? null; }
  hasAttribute(k)         { return k in this._attrs; }
  hasAttributeNS(_, k)    { return k in this._attrs; }
  removeAttribute(k)      { delete this._attrs[k]; }
  removeAttributeNS(_, k) { delete this._attrs[k]; }
  getAttributeNames()     { return Object.keys(this._attrs); }

  // ── Tree ──────────────────────────────────────────────────────────────────
  get children() { return this._children; }
  appendChild(c) {
    c.parentNode = this; c.parentElement = this;
    this._children.push(c); this.childNodes.push(c);
    this._directHTML = null;
    return c;
  }
  insertBefore(c, ref) {
    c.parentNode = this; c.parentElement = this;
    const i = this.childNodes.indexOf(ref);
    if (i >= 0) { this._children.splice(i, 0, c); this.childNodes.splice(i, 0, c); }
    else { this._children.push(c); this.childNodes.push(c); }
    this._directHTML = null;
    return c;
  }
  removeChild(c) {
    this._children = this._children.filter(x => x !== c);
    this.childNodes = this.childNodes.filter(x => x !== c);
    return c;
  }
  replaceChild(n, o) { this.insertBefore(n, o); this.removeChild(o); return o; }
  cloneNode(deep) {
    const el = new Element(this._ns, this.tagName);
    el._attrs = { ...this._attrs };
    el._directHTML = this._directHTML;
    if (deep) this._children.forEach(c => el.appendChild(c.cloneNode(true)));
    return el;
  }

  // ── Navigation ────────────────────────────────────────────────────────────
  get firstChild()            { return this.childNodes[0] ?? null; }
  get lastChild()             { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get firstElementChild()     { return this._children[0] ?? null; }
  get lastElementChild()      { return this._children[this._children.length - 1] ?? null; }
  get nextSibling()           { return null; }
  get previousSibling()       { return null; }
  get nextElementSibling()    { return null; }
  get previousElementSibling(){ return null; }
  get childElementCount()     { return this._children.length; }
  get ownerDocument()         { return globalThis.document; }
  get namespaceURI()          { return this._ns; }

  // ── Selectors ─────────────────────────────────────────────────────────────
  querySelector(sel) {
    return _queryAll(sel, this)[0] ?? null;
  }
  querySelectorAll(sel) {
    return _queryAll(sel, this);
  }
  getElementsByTagName(tag) {
    const out = [];
    const walk = el => {
      if (el.tagName?.toLowerCase() === tag.toLowerCase()) out.push(el);
      (el._children ?? []).forEach(walk);
    };
    walk(this);
    return out;
  }
  getElementsByClassName() { return []; }
  matches() { return false; }
  closest() { return null; }
  contains(n) { return this._children.includes(n); }
  hasChildNodes() { return this._children.length > 0; }
  normalize() {}

  // ── Geometry (approximated) ───────────────────────────────────────────────
  getBoundingClientRect() {
    const t = this.textContent || '';
    const w = Math.max(50, t.length * 7.5);
    return { width: w, height: 20, top: 0, left: 0, right: w, bottom: 20, x: 0, y: 0, toJSON() { return this; } };
  }
  getBBox() {
    const t = this.textContent || '';
    return { width: Math.max(10, t.length * 7.5), height: 16, x: 0, y: 0 };
  }
  getComputedTextLength() { return Math.max(10, (this.textContent || '').length * 7); }
  getTotalLength() { return 0; }
  getPointAtLength() { return { x: 0, y: 0 }; }
  createSVGPoint() { return { x: 0, y: 0, matrixTransform: () => ({ x: 0, y: 0 }) }; }
  getScreenCTM() { return { a:1,b:0,c:0,d:1,e:0,f:0, inverse: () => ({ a:1,b:0,c:0,d:1,e:0,f:0 }) }; }
  getCTM() { return this.getScreenCTM(); }

  // ── Content ───────────────────────────────────────────────────────────────
  get innerHTML() {
    if (this._directHTML !== null && this._children.length === 0) return this._directHTML;
    return this._children.map(serialize).join('');
  }
  set innerHTML(v) {
    const s = String(v ?? '');
    this._children = [];
    this.childNodes = [];
    this._directHTML = s;
    // Create a text node for the stripped content so tree walkers find something
    if (s) {
      const text = s.replace(/<[^>]*>/g, '');
      if (text) {
        const tn = new TextNode(text);
        tn.parentNode = this;
        this.childNodes.push(tn);
      }
    }
  }
  get outerHTML() { return serialize(this); }
  get textContent() {
    return this._children.map(c => c.textContent ?? c.data ?? '').join('');
  }
  set textContent(v) {
    this._children = [];
    this.childNodes = [];
    this._directHTML = null;
    if (v) {
      const tn = new TextNode(String(v));
      tn.parentNode = this;
      this._children.push(tn);
      this.childNodes.push(tn);
    }
  }

  get id()  { return this._attrs['id'] ?? ''; }
  set id(v) { this._attrs['id'] = v; }
  get className()  { return this.classList.toString(); }
  set className(v) {
    this.classList = new DOMTokenList();
    String(v).split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
  }

  // ── Events ────────────────────────────────────────────────────────────────
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() { return true; }
  focus() {}
  blur() {}
  scrollIntoView() {}
  insertAdjacentHTML(_, html) { this._directHTML = (this._directHTML ?? '') + html; }
  insertAdjacentElement(_, el) { this.appendChild(el); return el; }
  attachShadow() { return this; }
}

// ── TextNode ───────────────────────────────────────────────────────────────
class TextNode {
  constructor(text) {
    this.nodeType = 3;
    this.nodeName = '#text';
    this.textContent = String(text);
    this.data = String(text);
    this.length = this.data.length;
    this.parentNode = null;
    this.parentElement = null;
  }
  cloneNode() { return new TextNode(this.data); }
}

// ── Document ───────────────────────────────────────────────────────────────
class Document {
  constructor() {
    this.nodeType = 9;
    this.nodeName = '#document';
    this.body = new Element('http://www.w3.org/1999/xhtml', 'body');
    this.head = new Element('http://www.w3.org/1999/xhtml', 'head');
    this.documentElement = new Element('http://www.w3.org/1999/xhtml', 'html');
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.implementation = {
      createHTMLDocument: () => new Document(),
      hasFeature: () => true,
    };
  }
  createElementNS(ns, tag) { return new Element(ns, tag); }
  createElement(tag) { return new Element('http://www.w3.org/1999/xhtml', tag); }
  createTextNode(text) { return new TextNode(text); }
  createDocumentFragment() {
    const f = new Element('http://www.w3.org/1999/xhtml', '#document-fragment');
    f.nodeType = 11; return f;
  }
  createComment(text) { return { nodeType: 8, data: text, textContent: text }; }
  getElementById(id) {
    const test = _makeTest('#' + id);
    const walk = el => {
      if (test(el)) return el;
      for (const c of (el._children ?? [])) { const r = walk(c); if (r) return r; }
      return null;
    };
    return walk(this.body);
  }
  querySelector(sel) { return _queryAll(sel, this.body)[0] ?? null; }
  querySelectorAll(sel) { return _queryAll(sel, this.body); }
  getElementsByTagName(tag) {
    if (tag === '*' || tag === 'html') return this.documentElement.getElementsByTagName(tag);
    return this.body.getElementsByTagName(tag);
  }
  getElementsByClassName() { return []; }
  adoptNode(n) { return n; }
  importNode(n) { return n; }
  addEventListener() {}
  removeEventListener() {}
  get location() { return globalThis.location ?? { href: 'about:blank' }; }
  get URL() { return 'about:blank'; }
  get baseURI() { return 'about:blank'; }
  createTreeWalker(root, whatToShow, filter) {
    const SHOW_ALL = 0xFFFFFFFF, SHOW_ELEMENT = 1, SHOW_TEXT = 4;
    const nodes = [];
    const walk = n => {
      const nt = n.nodeType ?? 1;
      const mask = whatToShow ?? SHOW_ALL;
      const bit = nt === 3 ? SHOW_TEXT : SHOW_ELEMENT;
      if ((mask & bit) || mask === SHOW_ALL) {
        const ok = filter ? (filter.acceptNode ? filter.acceptNode(n) : filter(n)) : 1;
        if (ok === 1) nodes.push(n);
      }
      (n.childNodes ?? n._children ?? []).forEach(walk);
    };
    (root.childNodes ?? root._children ?? []).forEach(walk);
    let idx = -1;
    return {
      root, currentNode: root,
      nextNode() { idx++; this.currentNode = nodes[idx] ?? null; return this.currentNode; },
      previousNode() { idx = Math.max(-1, idx - 1); this.currentNode = nodes[idx] ?? root; return this.currentNode; },
    };
  }
  createNodeIterator(root, whatToShow, filter) { return this.createTreeWalker(root, whatToShow, filter); }
  createRange() {
    return { setStart(){}, setEnd(){}, commonAncestorContainer: this.body, getBoundingClientRect: () => ({width:0,height:0,top:0,left:0,right:0,bottom:0}) };
  }
}

// ── Install globals ────────────────────────────────────────────────────────
export function installShim() {
  globalThis.document = new Document();

  const _loc = { href: 'about:blank', origin: 'null', protocol: 'about:', host: '', pathname: 'blank', search: '', hash: '' };
  const _nav = { userAgent: 'typst-mermaidjs/1.0', language: 'en', languages: ['en'] };

  globalThis.window = new Proxy(globalThis, {
    get(t, p) {
      if (p === 'document') return globalThis.document;
      if (p === 'location') return _loc;
      if (p === 'navigator') return _nav;
      if (p === 'self') return globalThis.window;
      return t[p];
    },
    set(t, p, v) { t[p] = v; return true; },
  });

  try { Object.defineProperty(globalThis, 'location', { get: () => _loc, configurable: true }); } catch {}
  try { Object.defineProperty(globalThis, 'navigator', { get: () => _nav, configurable: true }); } catch {}

  globalThis.self = globalThis.window;

  globalThis.Element = Element;
  globalThis.Node = class Node {};
  globalThis.Attr = class Attr { constructor(n, v) { this.name = n; this.value = v; this.nodeType = 2; } };
  globalThis.NodeFilter = { SHOW_ALL: 0xFFFFFFFF, SHOW_ELEMENT: 1, SHOW_TEXT: 4, SHOW_COMMENT: 128, FILTER_ACCEPT: 1 };
  globalThis.NodeList = class NodeList extends Array {};
  globalThis.NamedNodeMap = class NamedNodeMap {};
  globalThis.HTMLElement = Element;
  globalThis.SVGElement = Element;
  globalThis.HTMLFormElement = Element;
  globalThis.HTMLInputElement = Element;
  globalThis.SVGSVGElement = Element;
  globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return []; } };
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
  globalThis.CSSStyleSheet = class { constructor() { this.cssRules = []; } replaceSync() {} insertRule() {} deleteRule() {} };
  globalThis.CSSStyleDeclaration = CSSStyleDeclaration;
  globalThis.Event = class Event { constructor(t, o = {}) { this.type = t; this.bubbles = o.bubbles; this.cancelable = o.cancelable; } preventDefault() {} stopPropagation() {} stopImmediatePropagation() {} };
  globalThis.CustomEvent = class CustomEvent extends globalThis.Event { constructor(t, o = {}) { super(t, o); this.detail = o.detail; } };
  globalThis.InputEvent = globalThis.Event;
  globalThis.MouseEvent = globalThis.Event;
  globalThis.KeyboardEvent = globalThis.Event;
  globalThis.DOMParser = class { parseFromString(s) { const d = new Document(); d.body.innerHTML = s; return d; } };
  globalThis.XMLSerializer = class { serializeToString(el) { return serialize(el); } };
  globalThis.getComputedStyle = () => new CSSStyleDeclaration();
  globalThis.requestAnimationFrame = fn => Promise.resolve().then(() => fn(0));
  globalThis.cancelAnimationFrame = () => {};
  globalThis.innerWidth = 800;
  globalThis.innerHeight = 600;
  globalThis.devicePixelRatio = 1;

  // btoa / atob — base64 encode/decode (used by mermaid for data URIs)
  if (typeof globalThis.btoa === 'undefined') {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    globalThis.btoa = function btoa(str) {
      let result = '', i = 0;
      const bytes = typeof str === 'string'
        ? Array.from(str, c => c.charCodeAt(0))
        : Array.from(str);
      while (i < bytes.length) {
        const b0 = bytes[i++] ?? 0, b1 = bytes[i++] ?? 0, b2 = bytes[i++] ?? 0;
        const n = (b0 << 16) | (b1 << 8) | b2;
        result += chars[(n >> 18) & 63] + chars[(n >> 12) & 63]
          + (i - 1 < bytes.length - 1 ? chars[(n >> 6) & 63] : '=')
          + (i     < bytes.length     ? chars[n & 63]         : '=');
      }
      return result;
    };
    globalThis.atob = function atob(b64) {
      const lookup = {};
      for (let i = 0; i < chars.length; i++) lookup[chars[i]] = i;
      let result = '', i = 0;
      const input = b64.replace(/[^A-Za-z0-9+/]/g, '');
      while (i < input.length) {
        const n = (lookup[input[i++]] << 18) | (lookup[input[i++]] << 12)
          | (lookup[input[i++]] << 6) | lookup[input[i++]];
        result += String.fromCharCode((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
      }
      return result;
    };
  }

  // console stub — Boa doesn't provide one
  if (typeof globalThis.console === 'undefined') {
    const noop = () => {};
    globalThis.console = {
      log: noop, warn: noop, error: noop, info: noop, debug: noop,
      group: noop, groupEnd: noop, groupCollapsed: noop, time: noop, timeEnd: noop,
    };
  }

  // Boa has no timer runtime — implement setTimeout as an immediate microtask
  // so that Promise-based callers (mermaid) still get the callback via the
  // microtask queue which ctx.run_jobs() drains.
  if (typeof globalThis.setTimeout === 'undefined') {
    let _timerId = 0;
    globalThis.setTimeout  = (fn, _delay, ...args) => { Promise.resolve().then(() => fn(...args)); return ++_timerId; };
    globalThis.clearTimeout  = () => {};
    globalThis.setInterval   = (fn, delay, ...args) => globalThis.setTimeout(fn, delay, ...args);
    globalThis.clearInterval = () => {};
  }
}
