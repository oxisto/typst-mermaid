// Direct WASM plugin test (no lib.typ wrapper)
// Usage: typst compile example/test-plugin.typ --root .

#let mermaid-plugin = plugin("/plugin/dist/typst_mermaidjs.wasm")

#let render(code, theme: none) = {
  let theme-part = if theme != none { ",\"theme\":\"" + theme + "\"" } else { "" }
  let json = "{\"code\":\"" + code.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\"" + theme-part + "}"
  let svg = mermaid-plugin.render(bytes(json))
  image(svg, format: "svg", width: 100%)
}

= WASM Plugin Test

== Flowchart

#render("flowchart LR\n  A[Start] --> B{Decision}\n  B -->|Yes| C[End]\n  B -->|No| A")

== Sequence Diagram

#render("sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi!")
