import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/**
 * Use `typst eval` to extract all mermaid diagram metadata from the document.
 * Returns an array of objects: { code, theme, background } in document order.
 */
export async function queryDiagrams(inputFile, queryArgs = []) {
  // typst eval expression: collect values of all <mermaid-diagram> metadata elements
  const expression = 'query(<mermaid-diagram>).map(it => it.value)';

  const args = [
    'eval',
    expression,
    '--in', inputFile,
    ...queryArgs,
  ];

  let stdout;
  try {
    ({ stdout } = await execFileAsync('typst', args));
  } catch (err) {
    throw new Error(`typst eval failed:\n${err.stderr || err.message}`);
  }

  const result = JSON.parse(stdout.trim() || '[]');
  return Array.isArray(result) ? result : [];
}
