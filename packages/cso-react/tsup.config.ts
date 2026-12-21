import { defineConfig } from 'tsup';

const sharedExternal = [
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
    external: sharedExternal,
  },
  {
    entry: { workspace: 'src/workspace/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    splitting: false,
    external: sharedExternal,
  },
  {
    entry: { print: 'src/print.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    splitting: false,
    external: sharedExternal,
  },
]);
