import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BoundPreparedDocumentSchema,
  CommandReportSchema,
  ExecutionResponseSchema,
  executionBindingFrom,
  PreparedDocumentSchema,
  sourceClosureHash,
} from '@cs-object/core';
import { z } from 'zod';

const root = fileURLToPath(new URL('..', import.meta.url));
const cliEntry = join(root, 'packages/cso-cli/dist/cli.js');
const excludedDirectories = new Set([
  '_cso_bindings',
  '__pycache__',
  'generated',
  'pdfs',
]);

const EvidenceLocatorSchema = z.object({
  path: z.string().min(1),
  sha256: z.string().min(1),
});

function ensureCliBuilt(): void {
  if (statSync(cliEntry, { throwIfNoEntry: false })?.isFile()) {
    return;
  }
  const npmEntry = process.env.npm_execpath;
  const useNpmExecPath =
    typeof npmEntry === 'string' &&
    isAbsolute(npmEntry) &&
    statSync(npmEntry, { throwIfNoEntry: false })?.isFile();
  const command = useNpmExecPath
    ? process.execPath
    : process.platform === 'win32'
      ? (process.env.ComSpec ?? 'cmd.exe')
      : 'npm';
  const args = useNpmExecPath
    ? [npmEntry, 'run', 'build', '--workspace', '@cs-object/cli']
    : process.platform === 'win32'
      ? ['/d', '/s', '/c', 'npm.cmd', 'run', 'build', '--workspace', '@cs-object/cli']
      : ['run', 'build', '--workspace', '@cs-object/cli'];
  const build = spawnSync(command, args, {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
    shell: false,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (build.error) {
    throw build.error;
  }
  if (build.signal) {
    throw new Error(`CLI build process terminated by ${build.signal}`);
  }
  if (build.status !== 0) {
    const detail = (build.stderr || build.stdout).trim();
    throw new Error(
      `CLI build failed with exit code ${build.status ?? 1}${detail ? `: ${detail}` : ''}`,
    );
  }
  if (!statSync(cliEntry, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      `Built CLI not found at ${cliEntry} after building @cs-object/cli.`,
    );
  }
}

export function prepareDemoExamples({
  directory,
  sourceDirectory = join(root, 'examples/two-panel'),
}: {
  readonly directory: string;
  readonly sourceDirectory?: string;
}): string {
  ensureCliBuilt();

  const source = join(directory, 'source');
  const prepared = join(directory, 'prepared');
  const receipts = join(directory, 'receipts');
  cpSync(sourceDirectory, source, {
    recursive: true,
    filter: (path) => !excludedDirectories.has(basename(path)),
  });
  mkdirSync(prepared);
  mkdirSync(receipts);

  const bindings = spawnSync(process.execPath, [cliEntry, 'bindings', source], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (bindings.error || bindings.status !== 0) {
    throw new Error('Canonical example bindings could not be generated');
  }

  const id = 'two-panel-width-2';
  const sourcePath = join(source, 'estimate.cso.py');
  const renderDirectory = join(directory, 'render');
  mkdirSync(renderDirectory);

  try {
    const htmlOut = join(renderDirectory, `${id}.html`);
    const htmlResult = spawnSync(
      process.execPath,
      [
        cliEntry,
        'html',
        sourcePath,
        '--function',
        'estimate',
        '--input',
        'width=2',
        '--reference',
        join(source, 'reference.json'),
        '--out',
        htmlOut,
        '--format',
        'json',
      ],
      {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (htmlResult.error) {
      throw htmlResult.error;
    }
    if (htmlResult.status !== 0) {
      throw new Error(
        `${id}: canonical verification failed: ${htmlResult.stdout.trim() || htmlResult.stderr.trim() || `exit code ${htmlResult.status}`}`,
      );
    }

    const verification = CommandReportSchema.parse(
      JSON.parse(htmlResult.stdout),
    );
    if (
      !verification.ok ||
      verification.checks.independentReferenceAgreement.status !== 'passed'
    ) {
      throw new Error(
        `${id}: the canonical reference did not pass. Review source changes and reference bindings before regenerating.`,
      );
    }

    const locatorLine = htmlResult.stderr
      .split(/\r?\n/)
      .find((line) => line.startsWith('CSO evidence '));
    if (!locatorLine) {
      throw new Error(`${id}: missing CLI evidence locator`);
    }
    const locator = EvidenceLocatorSchema.parse(
      JSON.parse(locatorLine.slice('CSO evidence '.length)),
    );
    const evidenceDirectory = dirname(locator.path);
    const executionBytes = readFileSync(
      join(evidenceDirectory, 'execution.json'),
    );
    const preparedBytes = readFileSync(
      join(evidenceDirectory, 'prepared.json'),
    );
    const executionResponse = ExecutionResponseSchema.parse(
      JSON.parse(executionBytes.toString('utf8')),
    );
    if (!executionResponse.ok) {
      throw new Error(`${id}: retained execution evidence is not ok`);
    }
    const document = PreparedDocumentSchema.parse(
      JSON.parse(preparedBytes.toString('utf8')),
    );
    BoundPreparedDocumentSchema.parse({
      execution: executionResponse.execution,
      document,
    });

    const { sourceManifest } = executionResponse.execution;
    const binding = executionBindingFrom(executionResponse.execution);
    if (sourceClosureHash(sourceManifest) !== binding.sourceClosureHash) {
      throw new Error(`${id}: source closure hash mismatch`);
    }
    const files = sourceManifest.map((file) => {
      const code = readFileSync(join(source, file.moduleId), 'utf8');
      if (
        createHash('sha256').update(code, 'utf8').digest('hex') !== file.sha256
      ) {
        throw new Error(
          `${id}: Python source bytes changed after verification: ${file.moduleId}`,
        );
      }
      return { ...file, code };
    });
    const pythonSource = { version: '1', binding, files };

    writeFileSync(
      join(prepared, `${id}.source.json`),
      `${JSON.stringify(pythonSource)}\n`,
    );
    writeFileSync(join(prepared, `${id}.prepared.json`), preparedBytes);
    writeFileSync(join(receipts, `${id}.execution.json`), executionBytes);
    writeFileSync(
      join(receipts, `${id}.verification.json`),
      Buffer.from(htmlResult.stdout, 'utf8'),
    );
    return prepared;
  } finally {
    rmSync(renderDirectory, { recursive: true, force: true });
  }
}
