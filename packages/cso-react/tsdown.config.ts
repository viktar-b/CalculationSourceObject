import { defineConfig } from 'tsdown';

const sharedDeps = {
  neverBundle: [
    'react',
    'react-dom',
    'react/jsx-runtime',
    'react/jsx-dev-runtime',
    '@cs-object/core',
    '@base-ui/react',
    /^@base-ui\/react\/.*/,
  ],
  onlyBundle: false as const,
};

export default defineConfig([
  {
    entry: { index: 'src/index.ts', artifact: 'src/ArtifactCalculator.tsx' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    suppressWarnings: ['MODULE_LEVEL_DIRECTIVE'],
    deps: sharedDeps,
  },
  {
    entry: { workspace: 'src/workspace/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    suppressWarnings: ['MODULE_LEVEL_DIRECTIVE'],
    deps: sharedDeps,
  },
  {
    entry: { print: 'src/print.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    fixedExtension: false,
    deps: sharedDeps,
  },
]);
