import { copyFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: { index: 'src/index.ts', artifact: 'src/ArtifactCalculator.tsx' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    external: ['react', 'react-dom', '@cs-object/core'],
    noExternal: ['@base-ui/react', /^@base-ui\/react\/.*/],
  },
  {
    entry: { workspace: 'src/workspace/index.ts' },
    format: ['esm', 'cjs'],
    dts: true,
    clean: false,
    splitting: false,
    external: [
      'react',
      'react-dom',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      '@cs-object/core',
      '@base-ui/react',
      /^@base-ui\/react\/.*/,
    ],
    onSuccess: () =>
      copyFile('src/workspace-theme.css', 'dist/workspace-theme.css'),
  },
]);
