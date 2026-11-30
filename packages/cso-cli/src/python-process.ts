import { spawnSync } from 'node:child_process';

type PythonProcessRequest = {
  command: 'execute' | 'describe' | 'bindings' | 'export' | 'artifact-plan';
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
  return spawnSync(
    process.env.PYTHON ??
      (moduleDirectory && process.platform === 'win32' ? 'python' : 'python3'),
    ['-I', '-X', 'utf8', ...entrypoint, command, ...args],
    { env: isolatedEnvironment(), ...limits },
  );
}
