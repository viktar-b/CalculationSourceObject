import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/cli.ts', 'src/development.ts', 'src/artifact.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    clean: false,
    // Keep the development renderer in its own lazy chunk so verify needs only core.
    splitting: true,
    external: [
      '@cs-object/core',
      '@cs-object/react',
      'react',
      'react-dom/server',
      'playwright',
    ],
  },
  {
    entry: { 'print-helper': 'src/print-helper.ts' },
    format: ['iife'],
    platform: 'browser',
    target: 'es2022',
    outExtension: () => ({ js: '.js' }),
    clean: false,
    splitting: false,
    // Bundle the pure browser comparison-partitioning helpers from @cs-object/react/print.
    noExternal: ['@cs-object/react', /^@cs-object\/react\//],
  },
]);
