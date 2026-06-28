/// Typst WASM plugin — renders Mermaid.js diagrams to SVG.
///
/// Typst calls `render(json_bytes)` where json_bytes is a UTF-8 JSON object:
///   { "code": "flowchart LR\n  A --> B", "theme": "default" }
///
/// The plugin returns raw SVG bytes on success, or an error string that Typst
/// surfaces as a compile error.
use wasm_minimal_protocol::wasm_func;

// ── Custom getrandom ──────────────────────────────────────────────────────────
// Typst's plugin host does not provide wasm-bindgen JS imports, so we cannot
// use getrandom's "js" feature.  The "custom" feature (getrandom 0.2) lets us
// register a Rust function that is called in-process — no host import needed.
use core::sync::atomic::{AtomicU64, Ordering};

static RNG_STATE: AtomicU64 = AtomicU64::new(0xdeadbeef_cafebabe_u64);

fn custom_getrandom(buf: &mut [u8]) -> Result<(), getrandom::Error> {
    // Xorshift64* — fast, reasonable quality, deterministic (fine for IDs)
    let mut s = RNG_STATE.load(Ordering::Relaxed);
    for byte in buf.iter_mut() {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        *byte = (s >> 32) as u8;
    }
    RNG_STATE.store(s, Ordering::Relaxed);
    Ok(())
}

getrandom::register_custom_getrandom!(custom_getrandom);

// The JS bundle is baked in at compile time.
// Build it first with: `node js/build.mjs`
const BUNDLE: &str = include_str!("../../js/dist/bundle.js");

#[cfg(target_arch = "wasm32")]
wasm_minimal_protocol::initiate_protocol!();

#[cfg_attr(target_arch = "wasm32", wasm_func)]
pub fn render(input: &[u8]) -> Result<Vec<u8>, String> {
    let input_str = std::str::from_utf8(input).map_err(|e| format!("UTF-8 error: {e}"))?;

    let (code, theme) = parse_input(input_str)?;
    let svg = render_with_boa(&code, theme.as_deref())?;
    Ok(svg.into_bytes())
}

// ── Input parsing ─────────────────────────────────────────────────────────────

/// Minimal JSON parser — avoids pulling in `serde` to keep binary size down.
/// Extracts "code" (required) and "theme" (optional) from a flat JSON object.
fn parse_input(json: &str) -> Result<(String, Option<String>), String> {
    let code = json_str_field(json, "code")
        .ok_or_else(|| "missing \"code\" field in input JSON".to_string())?;
    let theme = json_str_field(json, "theme");
    Ok((code, theme))
}

/// Extract the string value of `"key"` from a JSON object (no nesting needed).
fn json_str_field(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let start = json.find(&needle)? + needle.len();
    let rest = json[start..].trim_start();
    let rest = rest.strip_prefix(':')?.trim_start();
    if rest.starts_with('"') {
        let inner = &rest[1..];
        let mut out = String::new();
        let mut chars = inner.chars();
        loop {
            match chars.next()? {
                '\\' => match chars.next()? {
                    '"'  => out.push('"'),
                    '\\' => out.push('\\'),
                    'n'  => out.push('\n'),
                    'r'  => out.push('\r'),
                    't'  => out.push('\t'),
                    c    => { out.push('\\'); out.push(c); }
                },
                '"' => return Some(out),
                c => out.push(c),
            }
        }
    } else if rest.starts_with("null") {
        None
    } else {
        None
    }
}

// ── Boa rendering ─────────────────────────────────────────────────────────────

fn render_with_boa(code: &str, theme: Option<&str>) -> Result<String, String> {
    use boa_engine::{Context, JsValue, Source};

    let mut ctx = Context::default();

    // Evaluate the bundle — installs DOM shim and globalThis.renderMermaid
    ctx.eval(Source::from_bytes(BUNDLE))
        .map_err(|e| format!("bundle eval error: {e}"))?;

    // Build the JS call: renderMermaid(code, { theme })
    let call_js = build_render_call(code, theme);

    // Call renderMermaid — returns a Promise
    let promise_val = ctx
        .eval(Source::from_bytes(call_js.as_bytes()))
        .map_err(|e| format!("renderMermaid call error: {e}"))?;

    // Drain the micro-task queue.  Each await point in mermaid.render() adds
    // more microtasks, and setTimeout shims add further Promise ticks, so we
    // drain in a loop until the Promise settles or we give up.
    let promise = promise_val
        .as_promise()
        .ok_or("renderMermaid did not return a Promise")?
        .clone();

    use boa_engine::builtins::promise::PromiseState;
    let max_rounds = 1000;
    for _ in 0..max_rounds {
        match promise.state() {
            PromiseState::Fulfilled(_) | PromiseState::Rejected(_) => break,
            PromiseState::Pending => { ctx.run_jobs(); }
        }
    }

    // Check Promise state
    let state = promise.state();
    if let Some(val) = state.as_fulfilled() {
        let v = val.clone();
        return match v {
            JsValue::String(s) => Ok(s.to_std_string_lossy()),
            other => Err(format!("Promise resolved with non-string: {other:?}")),
        };
    }

    // Fallback: read the sync result globals set by the .then() handler
    let result_val = ctx
        .eval(Source::from_bytes(b"globalThis._mermaidResult"))
        .ok();
    if let Some(JsValue::String(s)) = result_val {
        return Ok(s.to_std_string_lossy());
    }

    // Check for error
    let err_val = ctx
        .eval(Source::from_bytes(b"globalThis._mermaidError"))
        .ok();
    let err_str = if let Some(JsValue::String(s)) = err_val {
        s.to_std_string_lossy()
    } else {
        String::new()
    };

    if !err_str.is_empty() {
        Err(format!("Diagram rendering failed: {err_str}"))
    } else {
        Err(format!("Promise still pending after {max_rounds} rounds — async dependency missing in shim"))
    }
}

/// Produce a JS expression that calls globalThis.renderMermaid.
fn build_render_call(code: &str, theme: Option<&str>) -> String {
    let code_json = json_encode_str(code);
    match theme {
        Some(t) => format!(
            r#"globalThis.renderMermaid({code_json}, {{ theme: {t_json} }})"#,
            t_json = json_encode_str(t)
        ),
        None => format!("globalThis.renderMermaid({code_json})"),
    }
}

/// Minimal JSON string encoder (escapes " \ and control chars).
fn json_encode_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"'  => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}
