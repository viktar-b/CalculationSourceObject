import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'tsup';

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
// The generated HTML and the standalone builder can each leave the npm package.
const notices = [
  ...new Set(files.map((path) => readFileSync(path, 'utf8'))),
].join('\n');
const banner = { js: `/*!\n${notices}\n*/` };

export default defineConfig([
  {
    entry: { artifact: 'src/artifact-browser.ts' },
    platform: 'browser',
    format: ['iife'],
    outDir: 'dist/artifact/browser',
    outExtension: () => ({ js: '.js' }),
    target: 'es2022',
    clean: false,
    noExternal: [/.*/],
    banner,
    minify: true,
    loader: { '.woff2': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    esbuildOptions(options) {
      options.legalComments = 'inline';
    },
  },
  {
    entry: { 'artifact-cli': 'src/artifact-cli.ts' },
    platform: 'node',
    format: ['esm'],
    outDir: 'dist/artifact',
    outExtension: () => ({ js: '.mjs' }),
    target: 'node20',
    clean: false,
    noExternal: [/.*/],
    banner,
    splitting: false,
    minify: true,
  },
]);
