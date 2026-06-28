/// Patch a Typst WASM plugin binary to stub out wasm-bindgen imports.
///
/// Typst's plugin host only provides `typst_env` module imports.  Any other
/// import causes a "cannot find definition" error at load time.
///
/// This tool replaces every function import from the wasm-bindgen shim modules
/// (`__wbindgen_placeholder__`, `__wbindgen_externref_xform__`) with a local
/// stub that returns a zero default for each result type.
///
/// Usage: patch-wasm <input.wasm> <output.wasm>
use walrus::{FunctionBuilder, Module, ValType};
use walrus::ir::{Call, VisitorMut, dfs_pre_order_mut};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("Usage: patch-wasm <input.wasm> <output.wasm>");
        std::process::exit(1);
    }
    let input_path  = &args[1];
    let output_path = &args[2];

    let config = walrus::ModuleConfig::new();
    let mut module = config.parse_file(input_path)
        .unwrap_or_else(|e| panic!("failed to parse {input_path}: {e}"));

    let stub_modules = [
        "__wbindgen_placeholder__",
        "__wbindgen_externref_xform__",
    ];

    // Collect (import_id, old_func_id) for each import we want to stub.
    let to_stub: Vec<(walrus::ImportId, walrus::FunctionId)> = module
        .imports
        .iter()
        .filter(|imp| stub_modules.contains(&imp.module.as_str()))
        .filter_map(|imp| {
            if let walrus::ImportKind::Function(fid) = imp.kind {
                Some((imp.id(), fid))
            } else {
                None
            }
        })
        .collect();

    if to_stub.is_empty() {
        println!("No wasm-bindgen imports found — copying as-is.");
        std::fs::copy(input_path, output_path).expect("copy failed");
        return;
    }

    println!("Stubbing {} wasm-bindgen import(s)…", to_stub.len());

    for (import_id, old_func_id) in to_stub {
        // Look up the function's type signature.
        let ty_id = module.funcs.get(old_func_id).ty();
        let (params, results): (Vec<ValType>, Vec<ValType>) = {
            let ty = module.types.get(ty_id);
            (ty.params().to_vec(), ty.results().to_vec())
        };

        // Build a stub: ignore params, push zero defaults for results.
        let mut builder = FunctionBuilder::new(&mut module.types, &params, &results);
        {
            let mut body = builder.func_body();
            for &result_ty in &results {
                match result_ty {
                    ValType::I32 => { body.i32_const(0); }
                    ValType::I64 => { body.i64_const(0); }
                    ValType::F32 => { body.f32_const(0.0); }
                    ValType::F64 => { body.f64_const(0.0); }
                    ValType::V128 | ValType::Ref(_) => { body.unreachable(); }
                }
            }
        }
        let stub_id = builder.finish(vec![], &mut module.funcs);

        // Replace every Call to old_func_id with a call to stub_id.
        let local_func_ids: Vec<walrus::FunctionId> = module
            .funcs
            .iter_local()
            .filter(|(id, _)| *id != stub_id)
            .map(|(id, _)| id)
            .collect();

        for func_id in local_func_ids {
            let func = module.funcs.get_mut(func_id).kind.unwrap_local_mut();
            let entry = func.entry_block();
            let mut replacer = CallReplacer { old: old_func_id, new: stub_id };
            dfs_pre_order_mut(&mut replacer, func, entry);
        }

        // Delete the import entry.
        module.imports.delete(import_id);
    }

    module.emit_wasm_file(output_path)
        .unwrap_or_else(|e| panic!("failed to write {output_path}: {e}"));

    let in_sz  = std::fs::metadata(input_path).map(|m| m.len()).unwrap_or(0);
    let out_sz = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    println!("Patched WASM written to {output_path}  ({in_sz} → {out_sz} bytes)");
}

struct CallReplacer {
    old: walrus::FunctionId,
    new: walrus::FunctionId,
}

impl VisitorMut for CallReplacer {
    fn visit_call_mut(&mut self, c: &mut Call) {
        if c.func == self.old {
            c.func = self.new;
        }
    }
}
