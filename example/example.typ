#import "../typst/lib.typ": mermaid, mermaid-file

= Typst + Mermaid.js Example

This document demonstrates rendering real Mermaid.js diagrams in Typst
using the #raw("typst-mermaid") CLI wrapper.

== Inline Sequence Diagram

#mermaid(```
sequenceDiagram
    participant Alice
    participant Bob
    Alice->>Bob: Hello Bob, how are you?
    Bob-->>Alice: Great!
    Alice->>Bob: See you around!
```.text)

== Diagram from File

// read() resolves relative to this file, so "flowchart.mmd" finds example/flowchart.mmd
#mermaid-file(read("flowchart.mmd"), width: 80%)

== Pie Chart with Theme

#mermaid(```
pie title Programming Languages
    "Rust" : 42
    "Go" : 28
    "TypeScript" : 20
    "Other" : 10
```.text, theme: "forest")
