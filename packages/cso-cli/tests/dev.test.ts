import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { sourceClosureHash } from '@cs-object/core';
import { expect, test } from 'vitest';
import { parseCliArgs } from '../src/arguments.ts';
import {
  parseDevArgs,
  parseDevInputRequest,
  parseDevInputs,
  startDevServer,
} from '../src/dev-server.ts';
import { devPage } from '../src/dev-ui.ts';
import { runPythonExporter } from '../src/development.ts';
import {
  runPythonExecution,
  runPythonExecutionAsync,
} from '../src/execution.ts';
import { runPythonProcessAsync } from '../src/python-process.ts';
import { parseVerifiedArgs } from '../src/verified-arguments.ts';

const definition = {
  inputs: [
    {
      name: 'width',
      numericType: 'float',
      glyph: 'w_{test}',
      description: 'Width',
      unit: 'm',
      default: 2,
    },
    {
      name: 'count',
      numericType: 'int',
      glyph: 'n_{test}',
      description: 'Count',
      unit: '',
      default: 1,
    },
  ],
} satisfies Parameters<typeof parseDevInputs>[1];

test('fixes source and function at startup and accepts an assigned port', () => {
  expect(
    parseDevArgs(['report.cso.py', '--function', 'calculate', '--port', '0']),
  ).toMatchObject({ functionName: 'calculate', port: 0 });
  expect(() => parseDevArgs(['report.cso.py', '--function', 'ͺ'])).toThrow();
  for (const extra of [
    ['--host', '0.0.0.0'],
    ['--port', '-1'],
    ['--port', '65536'],
    ['--port', '0', '--port', '1'],
  ]) {
    expect(() =>
      parseDevArgs(['report.cso.py', '--function', 'calculate', ...extra]),
    ).toThrow();
  }
});

test('accepts supplied numbers, defaults, negative zero and wide finite floats', () => {
  expect(
    parseDevInputs('{"inputs":{"width":1e20,"count":3}}', definition),
  ).toEqual({ width: 1e20, count: 3 });
  expect(parseDevInputs('{"inputs":{}}', definition)).toEqual({});
  expect(
    Object.is(parseDevInputs('{"inputs":{"count":-0}}', definition).count, 0),
  ).toBe(true);
  for (const token of ['1.0', '1e0', '-0.0'])
    expect(() =>
      parseDevInputs('{"inputs":{"count":' + token + '}}', definition),
    ).toThrow('integer token');
  expect(
    Object.is(
      parseDevInputs('{"inputs":{"width":-0.0}}', definition).width,
      -0,
    ),
  ).toBe(true);
});

test.each(['9007199254740992.0', '9.007199254740992e15'])(
  'accepts the wide float token %s while rejecting it for an integer input',
  (token) => {
    expect(parseDevInputs(`{"inputs":{"width":${token}}}`, definition)).toEqual(
      { width: 9007199254740992 },
    );
    expect(() =>
      parseDevInputs(`{"inputs":{"count":${token}}}`, definition),
    ).toThrow('count requires a finite safe integer');
  },
);

test.each([
  '{"width":4}',
  '{"inputs":{},"source":"other.py"}',
  '{"inputs":[]}',
  '{"inputs":{"other":4}}',
  '{"inputs":{"width":true}}',
  '{"inputs":{"width":null}}',
  '{"inputs":{"width":1e999}}',
  '{"inputs":{"width":9007199254740993}}',
  '{"inputs":{"count":1e20}}',
  '{"inputs":{"count":2.5}}',
  '{"inputs":{"width":2,"\\u0077idth":3}}',
  '{"inputs":{},"inputs":{}}',
])('rejects invalid or ambiguous request %s', (body) => {
  expect(() => parseDevInputs(body, definition)).toThrow();
});

test('requires every parameter without a default', () => {
  expect(() =>
    parseDevInputs('{"inputs":{}}', {
      inputs: [
        {
          name: 'depth',
          numericType: 'float',
          glyph: 'd_{test}',
          description: 'Depth',
          unit: 'm',
        },
      ],
    }),
  ).toThrow('Missing input depth');
});

test('preserves raw numeric tokens in dev requests and normalizes -0 by declared kind', () => {
  expect(
    parseDevInputRequest('{"inputs":{"width":200e9,"count":-0}}', definition),
  ).toEqual({
    inputs: { width: 200e9, count: 0 },
    inputTokens: { width: '200e9', count: '0' },
  });
  expect(
    parseDevInputRequest('{"inputs":{"width":1.0,"count":3}}', definition)
      .inputTokens,
  ).toEqual({ width: '1.0', count: '3' });
  expect(
    parseDevInputRequest('{"inputs":{"width":1}}', definition).inputTokens,
  ).toEqual({ width: '1' });
  expect(
    parseDevInputRequest('{"inputs":{"width":1e-400}}', definition).inputTokens,
  ).toEqual({ width: '1e-400' });
  expect(
    parseDevInputRequest('{"inputs":{"width":-0}}', definition).inputTokens,
  ).toEqual({ width: '-0.0' });
});

test.skipIf(process.platform === 'win32')(
  'forwards preserved numeric token spellings to Python execute and export',
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'cso-token-forward-'));
    const executable = join(directory, 'record-python');
    const record = join(directory, 'args.json');
    writeFileSync(
      executable,
      `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));
process.stdout.write('{}');
`,
      { mode: 0o755 },
    );
    const previous = process.env.PYTHON;
    const readInputsJson = () => {
      const argv = JSON.parse(readFileSync(record, 'utf8')) as string[];
      return argv[argv.indexOf('--inputs-json') + 1];
    };
    try {
      process.env.PYTHON = executable;
      runPythonExecution(
        parseVerifiedArgs('verify', [
          'unused.cso.py',
          '--function',
          'calculate',
          '--input',
          'whole=1.0',
          '--input',
          'modulus=200e9',
          '--input',
          'wide=5.97e24',
          '--input',
          'negZero=-0',
        ]),
      );
      expect(readInputsJson()).toBe(
        '{"whole":1.0,"modulus":200e9,"wide":5.97e24,"negZero":-0.0}',
      );
      try {
        runPythonExporter(
          parseCliArgs([
            '--source',
            'unused.cso.py',
            '--function',
            'calculate',
            '--out',
            'out.json',
            '--inputs-json',
            '{"modulus":1e9,"negZero":-0,"plain":1}',
          ]),
        );
      } catch {
        // The fake Python returns '{}' which fails schema validation after recording argv.
      }
      expect(readInputsJson()).toBe('{"modulus":1e9,"negZero":-0.0,"plain":1}');
      runPythonExecution({
        command: 'verify',
        sourcePath: 'unused.cso.py',
        functionName: 'calculate',
        ...parseDevInputRequest(
          '{"inputs":{"width":1e9,"count":-0}}',
          definition,
        ),
      });
      expect(readInputsJson()).toBe('{"width":1e9,"count":0}');
    } finally {
      if (previous === undefined) delete process.env.PYTHON;
      else process.env.PYTHON = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test('devPage HTML includes a concise /api discovery hint without duplicating tabbed snippet UI', () => {
  expect(devPage.html).toContain('GET /api');
  expect(devPage.html).toContain('GET /api/definition');
  expect(devPage.html).toContain('/api/runs');
  expect(devPage.html).not.toContain('role="tablist"');
});

test('dev UI preserves float defaults/tokens and serializes -0 by declared numeric type', async () => {
  type FakeElement = {
    tag: string;
    id: string;
    name: string;
    type: string;
    step: string;
    required: boolean;
    disabled: boolean;
    hidden: boolean;
    value: string;
    htmlFor: string;
    href: string;
    src: string;
    textContent: string;
    dataset: Record<string, string>;
    children: FakeElement[];
    listeners: Map<string, (event: { preventDefault: () => void }) => void>;
    append: (...nodes: FakeElement[]) => void;
    replaceChildren: () => void;
    removeAttribute: (attr: string) => void;
    addEventListener: (
      type: string,
      listener: (event: { preventDefault: () => void }) => void,
    ) => void;
    querySelectorAll: (selector: string) => FakeElement[];
    requestSubmit: () => void;
  };
  const make = (tag: string): FakeElement => {
    const element: FakeElement = {
      tag,
      id: '',
      name: '',
      type: '',
      step: '',
      required: false,
      disabled: false,
      hidden: false,
      value: '',
      htmlFor: '',
      href: '',
      src: '',
      textContent: '',
      dataset: {},
      children: [],
      listeners: new Map(),
      append(...nodes) {
        element.children.push(...nodes);
      },
      replaceChildren() {
        element.children = [];
      },
      removeAttribute() {},
      addEventListener(type, listener) {
        element.listeners.set(type, listener);
      },
      querySelectorAll(selector) {
        const tags = new Set(selector.split(',').map((part) => part.trim()));
        return element.children.filter((child) => tags.has(child.tag));
      },
      requestSubmit() {
        element.listeners.get('submit')?.({ preventDefault() {} });
      },
    };
    return element;
  };
  const elements = new Map<string, FakeElement>(
    [
      '#inputs',
      '#fields',
      '#calculate',
      '#status',
      '#outputs',
      '#checks',
      '#report',
      '#pdf',
      '#evidence',
      '#curl',
    ].map((selector) => [selector, make('div')]),
  );
  const posted: string[] = [];
  const sampleDefinition = {
    inputs: [
      {
        name: 'modulus',
        numericType: 'float',
        glyph: 'E',
        description: 'Modulus',
        unit: 'Pa',
        default: 200e9,
        defaultNumericKind: 'float',
      },
      {
        name: 'ratio',
        numericType: 'float',
        glyph: 'r',
        description: 'Ratio',
        unit: '',
        default: 2,
        defaultNumericKind: 'int',
      },
      {
        name: 'count',
        numericType: 'int',
        glyph: 'n',
        description: 'Count',
        unit: '',
        default: 1,
        defaultNumericKind: 'int',
      },
    ],
    outputs: [],
  };
  const okJson = (payload: unknown) =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(payload) });
  runInNewContext(devPage.script, {
    document: {
      querySelector: (selector: string) => elements.get(selector),
      createElement: make,
    },
    location: { origin: 'http://127.0.0.1:3000' },
    fetch: (url: string, init?: { body?: string }) => {
      if (url === '/api/definition') return okJson(sampleDefinition);
      if (init?.body) posted.push(init.body);
      return okJson({
        id: '00000000-0000-0000-0000-000000000000',
        outputs: {},
        checks: {
          sourceToDocumentConsistency: { status: 'passed' },
          independentReferenceAgreement: { status: 'not_applicable' },
          rendering: { status: 'pending' },
          visualInspection: { status: 'pending' },
        },
        html: '/report.html',
        pdf: '/report.pdf',
        evidence: '/evidence.json',
      });
    },
    URL,
    setTimeout,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const status = elements.get('#status');
  expect(posted[0], status?.textContent).toBe(
    '{"inputs":{"modulus":200000000000.0,"ratio":2,"count":1}}',
  );
  const fields = elements.get('#fields');
  const form = elements.get('#inputs');
  if (!fields || !form || !status) throw new Error('Missing UI stubs');
  const byName = new Map(
    fields.querySelectorAll('input').map((field) => [field.name, field]),
  );
  const modulus = byName.get('modulus');
  const ratio = byName.get('ratio');
  const count = byName.get('count');
  if (!modulus || !ratio || !count) throw new Error('Missing input fields');
  modulus.value = '5.97e24';
  ratio.value = '-0';
  count.value = '-0';
  form.requestSubmit();
  expect(posted[1]).toBe(
    '{"inputs":{"modulus":5.97e24,"ratio":-0.0,"count":0}}',
  );
  modulus.value = '9007199254740992.0';
  ratio.value = '1e9';
  count.value = '3';
  form.requestSubmit();
  expect(posted[2]).toBe(
    '{"inputs":{"modulus":9007199254740992.0,"ratio":1e9,"count":3}}',
  );
  for (const invalidInt of ['1.0', '1e2', '-0.0']) {
    count.value = invalidInt;
    form.requestSubmit();
    expect(status.textContent).toContain('integer token');
  }
  expect(posted).toHaveLength(3);
});

test.skipIf(process.platform === 'win32')(
  'terminates a Python adapter process at its requested deadline',
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'cso-process-deadline-'));
    const executable = join(directory, 'blocked-python');
    writeFileSync(
      executable,
      '#!/usr/bin/env node\nsetInterval(() => {}, 60000);\n',
      { mode: 0o755 },
    );
    const previous = process.env.PYTHON;
    try {
      process.env.PYTHON = executable;
      const result = runPythonExecution(
        {
          command: 'verify',
          sourcePath: 'unused.cso.py',
          functionName: 'calculate',
          inputs: {},
        },
        100,
      );
      expect(result.kind).toBe('failed');
      if (result.kind !== 'failed')
        throw new Error('Expected a process deadline failure');
      expect(result.diagnostics).toMatchObject([
        {
          code: 'PYTHON_PROCESS_FAILED',
          message: expect.stringContaining('ETIMEDOUT'),
        },
      ]);
    } finally {
      if (previous === undefined) delete process.env.PYTHON;
      else process.env.PYTHON = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === 'win32')(
  'runPythonProcessAsync enforces timeout, abort, maxBuffer, and invalid PYTHON without throwing',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'cso-async-process-'));
    const blocked = join(directory, 'blocked-python');
    const noisy = join(directory, 'noisy-python');
    writeFileSync(
      blocked,
      '#!/usr/bin/env node\nsetInterval(() => {}, 60000);\n',
      { mode: 0o755 },
    );
    writeFileSync(
      noisy,
      '#!/usr/bin/env node\nprocess.stdout.write("x".repeat(4096));\n',
      { mode: 0o755 },
    );
    const previous = process.env.PYTHON;
    try {
      process.env.PYTHON = 'a\0b';
      const invalid = await runPythonProcessAsync({
        command: 'describe',
        args: [],
        maxBuffer: 1024,
      });
      expect(invalid.error).toBeInstanceOf(Error);

      process.env.PYTHON = blocked;
      const timedOut = await runPythonExecutionAsync(
        {
          command: 'verify',
          sourcePath: 'unused.cso.py',
          functionName: 'calculate',
          inputs: {},
        },
        100,
      );
      expect(timedOut.kind).toBe('failed');
      if (timedOut.kind !== 'failed') {
        throw new Error('Expected async timeout failure');
      }
      expect(timedOut.diagnostics).toMatchObject([
        {
          code: 'PYTHON_PROCESS_FAILED',
          message: expect.stringContaining('ETIMEDOUT'),
        },
      ]);

      const controller = new AbortController();
      setTimeout(() => controller.abort(new Error('Cancelled by test')), 50);
      const aborted = await runPythonProcessAsync({
        command: 'describe',
        args: [],
        maxBuffer: 1024,
        killSignal: 'SIGKILL',
        signal: controller.signal,
      });
      expect(aborted.error?.message).toBe('Cancelled by test');

      process.env.PYTHON = noisy;
      const overflowed = await runPythonProcessAsync({
        command: 'describe',
        args: [],
        maxBuffer: 256,
        killSignal: 'SIGKILL',
      });
      expect(overflowed.error?.message).toContain('maxBuffer');
    } finally {
      if (previous === undefined) delete process.env.PYTHON;
      else process.env.PYTHON = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === 'win32')(
  'single-file dev server serves concurrent HTTP requests while Python is running',
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'cso-dev-nonblocking-'));
    const sourcePath = join(directory, 'calc.cso.py');
    const startedFile = join(directory, 'execute-started');
    const releaseFile = join(directory, 'execute-release');
    const stubPython = join(directory, 'gated-python');
    writeFileSync(sourcePath, '# stub\n');
    const sourceManifest = [
      { moduleId: 'calc.cso.py', sha256: 'a'.repeat(64) },
    ];
    const definitionResponse = {
      ok: true,
      definition: {
        version: '1',
        function: 'calculate',
        fingerprint: 'c'.repeat(64),
        entryModuleId: 'calc.cso.py',
        entrySourceHash: 'a'.repeat(64),
        sourceManifest,
        sourceClosureHash: sourceClosureHash(sourceManifest),
        inputs: [],
        outputs: [],
      },
      diagnostics: [],
    };
    writeFileSync(
      stubPython,
      `#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
const cmdIndex = process.argv.indexOf('cso_python') + 1;
const command = process.argv[cmdIndex];
if (command === 'describe') {
  process.stdout.write(${JSON.stringify(JSON.stringify(definitionResponse))});
  process.exit(0);
}
if (command === 'execute') {
  writeFileSync(${JSON.stringify(startedFile)}, 'started');
  const timer = setInterval(() => {
    if (existsSync(${JSON.stringify(releaseFile)})) {
      clearInterval(timer);
      process.stdout.write(JSON.stringify({ ok: false, diagnostics: [{ code: 'STUB_DONE', stage: 'execution', message: 'done' }] }));
      process.exit(1);
    }
  }, 10);
  setTimeout(() => process.exit(1), 10000).unref();
}
`,
      { mode: 0o755 },
    );
    const previous = process.env.PYTHON;
    process.env.PYTHON = stubPython;
    const server = await startDevServer({
      sourcePath,
      functionName: 'calculate',
      port: 0,
    });
    try {
      const slowCalc = fetch(`${server.origin}/api/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"inputs":{}}',
      });
      await expect.poll(() => existsSync(startedFile)).toBe(true);

      // While Python execute is blocked on releaseFile, concurrent HTTP requests must succeed immediately.
      const [pageRes, scriptRes] = await Promise.all([
        fetch(`${server.origin}/`),
        fetch(`${server.origin}/app.js`),
      ]);
      expect(pageRes.status).toBe(200);
      expect(scriptRes.status).toBe(200);
      expect(existsSync(releaseFile)).toBe(false);

      writeFileSync(releaseFile, 'go');
      const calcRes = await slowCalc;
      expect(calcRes.status).toBe(422);
    } finally {
      writeFileSync(releaseFile, 'go');
      await server.close();
      if (previous === undefined) delete process.env.PYTHON;
      else process.env.PYTHON = previous;
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
