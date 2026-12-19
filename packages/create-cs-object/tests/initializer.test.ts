import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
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
  assert.equal(manifest.scripts.dev, 'node scripts/dev.ts');
  assert.equal(manifest.scripts.cso, 'node scripts/cso.ts');
  assert.equal(manifest.dependencies['@cs-object/cli'], '1.2.0');
  assert.equal(manifest.dependencies['@cs-object/core'], '1.2.0');
  assert.equal(manifest.dependencies['@base-ui/react'], '^1.8.0');
  assert.equal(manifest.dependencies.vite, '^8');
  assert.equal(manifest.scripts.build, 'tsc -b && vite build');
  for (const file of [
    'components.json',
    'index.html',
    'vite.config.ts',
    'src/App.tsx',
    'src/components/CalculationWorkspace.tsx',
    'src/components/calculation-workspace/workspace.css',
    'src/components/calculation-workspace/theme.css',
    'src/components/ui/sheet.tsx',
    'src/components/ui/input.tsx',
    'src/components/ui/label.tsx',
    'src/index.css',
    'src/components/ui/button.tsx',
    'src/components/ui/dropdown-menu.tsx',
    'reports.json',
    'scripts/cso.ts',
    'AGENTS.md',
    'CLAUDE.md',
    'authoring.md',
  ])
    assert.ok(readFileSync(join(project, file)).length > 0, file);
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

test('template App numeric helpers preserve float spelling and serialize -0 cleanly for int', async () => {
  const sourcePath = join(packageRoot, 'template/src/App.tsx');
  const source = ts.createSourceFile(
    sourcePath,
    readFileSync(sourcePath, 'utf8'),
    ts.ScriptTarget.ES2023,
    true,
    ts.ScriptKind.TSX,
  );
  const wanted = new Set([
    'decimalInput',
    'jsonNumber',
    'numericJson',
    'inputJsonToken',
    'requestBody',
  ]);
  const snippets: string[] = [];
  for (const statement of source.statements) {
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      wanted.has(statement.name.text)
    ) {
      snippets.push(statement.getText(source));
    } else if (
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(
        (decl) => ts.isIdentifier(decl.name) && wanted.has(decl.name.text),
      )
    ) {
      snippets.push(statement.getText(source));
    }
  }
  assert.equal(snippets.length, wanted.size);
  const compiled = ts.transpileModule(
    `${snippets.join('\n')}\nexport { numericJson, requestBody };\n`,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
      },
    },
  ).outputText;
  const modulePath = join(temporary, 'app-numeric-helpers.mjs');
  writeFileSync(modulePath, compiled, 'utf8');
  const helpers = (await import(pathToFileURL(modulePath).href)) as {
    numericJson: (value: number, kind?: 'int' | 'float') => string;
    requestBody: (
      definition: { inputs: { name: string; numericType: 'int' | 'float' }[] },
      values: Record<string, string>,
    ) => string;
  };
  assert.equal(helpers.numericJson(200e9, 'float'), '200000000000.0');
  assert.equal(helpers.numericJson(1e20, 'float'), '1e+20');
  assert.equal(helpers.numericJson(2, 'int'), '2');
  assert.equal(helpers.numericJson(-0, 'int'), '0');
  assert.equal(helpers.numericJson(-0, 'float'), '-0.0');
  const definition = {
    inputs: [
      { name: 'modulus', numericType: 'float' as const },
      { name: 'ratio', numericType: 'float' as const },
      { name: 'count', numericType: 'int' as const },
    ],
  };
  assert.equal(
    helpers.requestBody(definition, {
      modulus: '200e9',
      ratio: '-0',
      count: '-0',
    }),
    '{"inputs":{"modulus":200e9,"ratio":-0.0,"count":0}}',
  );
  assert.equal(
    helpers.requestBody(definition, {
      modulus: '9007199254740992.0',
      ratio: '1',
      count: '3',
    }),
    '{"inputs":{"modulus":9007199254740992.0,"ratio":1,"count":3}}',
  );
  assert.equal(
    helpers.requestBody(definition, {
      modulus: '.5',
      ratio: '1.',
      count: '00',
    }),
    '{"inputs":{"modulus":0.5,"ratio":1.0,"count":0}}',
  );
  for (const invalidInt of ['1.0', '1e2', '-0.0']) {
    assert.throws(
      () =>
        helpers.requestBody(definition, {
          modulus: '1.0',
          ratio: '1.0',
          count: invalidInt,
        }),
      /integer token/,
    );
  }
  for (const invalidFloat of ['9007199254740992', '1e400', '0x10']) {
    assert.throws(() =>
      helpers.requestBody(definition, {
        modulus: invalidFloat,
        ratio: '1.0',
        count: '1',
      }),
    );
  }
});

test('template Vite config disables CORS, checks Host and Origin, and omits upstream Origin', async () => {
  const seenOrigins: (string | undefined)[] = [];
  const backend = createHttpServer((req, res) => {
    seenOrigins.push(req.headers.origin);
    if (req.headers.origin !== undefined) {
      res.writeHead(403).end('unexpected origin');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.method === 'POST' && req.url === '/api/runs') {
      res.end(
        JSON.stringify({
          html: '/api/runs/1/html',
          pdf: '/api/runs/1/pdf',
          evidence: '/api/runs/1/evidence',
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
  const zodUrl = pathToFileURL(require.resolve('zod')).href;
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
    .replace("from 'vite';", `from ${JSON.stringify(viteUrl)};`)
    .replace("from 'zod';", `from ${JSON.stringify(zodUrl)};`);
  const compiled = ts.transpileModule(rawConfig, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.ESNext,
    },
  }).outputText;
  const configPath = join(temporary, 'template-vite-config.mjs');
  writeFileSync(configPath, compiled, 'utf8');
  const previousBackends = process.env.CSO_REPORT_BACKENDS;
  process.env.CSO_REPORT_BACKENDS = JSON.stringify([
    { id: 'calc', title: 'Calc', origin: backendOrigin },
  ]);
  const vite = (await import(viteUrl)) as typeof import('vite');
  const loaded = (await import(
    `${pathToFileURL(configPath).href}?t=${Date.now()}`
  )) as { default: import('vite').UserConfig };
  const server = await vite.createServer({
    ...loaded.default,
    configFile: false,
    root: temporary,
    logLevel: 'silent',
    server: { ...loaded.default.server, port: 0, strictPort: false },
  });
  const send = (
    path: string,
    method: string,
    headers: Record<string, string>,
    body?: string,
  ) =>
    new Promise<{ status: number; acao: string | undefined }>(
      (resolve, reject) => {
        const address = server.httpServer?.address();
        assert.ok(address && typeof address === 'object');
        const req = httpRequest(
          { hostname: '127.0.0.1', port: address.port, path, method, headers },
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
  try {
    await server.listen();
    const address = server.httpServer?.address();
    assert.ok(address && typeof address === 'object');
    const port = address.port;
    const sameOrigin = `http://127.0.0.1:${port}`;
    assert.deepEqual(await send('/api/reports/', 'GET', {}), {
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
      await send('/api/reports/calc/describe', 'GET', { Origin: sameOrigin }),
      { status: 200, acao: undefined },
    );
    assert.deepEqual(seenOrigins, [undefined, undefined]);
    const rejected: Record<string, string>[] = [
      { Origin: `http://127.0.0.1:${port + 1}` },
      { Origin: `http://localhost:${port}` },
      { Origin: 'null' },
      { Host: `localhost:${port}` },
    ];
    for (const headers of rejected) {
      assert.deepEqual(await send('/api/reports/', 'GET', headers), {
        status: 403,
        acao: undefined,
      });
    }
    const missing = await send('/missing', 'GET', {
      Origin: `http://localhost:${port}`,
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.acao, undefined);
  } finally {
    await server.close();
    await new Promise<void>((resolve) => backend.close(() => resolve()));
    if (previousBackends === undefined) delete process.env.CSO_REPORT_BACKENDS;
    else process.env.CSO_REPORT_BACKENDS = previousBackends;
  }
});
