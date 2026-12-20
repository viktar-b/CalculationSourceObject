import { stringifyInputJson } from './json.ts';
import {
  ExecutionResponseSchema,
  contractIssuesToDiagnostics,
  type ExecutionResponse,
  type Diagnostic,
} from '@cs-object/core';
import { parseStrictJson } from './strict-json.ts';
import {
  runPythonProcess,
  runPythonProcessAsync,
  type PythonProcessRequest,
  type PythonProcessResult,
} from './python-process.ts';
import type { VerifiedOptions } from './verified-arguments.ts';

export type ExecutionAttempt =
  | {
      kind: 'response';
      response: ExecutionResponse;
      bytes: Buffer;
      exitCode: number | null;
    }
  | { kind: 'failed'; diagnostics: Diagnostic[] };
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function executionProcessRequest(
  options: VerifiedOptions,
  timeoutMs?: number,
): Omit<PythonProcessRequest, 'signal'> {
  return {
    command: 'execute',
    args: [
      options.sourcePath,
      '--function',
      options.functionName,
      ...(options.projectRoot ? ['--project-root', options.projectRoot] : []),
      '--inputs-json',
      stringifyInputJson(options.inputs, options.inputTokens),
      '--supported-execution-protocol',
      '4',
      '--supported-execution-protocol',
      '5',
    ],
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs ?? options.executionTimeoutMs,
    killSignal: 'SIGKILL',
  };
}

function parseExecutionResult(result: PythonProcessResult): ExecutionAttempt {
  if (result.stderr.length > 0) {
    process.stderr.write(result.stderr);
  }
  if (result.error || result.signal) {
    return {
      kind: 'failed',
      diagnostics: [
        {
          code: 'PYTHON_PROCESS_FAILED',
          stage: 'execution',
          message: result.error
            ? message(result.error)
            : `Python terminated by ${result.signal}`,
        },
      ],
    };
  }
  let raw: unknown;
  try {
    raw = parseStrictJson(
      new TextDecoder('utf-8', { fatal: true }).decode(result.stdout),
    );
  } catch (error) {
    return {
      kind: 'failed',
      diagnostics: [
        {
          code: 'INVALID_EXECUTION_JSON',
          stage: 'contract',
          message: message(error),
        },
      ],
    };
  }
  const parsed = ExecutionResponseSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      kind: 'failed',
      diagnostics: contractIssuesToDiagnostics(parsed.error.issues),
    };
  }
  return {
    kind: 'response',
    response: parsed.data,
    bytes: result.stdout,
    exitCode: result.status,
  };
}

export function runPythonExecution(
  options: VerifiedOptions,
  timeoutMs?: number,
): ExecutionAttempt {
  return parseExecutionResult(
    runPythonProcess(executionProcessRequest(options, timeoutMs)),
  );
}

export async function runPythonExecutionAsync(
  options: VerifiedOptions,
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<ExecutionAttempt> {
  return parseExecutionResult(
    await runPythonProcessAsync({
      ...executionProcessRequest(options, timeoutMs),
      signal,
    }),
  );
}
