import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const source = resolve(process.argv[2]);
const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixture');
const run = (command, args, cwd) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
const head = run('git', ['rev-parse', 'HEAD'], source).trim();
assert.equal(head, '55d64f119dfd694bbd4c5031fc4a97862c7e5c8b');
assert.equal(
  run(
    'git',
    [
      'status',
      '--porcelain',
      '--',
      'packages',
      'tsconfig.base.json',
      'package-lock.json',
    ],
    source
  ).trim(),
  ''
);
const npmCli =
  process.env.npm_execpath ||
  join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
assert(existsSync(npmCli), 'Pass npm_execpath pointing to npm-cli.js');
const vendor = join(dir, 'vendor');
mkdirSync(vendor, { recursive: true });
const deps = {};
for (const name of [
  'contracts',
  'ui',
  'sdk',
  'application',
  'kernel',
  'runtime',
  'scaffolder',
  'ui-svelte',
]) {
  const cwd = join(source, 'packages', name);
  const args = [
    join(source, 'node_modules/typescript/lib/tsc.js'),
    '-p',
    'tsconfig.json',
  ];
  if (name === 'ui-svelte')
    args.push('--emitDeclarationOnly', '--outDir', 'dist');
  console.log('Building', name);
  try {
    run(process.execPath, args, cwd);
  } catch (error) {
    console.error(String(error.stdout));
    throw error;
  }
  const [archive] = JSON.parse(
    run(
      process.execPath,
      [
        npmCli,
        'pack',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        vendor,
      ],
      cwd
    )
  );
  deps[archive.name] = 'file:vendor/' + archive.filename;
}
const tools = JSON.parse(
  readFileSync(join(source, 'package-lock.json'))
).packages;
const version = (name) => tools['node_modules/' + name].version;
Object.assign(deps, { svelte: version('svelte'), zod: version('zod') });
const devDependencies = Object.fromEntries(
  ['vite', '@sveltejs/vite-plugin-svelte', 'puppeteer-core'].map((k) => [
    k,
    version(k),
  ])
);
writeFileSync(
  join(dir, 'package.json'),
  JSON.stringify(
    {
      name: 'vtrade-foundry-qualification',
      private: true,
      type: 'module',
      scripts: { build: 'vite build' },
      dependencies: deps,
      devDependencies,
    },
    null,
    2
  ) + '\n'
);
