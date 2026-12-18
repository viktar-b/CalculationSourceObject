import { spawnSync } from 'node:child_process';

type PythonProcessRequest = {
  command:
    | 'execute'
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
};

export function isolatedEnvironment(): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  for (const key of ['PYTHONPATH', 'PYTHONHOME', 'NODE_PATH'])
    Reflect.deleteProperty(environment, key);
  return environment;
}

export function runPythonProcess({
  command,
  args,
  moduleDirectory,
  ...limits
}: PythonProcessRequest) {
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
  try {
    return spawnSync(
      executable,
      ['-I', '-X', 'utf8', ...entrypoint, command, ...args],
      { env: isolatedEnvironment(), ...limits },
    );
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
