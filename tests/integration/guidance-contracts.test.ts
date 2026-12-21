import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CalculationSourceObjectSchema,
  ExecutionResponseSchema,
  PreparedDocumentSchema,
} from '@cs-object/core';
import { afterEach, describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(root, 'packages/cso-cli/dist/cli.js');
const initializerCli = join(root, 'packages/create-cs-object/dist/cli.js');
const repoCli = join(root, 'scripts/repo-cli.ts');
const tsxCli = join(root, 'node_modules/tsx/dist/cli.mjs');
const python =
  process.env.PYTHON ??
  join(
    root,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function readLf(filePath: string): string {
  return readFileSync(filePath, 'utf8').replaceAll('\r\n', '\n');
}

function runCommand(
  command: string,
  args: string[],
  options: {
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
  } = {},
) {
  return spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: 'utf8',
    env: options.env ?? { ...process.env, PYTHON: python },
    maxBuffer: 32 * 1024 * 1024,
  });
}

function extractFlags(text: string): Set<string> {
  return new Set(
    [...text.matchAll(/(?:^|[\s[|(])(--[a-z][a-z0-9-]*)/g)].map(
      (match) => match[1] ?? '',
    ),
  );
}

function extractCommandSnippets(markdown: string): string[] {
  const snippets: string[] = [];
  const fenceRe = /^```(?:sh|bash|powershell|ps1)[ \t]*\n([\s\S]*?)^```/gm;
  for (const match of markdown.matchAll(fenceRe)) {
    const joined = (match[1] ?? '').replace(/\\\n[ \t]*/g, ' ');
    for (const line of joined.split('\n')) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) snippets.push(trimmed);
    }
  }
  const withoutFences = markdown.replace(/^```[\s\S]*?^```/gm, '');
  for (const match of withoutFences.matchAll(/`([^`\n]+)`/g)) {
    const token = (match[1] ?? '').trim();
    if (token) snippets.push(token);
  }
  return snippets;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function extractH2Section(
  markdown: string,
  heading: string,
): string | undefined {
  const lines = markdown.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) return undefined;
  const end = lines.findIndex(
    (line, index) => index > start && line.startsWith('## '),
  );
  return lines.slice(start + 1, end === -1 ? lines.length : end).join('\n');
}

describe('guidance executable contract parity', () => {
  test('docs/contracts.md version matrix matches live @cs-object/core Zod schemas', () => {
    const contractsMd = readLf(join(root, 'docs/contracts.md'));
    const sectionBody = extractH2Section(
      contractsMd,
      'Protocol, schema, and document versions',
    );
    expect(sectionBody).toBeDefined();
    const tableLines = (sectionBody ?? '')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .slice(2); // skip header and separator rows
    expect(tableLines.length).toBeGreaterThanOrEqual(5);

    const docProtocolVersions = new Set<string>();
    const docSchemaVersions = new Set<string>();
    const docDocumentVersions = new Set<string>();
    for (const line of tableLines) {
      const cells = line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      for (const m of (cells[1] ?? '').matchAll(/`(\d+)`/g)) {
        docProtocolVersions.add(m[1] ?? '');
      }
      for (const m of (cells[2] ?? '').matchAll(/`(\d+\.\d+\.\d+)`/g)) {
        docSchemaVersions.add(m[1] ?? '');
      }
      for (const m of (cells[3] ?? '').matchAll(/`(\d+)`/g)) {
        docDocumentVersions.add(m[1] ?? '');
      }
    }

    const protocolOptions = new Set(
      ExecutionResponseSchema.options.flatMap((variant) => [
        ...variant.shape.protocolVersion.options,
      ]),
    );
    const schemaOptions = new Set(
      CalculationSourceObjectSchema.shape.schemaVersion.options,
    );
    const documentOptions = new Set(
      PreparedDocumentSchema.shape.documentVersion.options,
    );

    expect([...docProtocolVersions].sort()).toEqual(
      [...protocolOptions].sort(),
    );
    expect([...docSchemaVersions].sort()).toEqual([...schemaOptions].sort());
    expect([...docDocumentVersions].sort()).toEqual(
      [...documentOptions].sort(),
    );
  });

  test('template guidance npm run scripts exist in generated local and artifact package.json', () => {
    const dir = makeTempDir('cso-guidance-tpl-scripts-');
    const localDir = join(dir, 'local-proj');
    const artifactDir = join(dir, 'artifact-proj');

    const localInit = runCommand(
      process.execPath,
      [initializerCli, 'local-proj', '--skip-install'],
      { cwd: dir },
    );
    expect(localInit.status, localInit.stderr).toBe(0);
    const artifactInit = runCommand(
      process.execPath,
      [initializerCli, 'artifact-proj', '--artifact', '--skip-install'],
      { cwd: dir },
    );
    expect(artifactInit.status, artifactInit.stderr).toBe(0);

    const npmRunRe = /\bnpm(?:\.cmd)?\s+run\s+([a-zA-Z0-9:_-]+)/g;
    const cases: {
      readonly pkgDir: string;
      readonly docs: readonly string[];
    }[] = [
      {
        pkgDir: localDir,
        docs: [
          'packages/create-cs-object/template/AGENTS.md',
          'packages/create-cs-object/template/authoring.md',
          'packages/create-cs-object/template/README.md',
        ],
      },
      {
        pkgDir: artifactDir,
        docs: [
          'packages/create-cs-object/artifact-template/AGENTS.md',
          'packages/create-cs-object/artifact-template/README.md',
        ],
      },
    ];

    for (const item of cases) {
      const pkg = JSON.parse(readLf(join(item.pkgDir, 'package.json'))) as {
        scripts?: Record<string, string>;
      };
      const scripts = new Set(Object.keys(pkg.scripts ?? {}));
      let checked = 0;
      for (const relDoc of item.docs) {
        const content = readLf(join(root, relDoc));
        for (const match of content.matchAll(npmRunRe)) {
          const script = match[1] ?? '';
          checked += 1;
          expect(
            scripts.has(script),
            `${relDoc} references unknown generated script 'npm run ${script}' (available: ${[...scripts].join(', ')})`,
          ).toBe(true);
        }
      }
      expect(checked).toBeGreaterThan(0);
    }
  });

  test('cso, calc, lib, and repo subcommands and flags in guidance match real CLI --help', () => {
    const csoHelpCache = new Map<string, string>();
    const getCsoHelp = (subcommand?: string): string => {
      const key = subcommand ?? '__root__';
      const cached = csoHelpCache.get(key);
      if (cached !== undefined) return cached;
      const args = subcommand ? [cli, subcommand, '--help'] : [cli, '--help'];
      const res = runCommand(process.execPath, args);
      expect(res.status, `cso ${subcommand ?? ''} --help: ${res.stderr}`).toBe(
        0,
      );
      let text = res.stdout;
      if (subcommand === 'authoring') {
        const pyHelp = runCommand(python, [
          '-I',
          '-X',
          'utf8',
          '-m',
          'cso_python',
          'authoring',
          '--help',
        ]);
        expect(pyHelp.status, pyHelp.stderr).toBe(0);
        text = `${text}\n${pyHelp.stdout}`;
      }
      csoHelpCache.set(key, text);
      return text;
    };

    const rootHelp = getCsoHelp();
    const validCsoCommands = new Set(
      (/Usage: cso <([^>]+)>/.exec(rootHelp)?.[1]?.split('|') ?? []).filter(
        Boolean,
      ),
    );
    expect(validCsoCommands.size).toBeGreaterThanOrEqual(9);

    const calcHelp = getCsoHelp('calc');
    const validCalcSubcommands = new Set(
      (
        /Usage: cso calc <([^>]+)>/.exec(calcHelp)?.[1]?.split('|') ?? []
      ).filter(Boolean),
    );

    const libHelpRes = runCommand(process.execPath, [
      tsxCli,
      repoCli,
      'lib',
      '--help',
    ]);
    expect(libHelpRes.status, libHelpRes.stderr).toBe(0);
    const libHelp = libHelpRes.stdout;
    const validLibSubcommands = new Set(
      (
        /Usage: npm run lib -- <([^>]+)>/.exec(libHelp)?.[1]?.split('|') ?? []
      ).filter(Boolean),
    );
    const validLibFlags = extractFlags(libHelp);

    const repoHelpRes = runCommand(process.execPath, [
      tsxCli,
      repoCli,
      'repo',
      '--help',
    ]);
    expect(repoHelpRes.status, repoHelpRes.stderr).toBe(0);
    const repoHelp = repoHelpRes.stdout;
    const validRepoSubcommands = new Set(
      (
        /Usage: npm run repo -- <([^>]+)>/.exec(repoHelp)?.[1]?.split('|') ?? []
      ).filter(Boolean),
    );
    const validRepoFlags = extractFlags(repoHelp);

    const guidanceFiles = [
      'AGENTS.md',
      '.agents/README.md',
      ...readdirSync(join(root, '.agents/skills'))
        .sort()
        .map((dir) => `.agents/skills/${dir}/SKILL.md`),
      ...readdirSync(join(root, '.agents/workflows'))
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map((name) => `.agents/workflows/${name}`),
      'packages/cso-python/src/cso_python/authoring.md',
      ...readdirSync(
        join(root, 'packages/cso-python/src/cso_python/authoring/references'),
      )
        .filter((name) => name.endsWith('.md'))
        .sort()
        .map(
          (name) =>
            `packages/cso-python/src/cso_python/authoring/references/${name}`,
        ),
      ...readdirSync(
        join(root, 'packages/cso-python/src/cso_python/authoring/skills'),
      )
        .sort()
        .map(
          (dir) =>
            `packages/cso-python/src/cso_python/authoring/skills/${dir}/SKILL.md`,
        ),
      'packages/create-cs-object/template/AGENTS.md',
      'packages/create-cs-object/template/authoring.md',
      'packages/create-cs-object/template/README.md',
      'packages/create-cs-object/artifact-template/AGENTS.md',
      'packages/create-cs-object/artifact-template/README.md',
    ];

    let checkedInvocations = 0;
    const violations: string[] = [];

    for (const rel of guidanceFiles) {
      const snippets = extractCommandSnippets(readLf(join(root, rel)));
      for (const snippet of snippets) {
        // Normalize shorthand forms into canonical invocations.
        const csoMatch =
          /(?:^|\s)(?:npm run cso --|npx --no-install cso|& \$cso|cso)\s+([a-z][a-z0-9-]*)(.*)$/.exec(
            snippet,
          );
        if (csoMatch) {
          const cmd = csoMatch[1] ?? '';
          const rest = csoMatch[2] ?? '';
          if (
            cmd === 'dev-export' ||
            cmd === 'dev-render' ||
            validCsoCommands.has(cmd)
          ) {
            checkedInvocations += 1;
            const subHelp = getCsoHelp(cmd);
            const allowedFlags = new Set([...extractFlags(subHelp), '--help']);
            if (cmd === 'calc') {
              const calcSub = /^\s+([a-z][a-z0-9-]*)/.exec(rest)?.[1];
              if (calcSub && !validCalcSubcommands.has(calcSub)) {
                violations.push(
                  `${rel}: unknown 'cso calc ${calcSub}' in '${snippet}'`,
                );
              }
            }
            for (const flag of extractFlags(rest)) {
              if (!allowedFlags.has(flag)) {
                violations.push(
                  `${rel}: unknown flag '${flag}' for 'cso ${cmd}' in '${snippet}'`,
                );
              }
            }
          } else {
            violations.push(`${rel}: unknown 'cso ${cmd}' in '${snippet}'`);
          }
          continue;
        }

        const calcShortcutMatch =
          /(?:^|\s)npm run calc --\s+([a-z][a-z0-9-]*)(.*)$/.exec(snippet);
        if (calcShortcutMatch) {
          const sub = calcShortcutMatch[1] ?? '';
          const rest = calcShortcutMatch[2] ?? '';
          checkedInvocations += 1;
          if (!validCalcSubcommands.has(sub)) {
            violations.push(
              `${rel}: unknown 'npm run calc -- ${sub}' in '${snippet}'`,
            );
          }
          const allowedFlags = extractFlags(calcHelp);
          for (const flag of extractFlags(rest)) {
            if (!allowedFlags.has(flag)) {
              violations.push(
                `${rel}: unknown flag '${flag}' for 'npm run calc -- ${sub}' in '${snippet}'`,
              );
            }
          }
          continue;
        }

        const libMatch =
          /(?:^|\s)npm run lib --\s+([a-z][a-z0-9/-]*)(.*)$/.exec(snippet);
        if (libMatch) {
          const subSpec = libMatch[1] ?? '';
          const rest = libMatch[2] ?? '';
          for (const sub of subSpec.split('/')) {
            checkedInvocations += 1;
            if (!validLibSubcommands.has(sub)) {
              violations.push(
                `${rel}: unknown 'npm run lib -- ${sub}' in '${snippet}'`,
              );
            }
          }
          for (const flag of extractFlags(rest)) {
            if (!validLibFlags.has(flag)) {
              violations.push(
                `${rel}: unknown flag '${flag}' for 'npm run lib -- ${subSpec}' in '${snippet}'`,
              );
            }
          }
          continue;
        }

        const repoMatch =
          /(?:^|\s)npm run repo --\s+([a-z][a-z0-9-]*)(.*)$/.exec(snippet);
        if (repoMatch) {
          const sub = repoMatch[1] ?? '';
          const rest = repoMatch[2] ?? '';
          checkedInvocations += 1;
          if (!validRepoSubcommands.has(sub)) {
            violations.push(
              `${rel}: unknown 'npm run repo -- ${sub}' in '${snippet}'`,
            );
          }
          for (const flag of extractFlags(rest)) {
            if (!validRepoFlags.has(flag)) {
              violations.push(
                `${rel}: unknown flag '${flag}' for 'npm run repo -- ${sub}' in '${snippet}'`,
              );
            }
          }
        }
      }
    }

    expect(checkedInvocations).toBeGreaterThanOrEqual(30);
    expect(violations).toEqual([]);
  });

  test('every packaged authoring exemplar passes cso calc check --all --layout --lint --strict', () => {
    const examplesDir = join(
      root,
      'packages/cso-python/src/cso_python/authoring/examples',
    );
    const exemplarFiles = readdirSync(examplesDir)
      .filter((name) => name.endsWith('.cso.py'))
      .sort();
    expect(exemplarFiles.length).toBeGreaterThanOrEqual(3);

    const res = runCommand(process.execPath, [
      cli,
      'calc',
      'check',
      '--all',
      '--project-root',
      examplesDir,
      '--layout',
      '--lint',
      '--strict',
      '--json',
    ]);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const payload = JSON.parse(res.stdout) as {
      ok: boolean;
      checked: number;
      results: { path: string; ok: boolean }[];
    };
    expect(payload.ok).toBe(true);
    expect(payload.checked).toBe(exemplarFiles.length);
    expect(payload.results.map((item) => item.path).sort()).toEqual(
      exemplarFiles,
    );
  }, 60_000);

  test('repo rebuild-wheel refuses Python interpreters outside the active checkout by default', () => {
    const outsideDir = makeTempDir('cso-external-venv-');
    const fakePython = join(outsideDir, 'python');
    writeFileSync(fakePython, '#!/bin/sh\nexit 0\n', 'utf8');

    const externalPathRes = runCommand(
      process.execPath,
      [tsxCli, repoCli, 'repo', 'rebuild-wheel'],
      { env: { ...process.env, PYTHON: fakePython } },
    );
    expect(externalPathRes.status).toBe(1);
    expect(externalPathRes.stderr).toContain(
      'Refusing to reinstall cs-object into Python outside this checkout',
    );
    expect(externalPathRes.stderr).toContain('--allow-external-python');

    const barePythonRes = runCommand(
      process.execPath,
      [tsxCli, repoCli, 'repo', 'rebuild-wheel'],
      { env: { ...process.env, PYTHON: 'python3' } },
    );
    expect(barePythonRes.status).toBe(1);
    expect(barePythonRes.stderr).toContain(
      'Refusing to reinstall cs-object into Python outside this checkout',
    );
  });
});
