import { cp } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', artifact: 'src/ArtifactCalculator.tsx' },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  external: ['react', 'react-dom', '@cs-object/core'],
  onSuccess: () => cp('src/workspace', 'dist/workspace', { recursive: true }),
});
