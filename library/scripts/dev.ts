import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const venvPythonRel =
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

function resolvePython(): string {
  const configured = process.env.PYTHON?.trim();
  if (configured) {
    if (
      (configured.includes('/') || configured.includes('\\')) &&
      !existsSync(configured)
    ) {
      throw new Error(
        `Configured PYTHON interpreter not found at ${configured}.`,
      );
    }
    return configured;
  }
  const candidates = [
    join(project, '.venv', venvPythonRel),
    join(project, '..', '.venv', venvPythonRel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Python interpreter not found. Checked ${candidates.join(' and ')}. Set PYTHON or create the workspace .venv and run "npm run repo -- rebuild-wheel" from the repository root.`,
  );
}

function awaitOrigin(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    const finish = (error?: Error, origin?: string) => {
      clearTimeout(timeout);
      child.off('error', onError);
      child.off('exit', onExit);
      child.stdout?.off('data', onData);
      if (error) reject(error);
      else if (origin) {
        child.stdout?.resume();
        resolve(origin);
      }
    };
    const onError = (error: Error) => finish(error);
    const onExit = (code: number | null) =>
      finish(new Error(`Calculation server exited (${code})`));
    const onData = (chunk: string) => {
      stdout += chunk;
      const match = /CSO dev (http:\/\/127\.0\.0\.1:\d+)/.exec(stdout);
      if (match?.[1]) finish(undefined, match[1]);
    };
    const timeout = setTimeout(
      () => finish(new Error('Calculation server did not start')),
      60_000,
    );
    child.once('error', onError);
    child.once('exit', onExit);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', onData);
  });
}

async function main() {
  const python = resolvePython();
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--port')) {
    throw new Error('Usage: npm run dev -- [--port 0-65535]');
  }
  const spelling = args[1] ?? '5173';
  if (!/^\d+$/.test(spelling) || Number(spelling) > 65535) {
    throw new Error('--port must be an integer between 0 and 65535');
  }
  const port = Number(spelling);
  const require = createRequire(import.meta.url);
  const cli = join(
    dirname(require.resolve('@cs-object/cli/package.json')),
    'dist/cli.js',
  );
  let child: ChildProcess | undefined;
  let vite: Awaited<ReturnType<typeof import('vite').createServer>> | undefined;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    child?.kill('SIGTERM');
    if (vite) void vite.close();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    child = spawn(
      process.execPath,
      [cli, 'dev', '--manifest', 'reports.json', '--port', '0'],
      {
        cwd: project,
        env: { ...process.env, PYTHON: python },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const origin = await awaitOrigin(child);
    child.once('exit', (code) => {
      if (stopping) return;
      process.stderr.write(`Calculation server exited (${code}).\n`);
      process.exitCode = code || 1;
      stop();
    });
    process.env.CSO_API_ORIGIN = origin;
    const { createServer } = await import('vite');
    vite = await createServer({
      root: project,
      server: { host: '127.0.0.1', port, strictPort: port !== 0 },
    });
    await vite.listen();
    const address = vite.httpServer?.address();
    if (!address || typeof address === 'string') {
      throw new Error('Vite has no localhost address');
    }
    process.stdout.write(`CSO dev http://127.0.0.1:${address.port}\n`);
  } catch (error) {
    stop();
    throw error;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
