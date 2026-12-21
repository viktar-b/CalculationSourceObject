import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  createServer as createHttpServer,
  request as httpRequest,
} from 'node:http';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { API, ModuleKind, ScriptTarget } from 'typescript/sync';
import { z } from 'zod';
import { loadReports } from '../template/scripts/reports.ts';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const pythonExecutable = process.env.PYTHON?.trim() || 'python3';
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;
const temporary = mkdtempSync(join(tmpdir(), 'create-cs-object-'));
const consumer = join(temporary, 'consumer');
const cli = join(consumer, 'node_modules/create-cs-object/dist/cli.js');
function invoke(args: string[], env = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: temporary,
    encoding: 'utf8',
    env,
    timeout: 15_000,
  });
}
before(() => {
  mkdirSync(consumer);
  const packed = spawnSync(
    'npm',
    ['pack', '--ignore-scripts', '--pack-destination', temporary],
    {
      cwd: packageRoot,
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
  assert.equal(packed.status, 0, packed.stderr);
  const archive = readdirSync(temporary).find((name) => name.endsWith('.tgz'));
  assert.ok(archive, 'npm pack must produce an archive');
  const installed = spawnSync(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      join(temporary, archive),
    ],
    {
      cwd: consumer,
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  assert.equal(installed.status, 0, installed.stderr);
});
after(() => rmSync(temporary, { recursive: true, force: true }));

test('the installed archive creates a complete project without installing', () => {
  const result = invoke(['area-report', '--skip-install']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /cd area-report\nnpm run setup\nnpm run dev/);
  const project = join(temporary, 'area-report');
  const manifest = z
    .object({
      name: z.string(),
      scripts: z.record(z.string(), z.string()),
      dependencies: z.record(z.string(), z.string()),
    })
    .parse(JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')));
  assert.equal(manifest.name, 'area-report');
  assert.equal(manifest.scripts.setup, 'npm install && node scripts/setup.ts');
  assert.equal(manifest.scripts.dev, 'node scripts/dev.ts');
  assert.equal(manifest.scripts.cso, 'node scripts/cso.ts');
  assert.equal(manifest.scripts.calc, 'node scripts/cso.ts calc');
  assert.equal(
    manifest.scripts.verify,
    'node scripts/cso.ts calc check --manifest reports.json --bindings',
  );
  assert.equal(
    manifest.scripts['lint:calcs'],
    'node scripts/cso.ts lint --all',
  );
  assert.equal(manifest.scripts.build, 'tsc -b && vite build');
  assert.equal(manifest.scripts.typecheck, 'tsc -b --pretty false');
  assert.equal(manifest.dependencies['@cs-object/cli'], '1.2.0');
  assert.equal(manifest.dependencies['@cs-object/core'], '1.2.0');
  assert.equal(manifest.dependencies['@cs-object/react'], '1.2.0');
  assert.equal(manifest.dependencies['@base-ui/react'], '^1.9.0');
  assert.equal(manifest.dependencies.vite, '^8');
  assert.equal(manifest.dependencies['@hugeicons/react'], undefined);
  assert.equal(manifest.dependencies['@hugeicons/core-free-icons'], undefined);
  const componentsConfig = z
    .object({
      style: z.string(),
      iconLibrary: z.string().optional(),
    })
    .parse(JSON.parse(readFileSync(join(project, 'components.json'), 'utf8')));
  assert.equal(componentsConfig.style, 'base-lyra');
  assert.equal(componentsConfig.iconLibrary, undefined);
  for (const file of [
    'components.json',
    'index.html',
    'vite.config.ts',
    'src/App.tsx',
    'src/index.css',
    'src/shadcn.css',
    'src/components/theme-provider.tsx',
    'src/components/ui/badge.tsx',
    'src/components/ui/card.tsx',
    'src/components/ui/separator.tsx',
    'src/lib/utils.ts',
    'reports.json',
    'scripts/cso.ts',
    'scripts/dev.ts',
    'scripts/reports.ts',
    'scripts/setup.ts',
    'AGENTS.md',
    'CLAUDE.md',
    'authoring.md',
  ])
    assert.ok(readFileSync(join(project, file)).length > 0, file);
  for (const removed of [
    'src/components/CalculationWorkspace.tsx',
    'src/components/calculation-workspace',
    'src/components/ui/sheet.tsx',
    'src/components/ui/dropdown-menu.tsx',
  ])
    assert.equal(existsSync(join(project, removed)), false, removed);
  assert.match(
    readFileSync(join(project, 'src/App.tsx'), 'utf8'),
    /@cs-object\/react\/workspace/,
  );
  assert.match(
    readFileSync(join(project, 'src/App.tsx'), 'utf8'),
    /CalculationApp/,
  );
  assert.match(
    readFileSync(join(project, 'src/index.css'), 'utf8'),
    /@cs-object\/react\/workspace-theme\.css/,
  );
  assert.match(
    readFileSync(join(project, 'vite.config.ts'), 'utf8'),
    /CSO_API_ORIGIN/,
  );
  assert.match(
    readFileSync(join(project, 'scripts/dev.ts'), 'utf8'),
    /--manifest/,
  );
  assert.match(
    readFileSync(join(project, 'scripts/dev.ts'), 'utf8'),
    /CSO_API_ORIGIN/,
  );
  assert.match(
    readFileSync(join(project, 'scripts/reports.ts'), 'utf8'),
    /ReportManifestSchema/,
  );
  assert.equal(existsSync(join(project, 'authoring-contract.md')), false);
  assert.equal(existsSync(join(project, '.agents')), false);
  assert.deepEqual(
    JSON.parse(readFileSync(join(project, 'reports.json'), 'utf8')),
    [
      {
        id: 'rectangle-area',
        title: 'Rectangle area',
        source: 'calculations/report.cso.py',
        function: 'calculate',
      },
    ],
  );
  const dev = spawnSync(process.execPath, ['scripts/dev.ts'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: '' },
  });
  assert.equal(dev.status, 1);
  assert.match(dev.stderr, /npm run setup/);
  const setup = spawnSync(process.execPath, ['scripts/setup.ts'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: join(temporary, 'missing-python') },
  });
  assert.equal(setup.status, 1);
  assert.match(setup.stderr, /Python 3.11 or newer is required/);
  assert.match(setup.stderr, /run npm run setup again/);
  assert.equal(
    readFileSync(join(project, 'requirements.txt'), 'utf8'),
    'cs-object==1.2.0\n',
  );
});

function linkCliIntoProject(project: string) {
  const require = createRequire(import.meta.url);
  const cliRoot = dirname(require.resolve('@cs-object/cli/package.json'));
  const scopeDir = join(project, 'node_modules', '@cs-object');
  mkdirSync(scopeDir, { recursive: true });
  symlinkSync(cliRoot, join(scopeDir, 'cli'), 'junction');
}

test('template scripts accept bare PYTHON commands and reject missing explicit paths', () => {
  const result = invoke(['python-env-report', '--skip-install']);
  assert.equal(result.status, 0, result.stderr);
  const project = join(temporary, 'python-env-report');
  linkCliIntoProject(project);

  const missingVenv = spawnSync(
    process.execPath,
    ['scripts/cso.ts', 'lint', '--help'],
    {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PYTHON: '' },
    },
  );
  assert.equal(missingVenv.status, 1);
  assert.match(missingVenv.stderr, /Run npm run setup first/);

  const missingExplicit = spawnSync(
    process.execPath,
    ['scripts/cso.ts', 'lint', '--help'],
    {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PYTHON: join(temporary, 'missing-python') },
    },
  );
  assert.equal(missingExplicit.status, 1);
  assert.match(
    missingExplicit.stderr,
    /Configured PYTHON interpreter not found/,
  );

  const bareCso = spawnSync(
    process.execPath,
    ['scripts/cso.ts', 'lint', '--help'],
    {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PYTHON: 'python3' },
    },
  );
  assert.equal(bareCso.status, 0, bareCso.stderr);
  assert.match(bareCso.stdout, /--all/);

  const missingDevExplicit = spawnSync(process.execPath, ['scripts/dev.ts'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: join(temporary, 'missing-python') },
  });
  assert.equal(missingDevExplicit.status, 1);
  assert.match(
    missingDevExplicit.stderr,
    /Configured PYTHON interpreter not found/,
  );

  const bareDev = spawnSync(
    process.execPath,
    ['scripts/dev.ts', '--port', 'invalid'],
    {
      cwd: project,
      encoding: 'utf8',
      env: { ...process.env, PYTHON: 'python3' },
    },
  );
  assert.equal(bareDev.status, 1);
  assert.match(bareDev.stderr, /--port must be an integer/);
});

test(
  'generated project lint:calcs executes cso lint --all cleanly and catches broken calculations',
  { skip: !hasCsoPython },
  () => {
    const result = invoke(['lint-calcs-report', '--skip-install']);
    assert.equal(result.status, 0, result.stderr);
    const project = join(temporary, 'lint-calcs-report');
    linkCliIntoProject(project);

    const manifest = z
      .object({
        scripts: z.record(z.string(), z.string()),
      })
      .parse(JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')));
    const lintScript = manifest.scripts['lint:calcs'];
    assert.equal(lintScript, 'node scripts/cso.ts lint --all');
    const [, ...lintArgs] = lintScript.split(' ');
    const env = { ...process.env, PYTHON: pythonExecutable };

    const clean = spawnSync(process.execPath, lintArgs, {
      cwd: project,
      encoding: 'utf8',
      env,
    });
    assert.equal(clean.status, 0, clean.stderr || clean.stdout);
    assert.match(
      clean.stdout,
      /Checked 1 file\(s\): 0 error\(s\), 0 warning\(s\), 0 info\./,
    );

    const cleanJson = spawnSync(process.execPath, [...lintArgs, '--json'], {
      cwd: project,
      encoding: 'utf8',
      env,
    });
    assert.equal(cleanJson.status, 0, cleanJson.stderr);
    const parsedClean = z
      .object({
        ok: z.boolean(),
        checkedFiles: z.number(),
        counts: z.object({
          error: z.number(),
          warning: z.number(),
          info: z.number(),
        }),
      })
      .parse(JSON.parse(cleanJson.stdout));
    assert.deepEqual(parsedClean, {
      ok: true,
      checkedFiles: 1,
      counts: { error: 0, warning: 0, info: 0 },
    });

    const brokenPath = join(project, 'calculations', 'broken.cso.py');
    writeFileSync(brokenPath, 'def broken(:\n', 'utf8');
    try {
      const broken = spawnSync(process.execPath, [...lintArgs, '--json'], {
        cwd: project,
        encoding: 'utf8',
        env,
      });
      assert.equal(broken.status, 1, broken.stdout);
      const parsedBroken = z
        .object({
          ok: z.boolean(),
          counts: z.object({ error: z.number() }),
          findings: z.array(z.object({ code: z.string() })),
        })
        .parse(JSON.parse(broken.stdout));
      assert.equal(parsedBroken.ok, false);
      assert.equal(parsedBroken.counts.error, 1);
      assert.equal(parsedBroken.findings[0]?.code, 'SOURCE_PARSE_ERROR');
    } finally {
      rmSync(brokenPath, { force: true });
    }
  },
);

test('the installed archive creates an offline Artifact project with a working starter', () => {
  const result = invoke(['artifact-report', '--artifact'], {
    ...process.env,
    npm_config_offline: 'true',
    npm_config_cache: join(temporary, 'empty-cache'),
  });
  assert.equal(result.status, 0, result.stderr);
  const project = join(temporary, 'artifact-report');
  const html = readFileSync(join(project, 'artifact.html'), 'utf8');
  assert.match(html, /<title>Rectangle area<\/title>/);
  assert.match(html, /id="cso-plan"/);
  assert.ok(!existsSync(join(project, 'node_modules')));
  assert.ok(!existsSync(join(project, 'vite.config.ts')));
  assert.ok(
    readFileSync(join(project, 'README.md'), 'utf8').includes('npm run build'),
  );
  for (const file of [
    'AGENTS.md',
    'CLAUDE.md',
    '.cso/python/cso_python/authoring.md',
    '.cso/python/cso_python/authoring/references/browser-artifacts.md',
  ]) {
    assert.ok(readFileSync(join(project, file), 'utf8').length > 0, file);
  }
  assert.equal(
    existsSync(join(project, '.cso/python/cso_python/authoring/skills')),
    false,
    'Artifact projects must not bundle full-CLI skills',
  );
  assert.equal(
    existsSync(join(project, '.cso/python/cso_python/authoring/examples')),
    false,
    'Artifact projects must not bundle incompatible full-CSO examples',
  );
  const agentsDoc = readFileSync(join(project, 'AGENTS.md'), 'utf8').replace(
    /^```[\s\S]*?^```/gm,
    '',
  );
  for (const match of agentsDoc.matchAll(/\]\(([^)]+)\)/g)) {
    const [target = '', anchor = ''] = (match[1] ?? '').split('#');
    if (!target) continue;
    const resolved = join(project, target);
    assert.ok(existsSync(resolved), `Broken artifact AGENTS link: ${target}`);
    if (anchor && resolved.endsWith('.md')) {
      const headings = [
        ...readFileSync(resolved, 'utf8')
          .replace(/^```[\s\S]*?^```/gm, '')
          .matchAll(/^#{1,6}\s+(.+?)\s*$/gm),
      ].map((m) =>
        (m[1] ?? '')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replaceAll('`', '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9 _-]/g, '')
          .replaceAll(' ', '-'),
      );
      assert.ok(
        headings.includes(anchor),
        `Missing anchor #${anchor} in ${target}`,
      );
    }
  }
});

test('Artifact builds can be deferred and retried with their original project files', () => {
  const project = join(temporary, 'deferred-artifact');
  const result = invoke(['deferred-artifact', '--skip-install', '--artifact']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!existsSync(join(project, 'artifact.html')));
  assert.ok(existsSync(join(project, '.cso/python/cso_python/__init__.py')));
  const failure = invoke(['retry-artifact', '--artifact'], {
    ...process.env,
    PYTHON: join(temporary, 'missing-python'),
  });
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Run npm run build in that directory to retry/);
  assert.ok(existsSync(join(temporary, 'retry-artifact/reports.json')));
});

test('invalid names and options fail before creating a destination', () => {
  for (const args of [
    [],
    ['../escape'],
    ['Bad Name'],
    ['.'],
    ['node_modules'],
    ['valid', '--unknown'],
    ['valid', '--skip-install', '--skip-install'],
    ['valid', '--artifact', '--artifact'],
  ]) {
    const result = invoke(args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.match(result.stderr, /Usage: npx create-cs-object/);
  }
  assert.equal(invoke(['--help']).status, 0);
});

test('the installed template preserves Python and Markdown bytes with automatic CRLF checkout', () => {
  const result = invoke(['lf-report', '--skip-install']);
  assert.equal(result.status, 0, result.stderr);
  const project = join(temporary, 'lf-report');
  const metadata = join(project, 'calculations/metadata.py');
  const stub = join(project, 'calculations/metadata.pyi');
  writeFileSync(metadata, 'title = "Café"\n', 'utf8');
  writeFileSync(stub, 'title: str\n', 'utf8');
  const files = [
    join(project, 'calculations/report.cso.py'),
    metadata,
    stub,
    join(project, 'AGENTS.md'),
    join(project, 'authoring.md'),
  ];
  const expected = files.map((path) => readFileSync(path));
  for (const args of [
    ['init', '--quiet'],
    ['add', '.'],
  ]) {
    const git = spawnSync('git', ['-c', 'core.autocrlf=true', ...args], {
      cwd: project,
      encoding: 'utf8',
    });
    assert.equal(git.status, 0, git.stderr);
  }
  for (const path of files) rmSync(path);
  const checkout = spawnSync(
    'git',
    ['-c', 'core.autocrlf=true', 'checkout-index', '--all'],
    { cwd: project, encoding: 'utf8' },
  );
  assert.equal(checkout.status, 0, checkout.stderr);
  assert.deepEqual(
    files.map((path) => readFileSync(path)),
    expected,
  );
});

test('existing files and directories survive unchanged', () => {
  const project = join(temporary, 'existing');
  mkdirSync(project);
  writeFileSync(join(project, 'brief.md'), 'User calculation brief.\n');
  const result = invoke(['existing', '--skip-install']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EEXIST/);
  assert.deepEqual(readdirSync(project), ['brief.md']);
  assert.equal(invoke(['existing', '--artifact']).status, 1);
  assert.equal(
    readFileSync(join(project, 'brief.md'), 'utf8'),
    'User calculation brief.\n',
  );
  writeFileSync(join(temporary, 'existing-file'), 'Keep this file.\n');
  assert.equal(invoke(['existing-file', '--skip-install']).status, 1);
  assert.equal(
    readFileSync(join(temporary, 'existing-file'), 'utf8'),
    'Keep this file.\n',
  );
});

test('automatic installation failure preserves the project and gives a recovery command', () => {
  const result = spawnSync(process.execPath, [cli, 'retry-report'], {
    cwd: temporary,
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...process.env,
      npm_config_registry: 'http://127.0.0.1:1',
      npm_config_cache: join(temporary, 'npm-cache'),
      npm_config_fetch_retries: '0',
      npm_config_fetch_timeout: '1000',
    },
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Your project remains at/);
  assert.match(result.stderr, /Run npm run setup in that directory to retry/);
  assert.match(
    readFileSync(
      join(temporary, 'retry-report/calculations/report.cso.py'),
      'utf8',
    ),
    /def calculate\(/,
  );
});

test('template reports loader validates reports.json through ReportManifestSchema', () => {
  const dir = join(temporary, 'reports-check');
  mkdirSync(dir);
  const valid = [
    {
      id: 'rectangle-area',
      title: 'Rectangle area',
      source: 'calculations/report.cso.py',
      function: 'calculate',
      group: 'Geometry',
      description: 'Area of a rectangle',
      standards: ['ISO 80000'],
      tags: ['starter'],
      kind: 'report',
    },
  ];
  writeFileSync(join(dir, 'reports.json'), JSON.stringify(valid), 'utf8');
  assert.deepEqual(loadReports(dir), valid);

  for (const invalid of [
    [],
    [
      {
        id: 'dup',
        title: 'One',
        source: 'calculations/a.cso.py',
        function: 'calc',
      },
      {
        id: 'dup',
        title: 'Two',
        source: 'calculations/b.cso.py',
        function: 'calc',
      },
    ],
    [
      {
        id: 'escape',
        title: 'Escape',
        source: '../outside.cso.py',
        function: 'calc',
      },
    ],
  ]) {
    writeFileSync(join(dir, 'reports.json'), JSON.stringify(invalid), 'utf8');
    assert.throws(() => loadReports(dir));
  }
});

test('template Vite config disables CORS, checks Host and Origin, proxies /api to CSO_API_ORIGIN, and omits upstream Origin', async () => {
  const seenRequests: {
    url: string | undefined;
    origin: string | undefined;
  }[] = [];
  const backend = createHttpServer((req, res) => {
    seenRequests.push({ url: req.url, origin: req.headers.origin });
    if (req.headers.origin !== undefined) {
      res.writeHead(403).end('unexpected origin');
      return;
    }
    if (req.method === 'GET' && req.url === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('event: ready\ndata: {}\n\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'GET' && req.url === '/api/reports') {
      res.end(JSON.stringify([{ id: 'calc', title: 'Calc' }]));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/reports/calc/runs') {
      res.end(
        JSON.stringify({
          html: '/api/reports/calc/runs/1/html',
          pdf: '/api/reports/calc/runs/1/pdf',
          evidence: '/api/reports/calc/runs/1/evidence',
        }),
      );
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => backend.listen(0, '127.0.0.1', resolve));
  const backendAddress = backend.address();
  assert.ok(backendAddress && typeof backendAddress === 'object');
  const backendOrigin = `http://127.0.0.1:${backendAddress.port}`;
  const require = createRequire(import.meta.url);
  const viteUrl = pathToFileURL(require.resolve('vite')).href;
  const rawConfig = readFileSync(
    join(packageRoot, 'template/vite.config.ts'),
    'utf8',
  )
    .replace(
      "import tailwindcss from '@tailwindcss/vite';",
      'const tailwindcss = () => [];',
    )
    .replace(
      "import react from '@vitejs/plugin-react';",
      'const react = () => [];',
    )
    .replace("from 'vite';", `from ${JSON.stringify(viteUrl)};`);
  let compiled: string;
  const api = new API();
  try {
    compiled = api.transpileModule(rawConfig, {
      compilerOptions: {
        target: ScriptTarget.ES2023,
        module: ModuleKind.ESNext,
      },
    }).outputText;
  } finally {
    api[Symbol.dispose]();
  }
  const configPath = join(temporary, 'template-vite-config.mjs');
  writeFileSync(configPath, compiled, 'utf8');
  const previousOrigin = process.env.CSO_API_ORIGIN;
  const vite = (await import(viteUrl)) as typeof import('vite');
  let server: import('vite').ViteDevServer | undefined;
  try {
    delete process.env.CSO_API_ORIGIN;
    const withoutOrigin = (await import(
      `${pathToFileURL(configPath).href}?t=${Date.now()}-unset`
    )) as { default: import('vite').UserConfig };
    assert.equal(withoutOrigin.default.server?.proxy, undefined);

    process.env.CSO_API_ORIGIN = 'file:///tmp';
    await assert.rejects(
      import(`${pathToFileURL(configPath).href}?t=${Date.now()}-invalid`),
      /Invalid CSO_API_ORIGIN protocol/,
    );

    process.env.CSO_API_ORIGIN = backendOrigin;
    const loaded = (await import(
      `${pathToFileURL(configPath).href}?t=${Date.now()}-valid`
    )) as { default: import('vite').UserConfig };
    server = await vite.createServer({
      ...loaded.default,
      configFile: false,
      root: temporary,
      logLevel: 'silent',
      server: { ...loaded.default.server, port: 0, strictPort: false },
    });
    const activeServer = server;
    const send = (
      path: string,
      method: string,
      headers: Record<string, string>,
      body?: string,
    ) =>
      new Promise<{ status: number; acao: string | undefined }>(
        (resolve, reject) => {
          const address = activeServer.httpServer?.address();
          assert.ok(address && typeof address === 'object');
          const req = httpRequest(
            {
              hostname: '127.0.0.1',
              port: address.port,
              path,
              method,
              headers,
            },
            (res) => {
              res.resume();
              res.on('end', () =>
                resolve({
                  status: res.statusCode ?? 0,
                  acao: res.headers['access-control-allow-origin'],
                }),
              );
            },
          );
          req.on('error', reject);
          if (body) req.write(body);
          req.end();
        },
      );
    await activeServer.listen();
    const address = activeServer.httpServer?.address();
    assert.ok(address && typeof address === 'object');
    const port = address.port;
    const sameOrigin = `http://127.0.0.1:${port}`;
    assert.deepEqual(await send('/api/reports', 'GET', {}), {
      status: 200,
      acao: undefined,
    });
    assert.deepEqual(
      await send(
        '/api/reports/calc/runs',
        'POST',
        { Origin: sameOrigin, 'Content-Type': 'application/json' },
        '{"inputs":{}}',
      ),
      { status: 200, acao: undefined },
    );
    assert.deepEqual(
      await send('/api/reports/calc/definition', 'GET', { Origin: sameOrigin }),
      { status: 200, acao: undefined },
    );
    assert.deepEqual(await send('/api/events', 'GET', { Origin: sameOrigin }), {
      status: 200,
      acao: undefined,
    });
    assert.deepEqual(seenRequests, [
      { url: '/api/reports', origin: undefined },
      { url: '/api/reports/calc/runs', origin: undefined },
      { url: '/api/reports/calc/definition', origin: undefined },
      { url: '/api/events', origin: undefined },
    ]);
    const rejected: Record<string, string>[] = [
      { Origin: `http://127.0.0.1:${port + 1}` },
      { Origin: `http://localhost:${port}` },
      { Origin: 'null' },
      { Host: `localhost:${port}` },
    ];
    for (const path of [
      '/api/reports',
      '/api/events',
      '/api/reports/calc/definition',
    ]) {
      for (const headers of rejected) {
        assert.deepEqual(await send(path, 'GET', headers), {
          status: 403,
          acao: undefined,
        });
      }
    }
    assert.equal(seenRequests.length, 4);
    const missing = await send('/missing', 'GET', {
      Origin: `http://localhost:${port}`,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.acao, undefined);
  } finally {
    if (server) await server.close();
    await new Promise<void>((resolve) => backend.close(() => resolve()));
    if (previousOrigin === undefined) delete process.env.CSO_API_ORIGIN;
    else process.env.CSO_API_ORIGIN = previousOrigin;
  }
});
