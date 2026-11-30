import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', artifact: 'src/ArtifactCalculator.tsx' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  external: ['react', 'react/jsx-runtime', '@cs-object/core'],
});
