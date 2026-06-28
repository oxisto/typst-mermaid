// ── Plugin (WASM) ─────────────────────────────────────────────────────────────
// When the plugin WASM is available, we use it directly: no external tool
// or two-pass compilation required.  The plugin is loaded lazily so that
// documents can still import this file when only the CLI path is needed.
#let _plugin = if sys.inputs.at("mermaid-plugin-path", default: "") != "" {
  plugin(sys.inputs.at("mermaid-plugin-path"))
} else {
  none
}

// ── Counter (CLI path) ────────────────────────────────────────────────────────
// When using the CLI wrapper (`typst-mermaid compile`), each diagram is
// pre-rendered to an SVG file. The counter provides stable sequential indices
// that map to those file names: .mermaid-cache/diagram-{n}.svg
#let mermaid-counter = counter("mermaid-diagram")

/// Render a Mermaid.js diagram inline.
///
/// - code (str): Mermaid diagram source
/// - width (length): width of the rendered image (default: 100%)
/// - theme (str, none): Mermaid theme — "default", "forest", "dark", "neutral", or none
/// - background (str): background colour (used by CLI path only; default: "white")
///
/// Two rendering paths are supported automatically:
///
/// 1. *WASM plugin* — pass `--input mermaid-plugin-path=/path/to/mermaidjs.wasm`
///    to `typst compile`. The diagram is rendered in-process; no external tool
///    is needed and no two-pass compilation is required.
///
/// 2. *CLI wrapper* — run `typst-mermaid compile` instead of `typst compile`.
///    The wrapper pre-renders diagrams with mmdc and passes the cache path via
///    `--input mermaid-rendered=true --input mermaid-cache-path=…`.
///
/// When compiled with plain `typst compile` and neither path is active, a
/// styled placeholder is shown instead.
#let mermaid(code, width: 100%, theme: none, background: "white") = {
  // ── Path 1: WASM plugin ──────────────────────────────────────────────────
  if _plugin != none {
    // Build JSON payload: { "code": "...", "theme": "..." }
    // We hand-roll the JSON to avoid a serde dependency in the plugin and keep
    // this file self-contained.
    let json-str = "{\"code\":"
      + "\"" + code.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\""
      + if theme != none { ",\"theme\":\"" + theme + "\"" } else { "" }
      + "}"
    let svg-bytes = _plugin.render(bytes(json-str))
    image.decode(svg-bytes, format: "svg", width: width)
  }

  // ── Path 2: CLI wrapper (two-pass) ───────────────────────────────────────
  else {
    // Emit queryable metadata so `typst eval` can extract the diagram source.
    // This must come before the counter step so the query result index (0-based)
    // aligns with the counter value (1-based) read inside the context block.
    [#metadata((code: code, theme: theme, background: background)) <mermaid-diagram>]

    // Step counter: first diagram → 1, second → 2, …
    mermaid-counter.step()

    context {
      let n = mermaid-counter.get().first()
      // mermaid-cache-path is a root-relative path (starts with /) passed by
      // the typst-mermaid CLI via --input.
      let cache = sys.inputs.at("mermaid-cache-path", default: "/.mermaid-cache")
      let svg-path = cache + "/diagram-" + str(n) + ".svg"

      if sys.inputs.at("mermaid-rendered", default: "false") == "true" {
        image(svg-path, width: width)
      } else {
        // Placeholder shown when compiling without the wrapper
        block(
          width: width,
          stroke: 1pt + rgb("#e8a029"),
          radius: 4pt,
          inset: 10pt,
          fill: rgb("#fff8ee"),
        )[
          #set text(size: 0.75em, fill: rgb("#888888"))
          #strong[Mermaid diagram] — run #raw("typst-mermaid compile") to render \
          #v(4pt)
          #raw(code, lang: "")
        ]
      }
    }
  }
}

/// Render a Mermaid.js diagram from a pre-read file.
///
/// Because Typst resolves `read()` relative to the file where the call
/// appears (not the caller's file), you must call `read()` yourself in your
/// document and pass the result here:
///
///   #mermaid-file(read("my-diagram.mmd"))
///
/// - content (str): diagram source, typically from read("file.mmd")
/// - ..args: forwarded to #mermaid()
#let mermaid-file(content, ..args) = {
  mermaid(content, ..args)
}
