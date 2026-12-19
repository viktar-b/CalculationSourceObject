import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/cli.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  clean: true,
  async onSuccess() {
    // Include the exact editable workspace in the initializer archive, including --skip-install.
    const resolve = createRequire(import.meta.url).resolve;
    const workspace = dirname(resolve('@cs-object/react/workspace/source'));
    const cli = join(dirname(resolve('@cs-object/cli/package.json')), 'dist');
    const python = dirname(resolve('@cs-object/python-source/package.json'));
    const artifact = 'dist/artifact';
    mkdirSync(artifact, { recursive: true });
    copyFileSync(
      join(cli, 'artifact-cli.mjs'),
      join(artifact, 'artifact-cli.mjs'),
    );
    cpSync(join(cli, 'browser'), join(artifact, 'browser'), {
      recursive: true,
    });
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
    const target = 'dist/workspace';
    mkdirSync(join(target, 'calculation-workspace'), { recursive: true });
    copyFileSync(
      join(workspace, 'CalculationWorkspace.tsx'),
      join(target, 'CalculationWorkspace.tsx'),
    );
    cpSync(join(workspace, 'ui'), join(target, 'ui'), { recursive: true });
    for (const style of ['workspace.css', 'theme.css']) {
      copyFileSync(
        join(workspace, style),
        join(target, 'calculation-workspace', style),
      );
    }
  },
});
