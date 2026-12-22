import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PLUGIN = resolve('server/plugin/software-factory-board');

function newestBundled() {
  const root = join(tmpdir(), 'claude', 'bundled-skills');
  if (!existsSync(root)) return null;
  const found = readdirSync(root)
    .flatMap((version) => {
      const dir = join(root, version);
      return readdirSync(dir).map((hash) => join(dir, hash, 'plugin-authoring', 'types', 'claude-code.d.ts'));
    })
    .filter(existsSync);
  return found.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}

function typesFile() {
  const laid = join(PLUGIN, '.claude-plugin/types/claude-code/index.d.ts');
  return existsSync(laid) ? laid : newestBundled();
}

function tsconfigFor(types) {
  const dir = mkdtempSync(join(tmpdir(), 'software-factory-tsc-'));
  const tsconfig = join(dir, 'tsconfig.json');
  writeFileSync(
    tsconfig,
    JSON.stringify({
      compilerOptions: {
        target: 'es2023',
        lib: ['es2023'],
        types: [],
        module: 'esnext',
        moduleResolution: 'bundler',
        strict: true,
        noUncheckedIndexedAccess: true,
        noEmit: true,
        skipLibCheck: true,
        jsx: 'react',
        jsxFactory: 'h',
        jsxFragmentFactory: 'Fragment',
      },
      files: [types],
      include: [join(PLUGIN, 'hooks'), join(PLUGIN, 'types'), join(PLUGIN, 'tests')].map((p) => `${p.replaceAll('\\', '/')}/**/*`),
    }),
  );
  return tsconfig;
}

function compile(tsconfig) {
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', tsconfig], { stdio: 'inherit' });
}

function main() {
  const types = typesFile();
  if (!types) {
    console.error('No claude-code.d.ts found: load the plugin-authoring skill or the plugin once, then run this again.');
    process.exit(1);
  }
  try {
    compile(tsconfigFor(types));
  } catch {
    process.exit(2);
  }
  console.log(`typecheck passed against ${types}`);
}

main();
