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
