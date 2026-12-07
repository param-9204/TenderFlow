// Renders docs/diagrams/*.mmd to SVG next to each source. docs/flow.md keeps its Mermaid blocks (GitHub renders them).
// Usage: npm run docs:diagrams   (first run downloads @mermaid-js/mermaid-cli and a headless Chrome)
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const dir = 'docs/diagrams';

for (const f of readdirSync(dir).filter((x) => x.endsWith('.mmd'))) {
  const out = join(dir, f.replace(/\.mmd$/, '.svg'));
  console.log(`Rendering ${f} -> ${out}`);
  execFileSync('npx', ['-y', '@mermaid-js/mermaid-cli@11.4.2', '-i', join(dir, f), '-o', out, '-t', 'neutral', '-b', 'white'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}
