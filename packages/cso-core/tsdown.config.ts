import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  fixedExtension: false,
  deps: {
    neverBundle: ['zod'],
    alwaysBundle: [/^@noble\/hashes(?:\/|$)/],
    onlyBundle: false,
  },
});
