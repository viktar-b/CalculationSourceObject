import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  dts: false,
  clean: true,
  fixedExtension: false,
  async onSuccess() {
    const resolve = createRequire(import.meta.url).resolve;
    const python = dirname(resolve('@cs-object/python-source/package.json'));
    const artifact = 'dist/artifact';
    mkdirSync(artifact, { recursive: true });
    cpSync(
      join(python, 'src/cso_python'),
      join(artifact, 'python/cso_python'),
      {
        recursive: true,
        filter: (file) => {
          const normalized = file.replaceAll('\\', '/');
          return (
            !normalized.endsWith('__pycache__') &&
            !normalized.endsWith('.pyc') &&
            !normalized.endsWith('/authoring/skills') &&
            !normalized.includes('/authoring/skills/') &&
            !normalized.endsWith('/authoring/examples') &&
            !normalized.includes('/authoring/examples/')
          );
        },
      },
    );
    for (const file of ['LICENSE', 'NOTICE']) {
      copyFileSync(join(python, file), join(artifact, 'python', file));
    }
  },
});
