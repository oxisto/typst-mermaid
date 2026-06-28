/**
 * Build typst CLI args from Commander option object.
 * Returns { queryArgs, compileArgs } — compile gets all args, query gets a subset.
 */
export function buildTypstArgs(opts, output) {
  const shared = [];
  const compileOnly = [];

  // Default root to cwd so imports like "../typst/lib.typ" can escape the
  // input file's directory but stay within the project root.
  shared.push('--root', opts.root ?? process.cwd());
  if (opts.fontPath) shared.push('--font-path', opts.fontPath);

  // User --input flags (we'll always add mermaid-rendered ourselves)
  if (opts.input) {
    for (const kv of opts.input) {
      shared.push('--input', kv);
    }
  }

  if (opts.format) compileOnly.push('--format', opts.format);
  if (opts.ppi) compileOnly.push('--ppi', opts.ppi);
  if (output) compileOnly.push(output);

  return {
    queryArgs: [...shared],
    compileArgs: [...shared, ...compileOnly],
  };
}
