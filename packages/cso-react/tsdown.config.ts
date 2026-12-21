import { defineConfig } from 'tsdown';

const sharedNeverBundle = [
  'react',
  'react-dom',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  '@cs-object/core',
  '@base-ui/react',
  /^@base-ui\/react\/.*/,
];

export default defineConfig([
  {
    entry: { index: 'src/index.ts', artifact: 'src/ArtifactCalculator.tsx' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    checks: { moduleLevelDirective: false },
    deps: { neverBundle: sharedNeverBundle, onlyBundle: false },
  },
  {
    entry: { workspace: 'src/workspace/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    checks: { moduleLevelDirective: false },
    deps: { neverBundle: sharedNeverBundle, onlyBundle: false },
  },
  {
    entry: { print: 'src/print.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    deps: { neverBundle: sharedNeverBundle, onlyBundle: [] },
  },
]);
