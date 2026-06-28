// Proof of concept: mermaid.js rendering with a fake DOM shim

// ── CSS Style ──────────────────────────────────────────────────────────────
class CSSStyleDeclaration {
  constructor() { this._d = {}; }
  setProperty(k, v) { this._d[k] = v; }
  getPropertyValue(k) { return this._d[k] ?? ''; }
  removeProperty(k) { delete this._d[k]; }
  get cssText() { return Object.entries(this._d).map(([k,v]) => `${k}:${v}`).join(';'); }
  set cssText(v) {
    this._d = {};
    for (const p of v.split(';')) {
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
    if (force !== undefined) { force ? this._s.add(c) : this._s.delete(c); return force; }
    if (this._s.has(c)) { this._s.delete(c); return false; } else { this._s.add(c); return true; }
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
    this.children = [];
    this.childNodes = [];
    this._attrs = {};
    this.style = new CSSStyleDeclaration();
    this.classList = new DOMTokenList();
    this.parentNode = null;
    this.parentElement = null;
    this._directHTML = null;
    this.data = '';
  }

  // ── Attributes ───────────────────────────────────────────────────────────
  setAttribute(k, v)       { this._attrs[k] = String(v ?? ''); }
  setAttributeNS(_, k, v)  { this._attrs[k] = String(v ?? ''); }
  getAttribute(k)          { return this._attrs[k] ?? null; }
  getAttributeNS(_, k)     { return this._attrs[k] ?? null; }
  hasAttribute(k)          { return k in this._attrs; }
  hasAttributeNS(_, k)     { return k in this._attrs; }
  removeAttribute(k)       { delete this._attrs[k]; }
  removeAttributeNS(_, k)  { delete this._attrs[k]; }
  getAttributeNames()      { return Object.keys(this._attrs); }

  // ── Tree ─────────────────────────────────────────────────────────────────
  appendChild(c) {
    c.parentNode = this; c.parentElement = this;
    this.children.push(c); this.childNodes.push(c);
    this._directHTML = null;
    return c;
  }
  insertBefore(c, ref) {
    c.parentNode = this; c.parentElement = this;
    const i = this.childNodes.indexOf(ref);
    if (i >= 0) { this.children.splice(i, 0, c); this.childNodes.splice(i, 0, c); }
    else this.appendChild(c);
    this._directHTML = null;
    return c;
  }
  removeChild(c) {
    this.children = this.children.filter(x => x !== c);
    this.childNodes = this.childNodes.filter(x => x !== c);
    return c;
  }
  replaceChild(newC, oldC) { this.insertBefore(newC, oldC); this.removeChild(oldC); return oldC; }
  cloneNode(deep) {
    const el = new Element(this._ns, this.tagName);
    el._attrs = { ...this._attrs };
    el._directHTML = this._directHTML;
    if (deep) this.children.forEach(c => el.appendChild(c.cloneNode(true)));
    return el;
  }

  // ── Tree navigation ───────────────────────────────────────────────────────
  get firstChild()         { return this.childNodes[0] ?? null; }
  get lastChild()          { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get firstElementChild()  { return this.children[0] ?? null; }
  get lastElementChild()   { return this.children[this.children.length - 1] ?? null; }
  get nextSibling()        { return null; }
  get previousSibling()    { return null; }
  get nextElementSibling() { return null; }
  get previousElementSibling() { return null; }
  get childElementCount()  { return this.children.length; }
  get ownerDocument()      { return globalThis.document; }
  get namespaceURI()       { return this._ns; }

  // ── Selectors ────────────────────────────────────────────────────────────
  querySelector(sel) {
    // tag-only support is enough for mermaid/D3
    const tag = sel.replace(/[\s>+~,].*/, '').replace(/[.#\[:].*/, '').toLowerCase();
    const walk = (el) => {
      if (!tag || el.tagName?.toLowerCase() === tag) return el;
      for (const c of (el.children ?? [])) { const r = walk(c); if (r) return r; }
      return null;
    };
    return walk(this);
  }
  querySelectorAll(sel) {
    const tag = sel.replace(/[\s>+~,].*/, '').replace(/[.#\[:].*/, '').toLowerCase();
    const results = [];
    const walk = (el) => {
      if (!tag || el.tagName?.toLowerCase() === tag) results.push(el);
      (el.children ?? []).forEach(walk);
    };
    walk(this);
    return results;
  }
  getElementsByTagName(tag) {
    const results = [];
    const walk = (el) => {
      if (el.tagName?.toLowerCase() === tag.toLowerCase()) results.push(el);
      (el.children ?? []).forEach(walk);
    };
    walk(this);
    return results;
  }
  getElementsByClassName() { return []; }
  matches(sel) { return false; }
  closest(sel) { return null; }

  // ── Geometry (approximated for headless layout) ───────────────────────────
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
  getScreenCTM() { return { a:1, b:0, c:0, d:1, e:0, f:0, inverse: () => ({ a:1, b:0, c:0, d:1, e:0, f:0 }) }; }
  getCTM() { return this.getScreenCTM(); }

  // ── innerHTML / outerHTML / textContent ───────────────────────────────────
  get innerHTML() {
    if (this._directHTML !== null && this.children.length === 0) return this._directHTML;
    return this.children.map(serialize).join('');
  }
  set innerHTML(v) {
    const s = String(v ?? '');
    this.children = [];
    this.childNodes = [];
    // Strip tags and create a single text node — DOMPurify sets innerHTML to
    // sanitize content; returning the text of the stripped content is sufficient
    // for the trusted diagram-label use case.
    const text = s.replace(/<[^>]*>/g, '');
    if (text) {
      const tn = new TextNode(text);
      tn.parentNode = this;
      tn.parentElement = this;
      this.childNodes.push(tn);
      // Don't push to children (only element nodes go there)
    }
    this._directHTML = s;
  }
  get outerHTML() { return serialize(this); }
  get textContent() {
    return this.children.map(c => c.textContent ?? c.data ?? '').join('');
  }
  set textContent(v) {
    this._directHTML = null;
    this.children = [];
    this.childNodes = [];
    if (v) {
      const tn = new TextNode(String(v));
      this.children.push(tn);
      this.childNodes.push(tn);
    }
  }

  // ── IDs ───────────────────────────────────────────────────────────────────
  get id()  { return this._attrs['id'] ?? ''; }
  set id(v) { this._attrs['id'] = v; }
  get className()  { return this.classList.toString(); }
  set className(v) {
    this.classList = new DOMTokenList();
    v.split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
  }

  // ── Misc ──────────────────────────────────────────────────────────────────
  addEventListener() {}
  removeEventListener() {}
  dispatchEvent() { return true; }
  focus() {}
  blur() {}
  scrollIntoView() {}
  setSelectionRange() {}
  insertAdjacentHTML(pos, html) { this.innerHTML += html; }
  insertAdjacentElement(pos, el) { this.appendChild(el); return el; }
  contains(other) { return this.children.includes(other); }
  hasChildNodes() { return this.children.length > 0; }
  normalize() {}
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

// ── Serializer ────────────────────────────────────────────────────────────
function escapeAttr(v) { return String(v).replace(/&/g,'&amp;').replace(/"/g,'&quot;'); }
function serialize(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.data ?? node.textContent ?? '';
  if (node.nodeType === 8) return `<!--${node.data ?? ''}-->`;
  if (!node.tagName) return '';

  const tag = node.tagName; // preserve case for SVG
  const attrs = Object.entries(node._attrs ?? {})
    .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
    .join('');
  const style = node.style?.cssText ? ` style="${escapeAttr(node.style.cssText)}"` : '';

  const inner = node._directHTML !== null && node.children.length === 0
    ? node._directHTML
    : (node.children ?? []).map(serialize).join('');

  const selfClose = ['path','circle','rect','line','polyline','polygon','ellipse',
                     'use','image','br','hr','input','area','base','col','embed',
                     'link','meta','param','source','track','wbr'].includes(tag.toLowerCase());
  if (selfClose && !inner) return `<${tag}${attrs}${style}/>`;
  return `<${tag}${attrs}${style}>${inner}</${tag}>`;
}

// ── Document ───────────────────────────────────────────────────────────────
class Document {
  constructor() {
    this.nodeType = 9;
    this.nodeName = '#document';
    this.body        = new Element('http://www.w3.org/1999/xhtml', 'body');
    this.head        = new Element('http://www.w3.org/1999/xhtml', 'head');
    this.documentElement = new Element('http://www.w3.org/1999/xhtml', 'html');
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.implementation = {
      createHTMLDocument: () => new Document(),
      hasFeature: () => true,
    };
    this._ids = {};
  }
  createElementNS(ns, tag) { return new Element(ns, tag); }
  createElement(tag)        { return new Element('http://www.w3.org/1999/xhtml', tag); }
  createTextNode(text)      { return new TextNode(text); }
  createDocumentFragment()  {
    const f = new Element('http://www.w3.org/1999/xhtml', '#document-fragment');
    f.nodeType = 11; return f;
  }
  createComment(text)       { return { nodeType: 8, data: text, textContent: text }; }
  getElementById(id)        { return this._ids[id] ?? null; }
  querySelector(sel)        { return this.body.querySelector(sel); }
  querySelectorAll(sel)     { return this.body.querySelectorAll(sel); }
  getElementsByTagName(tag) { return this.body.getElementsByTagName(tag); }
  getElementsByClassName()  { return []; }
  adoptNode(n)   { return n; }
  importNode(n)  { return n; }
  addEventListener()    {}
  removeEventListener() {}
  get location() { return globalThis.window?.location ?? { href: 'about:blank' }; }
  get URL() { return 'about:blank'; }
  get baseURI() { return 'about:blank'; }
  createTreeWalker(root, whatToShow, filter) {
    // Flatten the tree into a list and return a walker over it
    const nodes = [];
    const SHOW_ALL = 0xFFFFFFFF;
    const SHOW_ELEMENT = 1;
    const SHOW_TEXT = 4;
    const walk = (n) => {
      const nodeType = n.nodeType ?? 1;
      const mask = whatToShow ?? SHOW_ALL;
      if ((mask & (nodeType === 3 ? SHOW_TEXT : SHOW_ELEMENT)) || mask === SHOW_ALL) {
        const accept = filter ? (filter.acceptNode ? filter.acceptNode(n) : filter(n)) : 1;
        if (accept === 1) nodes.push(n);
      }
      (n.childNodes ?? n.children ?? []).forEach(walk);
    };
    if (root.childNodes) root.childNodes.forEach(walk);
    else if (root.children) root.children.forEach(walk);
    let idx = -1;
    return {
      root,
      currentNode: root,
      nextNode() { idx++; if (idx < nodes.length) { this.currentNode = nodes[idx]; return nodes[idx]; } return null; },
      previousNode() { idx--; if (idx >= 0) { this.currentNode = nodes[idx]; return nodes[idx]; } return null; },
      firstChild() { idx = 0; return this.nextNode(); },
    };
  }
  createNodeIterator(root, whatToShow, filter) {
    return this.createTreeWalker(root, whatToShow, filter);
  }
  createRange() {
    return { setStart(){}, setEnd(){}, commonAncestorContainer: this.body, getBoundingClientRect: () => ({width:0,height:0,top:0,left:0,right:0,bottom:0}) };
  }
}

// ── Install globals ────────────────────────────────────────────────────────
globalThis.document = new Document();
const _windowProps = {
  document: globalThis.document,
  location: { href: 'about:blank', origin: 'null', protocol: 'about:', host: '', pathname: 'blank', search: '', hash: '' },
  navigator: { userAgent: 'Node.js/mermaid-wasm-shim', language: 'en' },
  getComputedStyle: (_el) => new CSSStyleDeclaration(),
  requestAnimationFrame: (fn) => Promise.resolve().then(fn),
  cancelAnimationFrame: () => {},
  addEventListener:    () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  innerWidth: 800,
  innerHeight: 600,
  devicePixelRatio: 1,
};
// Install window as a non-extensible wrapper around globalThis
try {
  globalThis.window = new Proxy(globalThis, {
    get: (t, p) => p in _windowProps ? _windowProps[p] : t[p],
    set: (t, p, v) => { if (p in _windowProps) _windowProps[p] = v; else t[p] = v; return true; },
  });
} catch {
  globalThis.window = _windowProps;
}

try { Object.defineProperty(globalThis, 'navigator', { value: globalThis.window.navigator, configurable: true, writable: true }); } catch {}
try { Object.defineProperty(globalThis, 'location',  { value: globalThis.window.location,  configurable: true, writable: true }); } catch {}

globalThis.Element           = Element;
globalThis.Node              = class Node {};
globalThis.Attr              = class Attr { constructor(n,v) { this.name=n; this.value=v; this.nodeType=2; } };
globalThis.NodeFilter        = { SHOW_ALL:0xFFFFFFFF, SHOW_ELEMENT:1, SHOW_TEXT:4, SHOW_COMMENT:128, FILTER_ACCEPT:1 };
globalThis.NodeList          = class NodeList extends Array {};
globalThis.NamedNodeMap      = class NamedNodeMap {};
globalThis.HTMLElement       = Element;
globalThis.SVGElement        = Element;
globalThis.HTMLFormElement   = Element;
globalThis.HTMLInputElement  = Element;
globalThis.HTMLTextAreaElement = Element;
globalThis.SVGSVGElement     = Element;
globalThis.SVGTextElement    = Element;
globalThis.MutationObserver  = class { observe() {} disconnect() {} takeRecords() { return []; } };
globalThis.ResizeObserver    = class { observe() {} disconnect() {} };
globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
globalThis.CSSStyleSheet     = class { constructor() { this.cssRules = []; } replaceSync() {} insertRule() {} deleteRule() {} };
globalThis.CSSStyleDeclaration = CSSStyleDeclaration;
globalThis.Event             = class Event { constructor(t, o={}) { this.type=t; this.bubbles=o.bubbles; this.cancelable=o.cancelable; } preventDefault(){} stopPropagation(){} stopImmediatePropagation(){} };
globalThis.CustomEvent       = class CustomEvent extends globalThis.Event { constructor(t, o={}) { super(t, o); this.detail=o.detail; } };
globalThis.InputEvent        = globalThis.Event;
globalThis.MouseEvent        = globalThis.Event;
globalThis.KeyboardEvent     = globalThis.Event;
globalThis.DOMParser         = class { parseFromString(s) { const d = new Document(); d.body.innerHTML = s; return d; } };
globalThis.XMLSerializer     = class { serializeToString(el) { return serialize(el); } };
globalThis.getComputedStyle  = globalThis.window.getComputedStyle;
globalThis.requestAnimationFrame = globalThis.window.requestAnimationFrame;
globalThis.cancelAnimationFrame  = globalThis.window.cancelAnimationFrame;
globalThis.DOMPurify         = { sanitize: (s) => String(s), isSupported: true, addHook: ()=>{}, setConfig: ()=>{}, clearConfig: ()=>{} };

// Patch createTreeWalker/createNodeIterator to catch null-nodeName nodes
const _origCTW = Document.prototype.createTreeWalker;
Document.prototype.createTreeWalker = function(root, whatToShow, filter) {
  const walker = _origCTW.call(this, root, whatToShow, filter);
  const origNext = walker.nextNode.bind(walker);
  walker.nextNode = function() {
    const node = origNext();
    if (node && node.nodeName == null) {
      console.warn('[DBG] walker found node with null nodeName:', node);
    }
    return node;
  };
  return walker;
};
Document.prototype.createNodeIterator = Document.prototype.createTreeWalker;

// ── Import mermaid ─────────────────────────────────────────────────────────
const mermaid = (await import('../node_modules/mermaid/dist/mermaid.core.mjs')).default;

mermaid.initialize({
  startOnLoad: false,
  theme: 'default',
  securityLevel: 'loose',
  suppressErrorRendering: true,
});

// Patch DOMPurify inside mermaid's module scope — since we can't access it
// directly, we patch it via the chunk that uses it:
// DOMPurify.sanitize returns the text unchanged (trusted context, no XSS risk)
const domPurifyModule = await import('../node_modules/dompurify/dist/purify.es.mjs');
const dp = domPurifyModule.default;
// Force passthrough — we're in a trusted context (Typst compile pipeline)
const _origSanitize = dp.sanitize;
dp.sanitize = function(dirty, cfg) {
  if (typeof dirty !== 'string') return '';
  // For trusted content, just return as-is
  return dirty;
};

// ── Test diagrams ──────────────────────────────────────────────────────────
const diagrams = [
  { name: 'flowchart', code: `flowchart TD\n  A[Start] --> B{Decision}\n  B -->|Yes| C[OK]\n  B -->|No| D[End]` },
  { name: 'sequence', code: `sequenceDiagram\n  Alice->>Bob: Hello!\n  Bob-->>Alice: Hi!` },
  { name: 'pie', code: `pie title Fruits\n  "Apple": 40\n  "Banana": 60` },
];

for (const { name, code } of diagrams) {
  try {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { svg } = await mermaid.render(`diagram-${name}`, code, container);
    if (svg && svg.length > 10) {
      console.log(`✓ ${name}: ${svg.length} chars — starts with: ${svg.slice(0, 60).replace(/\n/g,' ')}`);
    } else {
      console.log(`✗ ${name}: got empty/short SVG (len=${svg?.length})`);
    }
  } catch (e) {
    console.error(`✗ ${name}: ${e.message}`);
    console.error(e.stack?.split('\n').slice(1, 8).join('\n'));
  }
}
