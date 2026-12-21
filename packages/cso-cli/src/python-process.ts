import { spawn, spawnSync } from 'node:child_process';

export type PythonProcessRequest = {
  command:
    | 'execute'
    | 'execute-batch'
    | 'describe'
    | 'bindings'
    | 'export'
    | 'artifact-plan'
    | 'authoring'
    | 'catalog'
    | 'lint';
  args: string[];
  /** Use the initializer's bundled Python library in an isolated interpreter. */
  moduleDirectory?: string;
  maxBuffer: number;
  timeout?: number;
  killSignal?: NodeJS.Signals;
  signal?: AbortSignal;
};

export interface PythonProcessResult {
  readonly pid: number;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error?: Error;
}

export const DEFAULT_NDJSON_MAX_LINE_BYTES = 32 * 1024 * 1024;
export const DEFAULT_NDJSON_MAX_STDERR_BYTES = 4 * 1024 * 1024;
export const DEFAULT_BATCH_TIMEOUT_MS = 60_000;

export interface PythonNdjsonStreamRequest {
  readonly command: PythonProcessRequest['command'];
  readonly args: string[];
  readonly stdinPayload: string | Buffer;
  readonly moduleDirectory?: string;
  readonly maxLineBytes?: number;
  readonly maxStderrBytes?: number;
  readonly timeout?: number;
  readonly killSignal?: NodeJS.Signals;
  readonly signal?: AbortSignal;
  readonly onLine: (line: string) => void;
}

export interface PythonNdjsonStreamResult {
  readonly pid: number;
  readonly stderr: Buffer;
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error?: Error;
}

const MAX_TIMER_MS = 2_147_483_647;

export function isolatedEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  for (const key of ['PYTHONPATH', 'PYTHONHOME', 'NODE_PATH'])
    Reflect.deleteProperty(environment, key);
  return environment;
}

function pythonInvocation({
  command,
  args,
  moduleDirectory,
}: Pick<PythonProcessRequest, 'command' | 'args' | 'moduleDirectory'>): {
  executable: string;
  argv: string[];
} {
  const entrypoint = moduleDirectory
    ? [
        '-S',
        '-c',
        [
          'import sys',
          'if sys.version_info < (3, 11): sys.exit("The Artifact builder requires Python 3.11 or newer.")',
          'sys.path.insert(0, sys.argv.pop(1))',
          'from cso_python.__main__ import main',
          'sys.exit(main())',
        ].join('\n'),
        moduleDirectory,
      ]
    : ['-m', 'cso_python'];
  const executable =
    process.env.PYTHON?.trim() ||
    (moduleDirectory && process.platform === 'win32' ? 'python' : 'python3');
  return {
    executable,
    argv: ['-I', '-X', 'utf8', ...entrypoint, command, ...args],
  };
}

function makeProcessError(
  message: string,
  code: string,
): NodeJS.ErrnoException {
  const error = new Error(message) as NodeJS.ErrnoException;
  error.code = code;
  return error;
}

function scheduleDeadline(ms: number, onTimeout: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;
  const deadline = Date.now() + ms;
  const arm = () => {
    if (cancelled) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      onTimeout();
      return;
    }
    timer = setTimeout(arm, Math.min(remaining, MAX_TIMER_MS));
  };
  arm();
  return () => {
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}

export function runPythonProcess({
  command,
  args,
  moduleDirectory,
  ...limits
}: Omit<PythonProcessRequest, 'signal'>) {
  const { executable, argv } = pythonInvocation({
    command,
    args,
    moduleDirectory,
  });
  try {
    return spawnSync(executable, argv, {
      env: isolatedEnvironment(),
      ...limits,
    });
  } catch (error) {
    return {
      pid: 0,
      output: [],
      stdout: Buffer.alloc(0),
      stderr: Buffer.alloc(0),
      status: null,
      signal: null,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

export function runPythonProcessAsync({
  command,
  args,
  moduleDirectory,
  maxBuffer,
  timeout,
  killSignal,
  signal,
}: PythonProcessRequest): Promise<PythonProcessResult> {
  const { executable, argv } = pythonInvocation({
    command,
    args,
    moduleDirectory,
  });
  if (signal?.aborted) {
    const error =
      signal.reason instanceof Error
        ? signal.reason
        : makeProcessError('Python process aborted', 'ABORT_ERR');
    return Promise.resolve({
      pid: 0,
      stdout: Buffer.alloc(0),
      stderr: Buffer.alloc(0),
      status: null,
      signal: null,
      error,
    });
  }
  return new Promise<PythonProcessResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(executable, argv, {
        env: isolatedEnvironment(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        pid: 0,
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
        status: null,
        signal: null,
        error: error instanceof Error ? error : new Error(String(error)),
      });
      return;
    }

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let failure: Error | undefined;
    let settled = false;
    let killed = false;
    let cancelDeadline: (() => void) | undefined;
    const effectiveKillSignal = killSignal ?? 'SIGTERM';

    const cleanup = () => {
      cancelDeadline?.();
      cancelDeadline = undefined;
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (
      status: number | null,
      exitSignal: NodeJS.Signals | null,
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        pid: child.pid ?? 0,
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
        status,
        signal: exitSignal,
        ...(failure ? { error: failure } : {}),
      });
    };

    const terminate = (error: Error) => {
      if (!failure) failure = error;
      if (killed) return;
      killed = true;
      try {
        child.kill(effectiveKillSignal);
      } catch {
        // Child may already have exited before the signal was delivered.
      }
      child.stdout?.destroy();
      child.stderr?.destroy();
    };

    const onAbort = () => {
      const error =
        signal?.reason instanceof Error
          ? signal.reason
          : makeProcessError('Python process aborted', 'ABORT_ERR');
      terminate(error);
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    if (timeout !== undefined && Number.isFinite(timeout) && timeout > 0) {
      cancelDeadline = scheduleDeadline(timeout, () => {
        terminate(
          makeProcessError(`spawn ${executable} ETIMEDOUT`, 'ETIMEDOUT'),
        );
      });
    }

    child.stdout?.on('error', () => {});
    child.stderr?.on('error', () => {});

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (killed) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      stdoutBytes += bytes.length;
      if (stdoutBytes > maxBuffer) {
        terminate(
          makeProcessError(
            `spawn ${executable} stdout maxBuffer length exceeded`,
            'ENOBUFS',
          ),
        );
        return;
      }
      stdoutChunks.push(bytes);
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (killed) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      stderrBytes += bytes.length;
      if (stderrBytes > maxBuffer) {
        terminate(
          makeProcessError(
            `spawn ${executable} stderr maxBuffer length exceeded`,
            'ENOBUFS',
          ),
        );
        return;
      }
      stderrChunks.push(bytes);
    });

    child.once('error', (error) => {
      if (!failure) failure = error;
      finish(null, null);
    });

    child.once('close', (code, exitSignal) => {
      finish(code, exitSignal);
    });
  });
}

export function runPythonNdjsonStream({
  command,
  args,
  stdinPayload,
  moduleDirectory,
  maxLineBytes = DEFAULT_NDJSON_MAX_LINE_BYTES,
  maxStderrBytes = DEFAULT_NDJSON_MAX_STDERR_BYTES,
  timeout = DEFAULT_BATCH_TIMEOUT_MS,
  killSignal = 'SIGKILL',
  signal,
  onLine,
}: PythonNdjsonStreamRequest): Promise<PythonNdjsonStreamResult> {
  const { executable, argv } = pythonInvocation({
    command,
    args,
    moduleDirectory,
  });
  if (signal?.aborted) {
    const error =
      signal.reason instanceof Error
        ? signal.reason
        : makeProcessError('Python process aborted', 'ABORT_ERR');
    return Promise.resolve({
      pid: 0,
      stderr: Buffer.alloc(0),
      status: null,
      signal: null,
      error,
    });
  }
  return new Promise<PythonNdjsonStreamResult>((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(executable, argv, {
        env: isolatedEnvironment(),
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({
        pid: 0,
        stderr: Buffer.alloc(0),
        status: null,
        signal: null,
        error: error instanceof Error ? error : new Error(String(error)),
      });
      return;
    }

    const stderrChunks: Buffer[] = [];
    let stderrBytes = 0;
    let pendingChunks: Buffer[] = [];
    let pendingBytes = 0;
    let failure: Error | undefined;
    let settled = false;
    let killed = false;
    let cancelDeadline: (() => void) | undefined;
    const decoder = new TextDecoder('utf-8', { fatal: true });

    const cleanup = () => {
      cancelDeadline?.();
      cancelDeadline = undefined;
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (
      status: number | null,
      exitSignal: NodeJS.Signals | null,
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        pid: child.pid ?? 0,
        stderr: Buffer.concat(stderrChunks),
        status,
        signal: exitSignal,
        ...(failure ? { error: failure } : {}),
      });
    };

    const terminate = (error: Error) => {
      if (!failure) failure = error;
      if (killed) return;
      killed = true;
      try {
        child.kill(killSignal);
      } catch {
        // Child may already have exited before the signal was delivered.
      }
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
    };

    const onAbort = () => {
      const error =
        signal?.reason instanceof Error
          ? signal.reason
          : makeProcessError('Python process aborted', 'ABORT_ERR');
      terminate(error);
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    if (Number.isFinite(timeout) && timeout > 0) {
      cancelDeadline = scheduleDeadline(timeout, () => {
        terminate(
          makeProcessError(`spawn ${executable} ETIMEDOUT`, 'ETIMEDOUT'),
        );
      });
    }

    child.stdin?.on('error', (error: NodeJS.ErrnoException) => {
      if (
        error.code === 'EPIPE' ||
        error.code === 'ERR_STREAM_DESTROYED' ||
        error.code === 'ECONNRESET' ||
        error.code === 'EOF'
      ) {
        return;
      }
      terminate(error);
    });
    child.stdout?.on('error', () => {});
    child.stderr?.on('error', () => {});

    const dispatchLine = (lineBuffer: Buffer) => {
      if (killed) return;
      const trimmed =
        lineBuffer.length > 0 && lineBuffer[lineBuffer.length - 1] === 0x0d
          ? lineBuffer.subarray(0, lineBuffer.length - 1)
          : lineBuffer;
      let text: string;
      try {
        text = decoder.decode(trimmed);
      } catch {
        terminate(
          makeProcessError(
            `spawn ${executable} emitted invalid UTF-8 on stdout`,
            'ERR_ENCODING_INVALID_ENCODED_DATA',
          ),
        );
        return;
      }
      try {
        onLine(text);
      } catch (error) {
        terminate(error instanceof Error ? error : new Error(String(error)));
      }
    };

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (killed) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      let offset = 0;
      while (offset < bytes.length && !killed) {
        const nl = bytes.indexOf(0x0a, offset);
        if (nl === -1) {
          const tail = offset === 0 ? bytes : bytes.subarray(offset);
          pendingBytes += tail.length;
          if (pendingBytes > maxLineBytes) {
            terminate(
              makeProcessError(
                `spawn ${executable} stdout line length exceeded ${maxLineBytes} bytes`,
                'ENOBUFS',
              ),
            );
            return;
          }
          pendingChunks.push(tail);
          break;
        }
        const part = bytes.subarray(offset, nl);
        const totalLineBytes = pendingBytes + part.length;
        if (totalLineBytes > maxLineBytes) {
          terminate(
            makeProcessError(
              `spawn ${executable} stdout line length exceeded ${maxLineBytes} bytes`,
              'ENOBUFS',
            ),
          );
          return;
        }
        const lineBuffer =
          pendingChunks.length === 0
            ? part
            : Buffer.concat([...pendingChunks, part], totalLineBytes);
        pendingChunks = [];
        pendingBytes = 0;
        offset = nl + 1;
        dispatchLine(lineBuffer);
      }
    });

    child.stdout?.on('end', () => {
      if (killed || pendingBytes === 0) return;
      const lineBuffer =
        pendingChunks.length === 1
          ? pendingChunks[0]
          : Buffer.concat(pendingChunks, pendingBytes);
      pendingChunks = [];
      pendingBytes = 0;
      dispatchLine(lineBuffer);
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (killed) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      const remaining = maxStderrBytes - stderrBytes;
      if (remaining <= 0) return;
      if (bytes.length <= remaining) {
        stderrChunks.push(bytes);
        stderrBytes += bytes.length;
      } else {
        stderrChunks.push(bytes.subarray(0, remaining));
        stderrBytes = maxStderrBytes;
      }
    });

    child.once('error', (error) => {
      if (!failure) failure = error;
      finish(null, null);
    });

    child.once('close', (code, exitSignal) => {
      finish(code, exitSignal);
    });

    child.stdin?.end(stdinPayload);
  });
}
