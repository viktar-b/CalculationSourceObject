#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const template = fileURLToPath(new URL('../template', import.meta.url));
const usage = `Usage: npx create-cs-object <project-name> [--artifact] [--skip-install]
With npm create, pass options after --, for example npm create cs-object my-report -- --artifact.
--artifact      Install a standalone HTML calculator project.
--skip-install  Write the project files and skip setup or the first Artifact build.
`;

function copyTemplate(source: string, target: string) {
  for (const entry of readdirSync(source)) {
    cpSync(join(source, entry), join(target, entry), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  }
}

function createLocalProject(target: string) {
  copyTemplate(template, target);
  return {
    scripts: {
      setup: 'npm install && node scripts/setup.ts',
      dev: 'node scripts/dev.ts',
      cso: 'node scripts/cso.ts',
      calc: 'node scripts/cso.ts calc',
      verify:
        'node scripts/cso.ts calc check --manifest reports.json --bindings',
      'lint:calcs': 'node scripts/cso.ts lint --all',
      build: 'tsc -b && vite build',
      typecheck: 'tsc -b --pretty false',
    },
    dependencies: {
      '@cs-object/cli': '1.2.0',
      '@cs-object/core': '1.2.0',
      '@cs-object/react': '1.2.0',
      '@base-ui/react': '^1.9.0',
      '@fontsource-variable/geist-mono': '^5.3.0',
      '@fontsource-variable/raleway': '^5.3.0',
      '@tailwindcss/vite': '^4',
      'class-variance-authority': '^0.7.1',
      cn: '^0.5.2',
      react: '^19.3.1',
      'react-dom': '^19.3.1',
      tailwindcss: '^4',
      'tw-animate-css': '^1.4.0',
      vite: '^8',
      zod: '^4.6.7',
    },
    devDependencies: {
      '@types/node': '^26',
      '@types/react': '^19',
      '@types/react-dom': '^19',
      '@vitejs/plugin-react': '^6',
      typescript: '^7.1.2',
    },
  };
}

function createArtifactProject(target: string) {
  copyTemplate(
    fileURLToPath(new URL('../artifact-template', import.meta.url)),
    target,
  );
  for (const entry of [
    'calculations',
    'reports.json',
    'brief.md',
    'gitignore',
    '.gitattributes',
  ]) {
    cpSync(join(template, entry), join(target, entry), { recursive: true });
  }
  cpSync(
    fileURLToPath(new URL('./artifact', import.meta.url)),
    join(target, '.cso'),
    {
      recursive: true,
    },
  );
  return {
    scripts: {
      build: 'node .cso/artifact-cli.mjs',
    },
  };
}

const args = process.argv.slice(2);
let destination: string | undefined;
let retry: string | undefined;
try {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    process.stdout.write(usage);
  } else {
    const [name, ...options] = args;
    if (
      !name ||
      !/^[a-z0-9][a-z0-9._-]*$/.test(name) ||
      name.length > 214 ||
      ['node_modules', 'favicon.ico'].includes(name) ||
      options.length !== new Set(options).size ||
      options.some(
        (option) => !['--artifact', '--skip-install'].includes(option),
      )
    )
      throw new Error(usage.trim());
    if (Number(process.versions.node.split('.')[0]) < 24)
      throw new Error('Node.js 24 or newer is required.');
    const target = resolve(name);
    mkdirSync(target); // Exclusive creation preserves existing destinations.
    destination = target;
    const artifact = options.includes('--artifact');
    const config = artifact
      ? createArtifactProject(target)
      : createLocalProject(target);
    renameSync(join(target, 'gitignore'), join(target, '.gitignore'));
    writeFileSync(
      join(target, 'package.json'),
      `${JSON.stringify(
        {
          name,
          version: '1.0.0',
          private: true,
          type: 'module',
          engines: { node: '>=24' },
          ...config,
        },
        null,
        2,
      )}\n`,
    );
    if (!options.includes('--skip-install')) {
      retry = artifact ? 'build' : 'setup';
      const npmPath = process.env.npm_execpath;
      const result = spawnSync(
        npmPath ? process.execPath : 'npm',
        [...(npmPath ? [npmPath] : []), 'run', retry],
        {
          cwd: target,
          stdio: 'inherit',
          shell: !npmPath && process.platform === 'win32',
        },
      );
      if (result.error || result.status !== 0)
        throw new Error(result.error?.message ?? `Project ${retry} failed.`);
    }
    const next = artifact
      ? 'Edit the calculations and run npm run build to generate artifact.html.'
      : `${options.includes('--skip-install') ? 'npm run setup\n' : ''}npm run dev`;
    process.stdout.write(`Created ${name}.\n\ncd ${name}\n${next}\n`);
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  if (destination)
    process.stderr.write(
      `Your project remains at ${destination}.\n${retry ? `Run npm run ${retry} in that directory to retry.\n` : ''}`,
    );
  process.exitCode = 1;
}
