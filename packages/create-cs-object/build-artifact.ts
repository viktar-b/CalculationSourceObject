import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const resolvePackage = createRequire(import.meta.url).resolve;
const core = resolvePackage('@cs-object/core/package.json');
const react = resolvePackage('@cs-object/react/package.json');
const dom = resolvePackage('react-dom/package.json');
const baseUi = resolvePackage('@base-ui/react/package.json');
const coreDependency = createRequire(core).resolve;
const baseUiDependency = createRequire(baseUi).resolve;
const baseUiUtils = baseUiDependency('@base-ui/utils/package.json');
const floatingReact = baseUiDependency('@floating-ui/react-dom/package.json');
const floatingDom = createRequire(floatingReact).resolve(
  '@floating-ui/dom/package.json',
);
const floatingCore = createRequire(floatingDom).resolve(
  '@floating-ui/core/package.json',
);
const files = [
  join(dirname(core), 'NOTICE'),
  join(dirname(core), 'LICENSE'),
  join(dirname(coreDependency('zod/package.json')), 'LICENSE'),
  join(dirname(coreDependency('@noble/hashes/utils.js')), 'LICENSE'),
  join(dirname(resolvePackage('react/package.json')), 'LICENSE'),
  join(dirname(dom), 'LICENSE'),
  join(
    dirname(createRequire(dom).resolve('scheduler/package.json')),
    'LICENSE',
  ),
  join(dirname(react), 'THIRD_PARTY_NOTICES.txt'),
  join(dirname(baseUi), 'LICENSE'),
  join(dirname(baseUiUtils), 'LICENSE'),
  join(dirname(baseUiDependency('@babel/runtime/package.json')), 'LICENSE'),
  join(
    dirname(baseUiDependency('use-sync-external-store/package.json')),
    'LICENSE',
  ),
  join(
    dirname(createRequire(baseUiUtils).resolve('reselect/package.json')),
    'LICENSE',
  ),
  join(dirname(floatingReact), 'LICENSE'),
  join(dirname(floatingDom), 'LICENSE'),
  join(dirname(floatingCore), 'LICENSE'),
  join(dirname(baseUiDependency('@floating-ui/utils/package.json')), 'LICENSE'),
  resolvePackage('@fontsource-variable/geist-mono/LICENSE'),
  resolvePackage('@fontsource-variable/raleway/LICENSE'),
];
const notices = [
  ...new Set(files.map((path) => readFileSync(path, 'utf8'))),
].join('\n');
const banner = { js: `/*!\n${notices}\n*/` };

await Promise.all([
  build({
    entryPoints: { artifact: 'src/artifact-browser.ts' },
    bundle: true,
    platform: 'browser',
    format: 'iife',
    outdir: 'dist/artifact/browser',
    target: 'es2022',
    banner,
    minify: true,
    loader: { '.woff2': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'inline',
  }),
  build({
    entryPoints: ['src/artifact-cli.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: 'dist/artifact/artifact-cli.mjs',
    target: 'node20',
    banner,
    minify: true,
  }),
]);
