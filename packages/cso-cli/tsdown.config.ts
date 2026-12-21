import { defineConfig } from 'tsdown';

export default defineConfig([
  {
    entry: ['src/cli.ts', 'src/development.ts', 'src/artifact.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    dts: false,
    clean: false,
    fixedExtension: false,
    deps: {
      neverBundle: [
        '@cs-object/core',
        '@cs-object/react',
        'react',
        'react-dom/server',
        'playwright',
      ],
      onlyBundle: ['zod'],
    },
  },
  {
    entry: ['src/server.ts', 'src/pdf-api.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'node20',
    dts: true,
    clean: false,
    fixedExtension: false,
    deps: {
      neverBundle: [
        '@cs-object/core',
        '@cs-object/react',
        'react',
        'react-dom/server',
        'playwright',
      ],
      onlyBundle: ['zod'],
    },
  },
  {
    entry: { 'print-helper': 'src/print-helper.ts' },
    format: ['iife'],
    platform: 'browser',
    target: 'es2022',
    dts: false,
    clean: false,
    outputOptions: { entryFileNames: '[name].js' },
    deps: {
      alwaysBundle: ['@cs-object/react', /^@cs-object\/react\//],
      onlyBundle: false,
    },
  },
]);
