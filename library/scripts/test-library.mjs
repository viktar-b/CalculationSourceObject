import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compareNumbers,
  parseExecutionResponse,
  ReportManifestSchema,
  verifyExecution,
} from '@cs-object/core';
import { z } from 'zod';
import {
  collectTestCaseFiles,
  failUsage,
  parseConcurrencyValue,
  resolveConcurrency,
  resolvePython,
  toPosixRelPath,
} from './lib-runner-utils.mjs';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
const defaultCasesDir = join(libraryDir, 'tests');
const require = createRequire(import.meta.url);

const USAGE =
  'Usage: node library/scripts/test-library.mjs [<id-or-suite-or-path>...] [--suite <name>] [--cases-dir <dir>] [--concurrency <n>] [--json]';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
let casesDirArg;
let concurrencyArg;
const suiteFilters = [];
const targetFilters = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--json') continue;
  if (arg === '--cases-dir') {
    const value = args[i + 1];
    if (!value || value.startsWith('--')) {
      failUsage('--cases-dir requires a directory path', asJson);
    }
    casesDirArg = resolve(value);
    i += 1;
  } else if (arg === '--suite') {
    const value = args[i + 1];
    if (!value || value.startsWith('--')) {
      failUsage('--suite requires a suite name', asJson);
    }
    suiteFilters.push(value);
    i += 1;
  } else if (arg === '--concurrency') {
    const value = args[i + 1];
    if (!value || value.startsWith('--')) {
      failUsage('--concurrency requires an integer between 1 and 64', asJson);
    }
    concurrencyArg = parseConcurrencyValue(value, '--concurrency', asJson);
    i += 1;
  } else if (arg.startsWith('--')) {
    failUsage(`Unknown option ${arg}. ${USAGE}`, asJson);
  } else {
    targetFilters.push(arg);
  }
}

const concurrency = resolveConcurrency(concurrencyArg, asJson);
const casesDir = casesDirArg ?? defaultCasesDir;

// Strict declarative schema enforcing the non-duplicative testing policy:
// - No hardcoded expected numerical outputs or re-implemented formulas.
// - Valid cases exercise branches through cso_python execute + Core verifyExecution.
// - Rejections confirm bounds / choice / assert guards reject invalid inputs.
// - Invariants check monotonicity, bounding inequalities, and symmetry identities.
const FiniteNumberSchema = z.number().finite();
const ComparisonOpSchema = z.enum(['<', '<=', '>', '>=', '==']);

const RangeFields = {
  gt: FiniteNumberSchema.optional(),
  ge: FiniteNumberSchema.optional(),
  lt: FiniteNumberSchema.optional(),
  le: FiniteNumberSchema.optional(),
};

function validateRangeBounds(obj, ctx) {
  const hasLower = obj.gt !== undefined || obj.ge !== undefined;
  const hasUpper = obj.lt !== undefined || obj.le !== undefined;
  if (!hasLower && !hasUpper) {
    ctx.addIssue({
      code: 'custom',
      message: 'Range check requires at least one of gt, ge, lt, or le',
    });
    return;
  }
  if (obj.gt !== undefined && obj.ge !== undefined) {
    ctx.addIssue({
      code: 'custom',
      message: 'Range check cannot specify both gt and ge',
    });
  }
  if (obj.lt !== undefined && obj.le !== undefined) {
    ctx.addIssue({
      code: 'custom',
      message: 'Range check cannot specify both lt and le',
    });
  }
  const lowers = [obj.gt, obj.ge].filter((value) => value !== undefined);
  const uppers = [obj.lt, obj.le].filter((value) => value !== undefined);
  const tightestLower = lowers.length > 0 ? Math.max(...lowers) : undefined;
  const tightestUpper = uppers.length > 0 ? Math.min(...uppers) : undefined;
  if (
    tightestLower !== undefined &&
    tightestUpper !== undefined &&
    tightestLower >= tightestUpper
  ) {
    ctx.addIssue({
      code: 'custom',
      message:
        'Range check must specify a non-degenerate interval (lower < upper); hardcoded point values are disallowed by testing policy',
    });
  }
}

const BoundCaseCheckSchema = z.strictObject({
  kind: z.literal('bound'),
  left: z.string().min(1),
  op: ComparisonOpSchema,
  right: z.string().min(1),
});

const RangeCaseCheckSchema = z
  .strictObject({
    kind: z.literal('range'),
    output: z.string().min(1),
    ...RangeFields,
  })
  .superRefine(validateRangeBounds);

const BranchFlagCaseCheckSchema = z.strictObject({
  kind: z.literal('branchFlag'),
  output: z.string().min(1),
  value: z.number().int().min(0).max(4),
});

const CaseCheckSchema = z.discriminatedUnion('kind', [
  BoundCaseCheckSchema,
  RangeCaseCheckSchema,
  BranchFlagCaseCheckSchema,
]);

const ValidCaseSchema = z.strictObject({
  id: z.string().min(1),
  target: z.string().min(1),
  branch: z.string().min(1),
  inputs: z.record(z.string(), FiniteNumberSchema).default({}),
  checks: z.array(CaseCheckSchema).default([]),
});

const GuardKindSchema = z.enum(['bounds', 'assert', 'choice']);

const RejectionCaseSchema = z.strictObject({
  id: z.string().min(1),
  target: z.string().min(1),
  guard: GuardKindSchema,
  reason: z.string().min(1),
  inputs: z.record(z.string(), FiniteNumberSchema),
  expectedCodes: z.array(z.string().min(1)).min(1).optional(),
  messageIncludes: z.string().min(1).optional(),
});

const MonotonicityInvariantSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal('monotonicity'),
  description: z.string().min(1),
  output: z.string().min(1),
  direction: z.enum([
    'non-increasing',
    'strictly-decreasing',
    'non-decreasing',
    'strictly-increasing',
  ]),
  cases: z.array(z.string().min(1)).min(2),
});

const BoundInvariantSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal('bound'),
  description: z.string().min(1),
  cases: z.array(z.string().min(1)).min(1),
  left: z.string().min(1),
  op: ComparisonOpSchema,
  right: z.string().min(1),
});

const RangeInvariantSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: z.literal('range'),
    description: z.string().min(1),
    cases: z.array(z.string().min(1)).min(1),
    output: z.string().min(1),
    ...RangeFields,
  })
  .superRefine(validateRangeBounds);

const IdentityInvariantSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal('identity'),
  description: z.string().min(1),
  leftCase: z.string().min(1),
  rightCase: z.string().min(1),
  pairs: z.array(z.tuple([z.string().min(1), z.string().min(1)])).min(1),
});

const InvariantSchema = z.discriminatedUnion('kind', [
  MonotonicityInvariantSchema,
  BoundInvariantSchema,
  RangeInvariantSchema,
  IdentityInvariantSchema,
]);

const SuiteSchema = z
  .strictObject({
    schemaVersion: z.literal('1'),
    suite: z.string().min(1),
    description: z.string().min(1),
    cases: z.array(ValidCaseSchema).default([]),
    rejections: z.array(RejectionCaseSchema).default([]),
    invariants: z.array(InvariantSchema).default([]),
  })
  .superRefine((suite, ctx) => {
    const validIds = new Set();
    for (const [index, item] of suite.cases.entries()) {
      if (validIds.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cases', index, 'id'],
          message: `Duplicate case id '${item.id}' in suite '${suite.suite}'`,
        });
      }
      validIds.add(item.id);
    }
    const rejectionIds = new Set();
    for (const [index, item] of suite.rejections.entries()) {
      if (validIds.has(item.id) || rejectionIds.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['rejections', index, 'id'],
          message: `Duplicate rejection id '${item.id}' in suite '${suite.suite}'`,
        });
      }
      rejectionIds.add(item.id);
    }
    const invariantIds = new Set();
    for (const [index, inv] of suite.invariants.entries()) {
      if (invariantIds.has(inv.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['invariants', index, 'id'],
          message: `Duplicate invariant id '${inv.id}' in suite '${suite.suite}'`,
        });
      }
      invariantIds.add(inv.id);
      const refs =
        inv.kind === 'identity' ? [inv.leftCase, inv.rightCase] : inv.cases;
      for (const ref of refs) {
        if (!validIds.has(ref)) {
          ctx.addIssue({
            code: 'custom',
            path: ['invariants', index],
            message: `Invariant '${inv.id}' references unknown case '${ref}'`,
          });
        }
      }
    }
  });

const GUARD_DEFAULT_CODES = {
  bounds: ['INPUT_OUT_OF_RANGE'],
  choice: ['INPUT_CHOICE_INVALID'],
  assert: ['INPUT_PRECONDITION_FAILED'],
};

function isolatedEnv(python) {
  const env = { ...process.env, PYTHON: python };
  for (const key of ['PYTHONPATH', 'PYTHONHOME', 'NODE_PATH']) {
    Reflect.deleteProperty(env, key);
  }
  return env;
}

function runPythonExecuteAsync(python, executeArgs) {
  return new Promise((resolveResult) => {
    const child = spawn(
      python,
      ['-I', '-X', 'utf8', '-m', 'cso_python', 'execute', ...executeArgs],
      {
        env: isolatedEnv(python),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    const finish = (status, signal, error) => {
      if (settled) return;
      settled = true;
      resolveResult({
        status,
        signal,
        error,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    };
    child.stdout?.on('data', (chunk) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr?.on('data', (chunk) => stderrChunks.push(Buffer.from(chunk)));
    child.once('error', (error) => finish(null, null, error));
    child.once('close', (code, signal) => finish(code, signal, undefined));
  });
}

async function runWithConcurrency(items, limit, worker) {
  const out = new Array(items.length);
  let nextIndex = 0;
  let firstError;
  let hasError = false;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!hasError) {
      const index = nextIndex;
      if (index >= items.length) return;
      nextIndex += 1;
      try {
        out[index] = await worker(items[index], index);
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
        return;
      }
    }
  });
  await Promise.allSettled(workers);
  if (hasError) throw firstError;
  return out;
}

function buildTargetResolver(reports, workDir) {
  const byId = new Map(reports.map((entry) => [entry.id, entry]));
  const bySource = new Map();
  for (const entry of reports) {
    bySource.set(entry.source, entry);
    if (entry.source.startsWith('calculations/')) {
      bySource.set(entry.source.slice('calculations/'.length), entry);
    }
  }
  return (spec) => {
    const matched = byId.get(spec) ?? bySource.get(spec);
    if (matched) {
      return {
        id: matched.id,
        source: matched.source,
        sourcePath: join(workDir, matched.source),
        functionName: matched.function,
        projectRoot: matched.projectRoot
          ? join(workDir, matched.projectRoot)
          : undefined,
      };
    }
    const normalized = spec.startsWith('calculations/')
      ? spec
      : `calculations/${spec}`;
    const candidate = join(workDir, normalized);
    if (candidate.endsWith('.cso.py') && existsSync(candidate)) {
      return {
        id: spec,
        source: normalized,
        sourcePath: candidate,
        functionName: 'calculate',
        projectRoot: join(workDir, 'calculations'),
      };
    }
    throw new Error(`Unknown library target '${spec}'`);
  };
}

function matchesTargetFilter(targetSpec, reportById, filters) {
  if (filters.length === 0) return true;
  const report = reportById.get(targetSpec);
  const relWithoutPrefix = (report?.source ?? targetSpec).replace(
    /^calculations\//,
    '',
  );
  return filters.some((filter) => {
    const cleanFilter = filter
      .replace(/^library\//, '')
      .replace(/^calculations\//, '');
    return (
      filter === targetSpec ||
      (report && filter === report.id) ||
      filter === report?.source ||
      cleanFilter === relWithoutPrefix
    );
  });
}

function compareBound(left, op, right) {
  if (op === '==') return compareNumbers(left, right).matches;
  const close = compareNumbers(left, right).matches;
  if (op === '<=') return left <= right || close;
  if (op === '>=') return left >= right || close;
  if (op === '<') return left < right && !close;
  if (op === '>') return left > right && !close;
  return false;
}

function evaluateRange(value, spec) {
  const violations = [];
  if (spec.gt !== undefined && !(value > spec.gt)) {
    violations.push(`expected > ${spec.gt}, got ${value}`);
  }
  if (spec.ge !== undefined && !(value >= spec.ge)) {
    violations.push(`expected >= ${spec.ge}, got ${value}`);
  }
  if (spec.lt !== undefined && !(value < spec.lt)) {
    violations.push(`expected < ${spec.lt}, got ${value}`);
  }
  if (spec.le !== undefined && !(value <= spec.le)) {
    violations.push(`expected <= ${spec.le}, got ${value}`);
  }
  return violations;
}

function checkBound(outputs, spec, diagnostics, contextPrefix = '') {
  const left = outputs[spec.left];
  const right = outputs[spec.right];
  if (left === undefined || right === undefined) {
    diagnostics.push({
      code: 'MISSING_OUTPUT',
      message: contextPrefix
        ? `${contextPrefix} missing output (${spec.left}=${String(left)}, ${spec.right}=${String(right)})`
        : `Bound check references missing output (${spec.left}=${String(left)}, ${spec.right}=${String(right)})`,
    });
  } else if (!compareBound(left, spec.op, right)) {
    diagnostics.push({
      code: 'BOUND_VIOLATED',
      message: contextPrefix
        ? `${contextPrefix}: expected ${spec.left} (${left}) ${spec.op} ${spec.right} (${right})`
        : `Expected ${spec.left} (${left}) ${spec.op} ${spec.right} (${right})`,
    });
  }
}

function checkRange(outputs, spec, diagnostics, contextPrefix = '') {
  const value = outputs[spec.output];
  if (value === undefined) {
    diagnostics.push({
      code: 'MISSING_OUTPUT',
      message: contextPrefix
        ? `${contextPrefix} missing output '${spec.output}'`
        : `Range check references missing output '${spec.output}'`,
    });
    return;
  }
  for (const msg of evaluateRange(value, spec)) {
    diagnostics.push({
      code: 'RANGE_VIOLATED',
      message: contextPrefix
        ? `${contextPrefix} ${spec.output}: ${msg}`
        : `${spec.output}: ${msg}`,
    });
  }
}

function extractRootOutputs(execution) {
  const outputs = {};
  const list = execution.authoring?.outputs ?? [];
  for (const item of list) {
    if (item.invocationId === execution.entry.invocationId) {
      outputs[item.name] = item.value;
    }
  }
  return outputs;
}

async function executeTargetCase(python, resolveTarget, item, options) {
  let target;
  try {
    target = resolveTarget(item.target);
  } catch (error) {
    return {
      ok: false,
      targetId: item.target,
      diagnostics: [
        {
          code: 'UNKNOWN_TARGET',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
  const executeArgs = [
    target.sourcePath,
    '--function',
    target.functionName,
    ...(target.projectRoot ? ['--project-root', target.projectRoot] : []),
    '--inputs-json',
    JSON.stringify(item.inputs),
    '--supported-execution-protocol',
    '4',
    '--supported-execution-protocol',
    '5',
  ];
  const proc = await runPythonExecuteAsync(python, executeArgs);
  if (
    proc.error ||
    proc.signal ||
    (options.requireZeroExit && proc.status !== 0)
  ) {
    return {
      ok: false,
      targetId: target.id,
      diagnostics: [
        {
          code: options.processErrorCode,
          message:
            proc.error?.message ??
            (proc.signal
              ? `Python terminated by ${proc.signal}`
              : `Python exited with status ${proc.status}: ${(proc.stderr || proc.stdout).trim()}`),
        },
      ],
    };
  }
  let rawJson;
  try {
    rawJson = JSON.parse(proc.stdout);
  } catch (error) {
    return {
      ok: false,
      targetId: target.id,
      diagnostics: [
        {
          code: options.invalidJsonCode,
          message: options.invalidJsonMessage
            ? options.invalidJsonMessage(proc)
            : error instanceof Error
              ? error.message
              : String(error),
        },
      ],
    };
  }
  const parsed = parseExecutionResponse(rawJson);
  if (!parsed.success) {
    return {
      ok: false,
      targetId: target.id,
      diagnostics: parsed.error.issues.map((issue) => ({
        code: 'CONTRACT_INVALID',
        message: `${issue.path.join('.')}: ${issue.message}`,
      })),
    };
  }
  return {
    ok: true,
    targetId: target.id,
    proc,
    response: parsed.data,
  };
}

async function runValidCase(python, resolveTarget, item) {
  const executed = await executeTargetCase(python, resolveTarget, item, {
    requireZeroExit: true,
    processErrorCode: 'EXECUTION_FAILED',
    invalidJsonCode: 'INVALID_EXECUTION_JSON',
  });
  if (!executed.ok) {
    return {
      id: item.id,
      target: executed.targetId,
      branch: item.branch,
      ok: false,
      diagnostics: executed.diagnostics,
    };
  }
  if (!executed.response.ok) {
    return {
      id: item.id,
      target: executed.targetId,
      branch: item.branch,
      ok: false,
      diagnostics: executed.response.diagnostics,
    };
  }
  const execution = executed.response.execution;
  const verified = verifyExecution({ execution });
  if (
    !verified.ok ||
    verified.checks.sourceToDocumentConsistency.status !== 'passed' ||
    verified.checks.formulaConsistency.status === 'failed'
  ) {
    return {
      id: item.id,
      target: executed.targetId,
      branch: item.branch,
      ok: false,
      diagnostics: verified.diagnostics,
    };
  }
  const outputs = extractRootOutputs(execution);
  const diagnostics = [];
  for (const [name, value] of Object.entries(outputs)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      diagnostics.push({
        code: 'NON_FINITE_OUTPUT',
        message: `Output '${name}' is not a finite number (${String(value)})`,
      });
    }
  }
  for (const check of item.checks) {
    if (check.kind === 'bound') {
      checkBound(outputs, check, diagnostics);
    } else if (check.kind === 'range') {
      checkRange(outputs, check, diagnostics);
    } else if (check.kind === 'branchFlag') {
      const value = outputs[check.output];
      if (value === undefined) {
        diagnostics.push({
          code: 'MISSING_OUTPUT',
          message: `Branch flag check references missing output '${check.output}'`,
        });
      } else if (!Object.is(value, check.value)) {
        diagnostics.push({
          code: 'BRANCH_MISMATCH',
          message: `Expected branch indicator ${check.output} == ${check.value}, got ${value}`,
        });
      }
    }
  }
  return {
    id: item.id,
    target: executed.targetId,
    branch: item.branch,
    ok: diagnostics.length === 0,
    outputCount: Object.keys(outputs).length,
    outputs,
    diagnostics,
  };
}

async function runRejectionCase(python, resolveTarget, item) {
  const executed = await executeTargetCase(python, resolveTarget, item, {
    requireZeroExit: false,
    processErrorCode: 'PYTHON_PROCESS_FAILED',
    invalidJsonCode: 'INVALID_REJECTION_JSON',
    invalidJsonMessage: (proc) =>
      `Expected structured rejection JSON, got exit ${proc.status}: ${(proc.stderr || proc.stdout).trim()}`,
  });
  if (!executed.ok) {
    return {
      id: item.id,
      target: executed.targetId,
      guard: item.guard,
      reason: item.reason,
      ok: false,
      diagnostics: executed.diagnostics,
    };
  }
  if (executed.response.ok || executed.proc.status === 0) {
    return {
      id: item.id,
      target: executed.targetId,
      guard: item.guard,
      reason: item.reason,
      ok: false,
      diagnostics: [
        {
          code: 'EXPECTED_REJECTION_PASSED',
          message: `Invalid input was unexpectedly accepted (expected ${item.guard} guard rejection)`,
        },
      ],
    };
  }
  const expectedCodes = item.expectedCodes ?? GUARD_DEFAULT_CODES[item.guard];
  const actualCodes = executed.response.diagnostics.map((d) => d.code);
  const codeMatched = actualCodes.some((code) => expectedCodes.includes(code));
  const diagnostics = [];
  if (!codeMatched) {
    diagnostics.push({
      code: 'REJECTION_CODE_MISMATCH',
      message: `Expected diagnostic code in [${expectedCodes.join(', ')}], got [${actualCodes.join(', ')}]: ${executed.response.diagnostics.map((d) => d.message).join('; ')}`,
    });
  }
  if (
    item.messageIncludes &&
    !executed.response.diagnostics.some((d) =>
      d.message.includes(item.messageIncludes),
    )
  ) {
    diagnostics.push({
      code: 'REJECTION_MESSAGE_MISMATCH',
      message: `Expected rejection message containing ${JSON.stringify(item.messageIncludes)}, got: ${executed.response.diagnostics.map((d) => d.message).join('; ')}`,
    });
  }
  return {
    id: item.id,
    target: executed.targetId,
    guard: item.guard,
    reason: item.reason,
    ok: diagnostics.length === 0,
    actualCodes,
    diagnostics,
  };
}

function evaluateInvariant(invariant, caseResultById) {
  const diagnostics = [];
  const lookup = (caseId) => {
    const res = caseResultById.get(caseId);
    if (!res?.ok || !res.outputs) {
      diagnostics.push({
        code: 'INVARIANT_DEPENDENCY_FAILED',
        message: `Referenced case '${caseId}' did not pass verification`,
      });
      return undefined;
    }
    return res.outputs;
  };

  if (invariant.kind === 'monotonicity') {
    const values = [];
    for (const caseId of invariant.cases) {
      const outputs = lookup(caseId);
      if (!outputs) continue;
      const value = outputs[invariant.output];
      if (value === undefined) {
        diagnostics.push({
          code: 'MISSING_OUTPUT',
          message: `Case '${caseId}' missing output '${invariant.output}'`,
        });
      } else {
        values.push({ caseId, value });
      }
    }
    if (diagnostics.length === 0) {
      const opMap = {
        'non-increasing': '>=',
        'strictly-decreasing': '>',
        'non-decreasing': '<=',
        'strictly-increasing': '<',
      };
      const op = opMap[invariant.direction];
      for (let i = 0; i < values.length - 1; i += 1) {
        const prev = values[i];
        const next = values[i + 1];
        if (!compareBound(prev.value, op, next.value)) {
          diagnostics.push({
            code: 'MONOTONICITY_VIOLATED',
            message: `${invariant.output} not ${invariant.direction} from ${prev.caseId} (${prev.value}) to ${next.caseId} (${next.value})`,
          });
        }
      }
    }
  } else if (invariant.kind === 'bound') {
    for (const caseId of invariant.cases) {
      const outputs = lookup(caseId);
      if (!outputs) continue;
      checkBound(outputs, invariant, diagnostics, `Case '${caseId}'`);
    }
  } else if (invariant.kind === 'range') {
    for (const caseId of invariant.cases) {
      const outputs = lookup(caseId);
      if (!outputs) continue;
      checkRange(outputs, invariant, diagnostics, `Case '${caseId}'`);
    }
  } else if (invariant.kind === 'identity') {
    const leftOutputs = lookup(invariant.leftCase);
    const rightOutputs = lookup(invariant.rightCase);
    if (leftOutputs && rightOutputs) {
      for (const [leftKey, rightKey] of invariant.pairs) {
        const leftVal = leftOutputs[leftKey];
        const rightVal = rightOutputs[rightKey];
        if (leftVal === undefined || rightVal === undefined) {
          diagnostics.push({
            code: 'MISSING_OUTPUT',
            message: `Missing output for identity pair ${invariant.leftCase}.${leftKey} (${String(leftVal)}) == ${invariant.rightCase}.${rightKey} (${String(rightVal)})`,
          });
        } else if (!compareNumbers(leftVal, rightVal).matches) {
          diagnostics.push({
            code: 'IDENTITY_VIOLATED',
            message: `Expected ${invariant.leftCase}.${leftKey} (${leftVal}) == ${invariant.rightCase}.${rightKey} (${rightVal})`,
          });
        }
      }
    }
  }

  return {
    id: invariant.id,
    kind: invariant.kind,
    description: invariant.description,
    ok: diagnostics.length === 0,
    diagnostics,
  };
}

try {
  const reports = ReportManifestSchema.parse(
    JSON.parse(readFileSync(join(libraryDir, 'reports.json'), 'utf8')),
  );
  const reportById = new Map(reports.map((entry) => [entry.id, entry]));

  const suiteFiles = collectTestCaseFiles(casesDir);
  if (suiteFiles.length === 0) {
    throw new Error(`No *.cases.json test suites found under ${casesDir}`);
  }

  const parsedSuites = [];
  for (const filePath of suiteFiles) {
    const rawText = readFileSync(filePath, 'utf8');
    let raw;
    try {
      raw = JSON.parse(rawText);
    } catch (error) {
      throw new Error(
        `Invalid JSON in ${toPosixRelPath(libraryDir, filePath)}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const parsed = SuiteSchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `  - ${issue.path.join('.') || '$'}: ${issue.message}`)
        .join('\n');
      throw new Error(
        `Invalid test suite schema in ${toPosixRelPath(libraryDir, filePath)}:\n${issues}`,
      );
    }
    parsedSuites.push({
      file: toPosixRelPath(casesDir, filePath),
      suite: parsed.data,
    });
  }

  const selectedSuites = parsedSuites.filter(({ suite, file }) => {
    if (
      suiteFilters.length > 0 &&
      !suiteFilters.includes(suite.suite) &&
      !suiteFilters.includes(file)
    ) {
      return false;
    }
    if (targetFilters.length === 0) return true;
    if (targetFilters.includes(suite.suite) || targetFilters.includes(file)) {
      return true;
    }
    const allTargets = [
      ...suite.cases.map((c) => c.target),
      ...suite.rejections.map((r) => r.target),
    ];
    return allTargets.some((t) =>
      matchesTargetFilter(t, reportById, targetFilters),
    );
  });

  if (selectedSuites.length === 0) {
    const emptyPayload = {
      ok: true,
      concurrency,
      suites: 0,
      cases: { total: 0, passed: 0, failed: 0 },
      rejections: { total: 0, passed: 0, failed: 0 },
      invariants: { total: 0, passed: 0, failed: 0 },
      results: [],
    };
    if (asJson) {
      process.stdout.write(`${JSON.stringify(emptyPayload)}\n`);
    } else {
      process.stdout.write('No matching library test suites to run.\n');
    }
    process.exit(0);
  }

  const python = resolvePython(libraryDir);
  const cli = join(
    dirname(require.resolve('@cs-object/cli/package.json')),
    'dist/cli.js',
  );
  if (!existsSync(cli)) {
    throw new Error(
      `Built CLI not found: ${cli} (run npm run build:cli first)`,
    );
  }

  const temp = mkdtempSync(join(tmpdir(), 'cso-library-test-'));
  let failed = false;
  const suiteResults = [];
  const totals = {
    cases: { total: 0, passed: 0, failed: 0 },
    rejections: { total: 0, passed: 0, failed: 0 },
    invariants: { total: 0, passed: 0, failed: 0 },
  };

  try {
    const work = join(temp, 'library');
    cpSync(join(libraryDir, 'calculations'), join(work, 'calculations'), {
      recursive: true,
      filter: (item) =>
        !item.includes('__pycache__') && !item.includes('_cso_bindings'),
    });
    const bindRes = spawnSync(
      process.execPath,
      [cli, 'bindings', join(work, 'calculations')],
      {
        cwd: work,
        env: { ...process.env, PYTHON: python },
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (bindRes.error || bindRes.status !== 0) {
      throw new Error(
        `cso bindings failed (exit ${bindRes.status}):\n${bindRes.error ?? ''}\n${bindRes.stderr || bindRes.stdout}`,
      );
    }

    const resolveTarget = buildTargetResolver(reports, work);

    // Flatten all executable work items across selected suites so the worker
    // pool stays saturated while preserving deterministic per-suite grouping.
    const jobs = [];
    for (const [suiteIndex, { suite }] of selectedSuites.entries()) {
      for (const [caseIndex, item] of suite.cases.entries()) {
        jobs.push({ kind: 'case', suiteIndex, itemIndex: caseIndex, item });
      }
      for (const [rejIndex, item] of suite.rejections.entries()) {
        jobs.push({ kind: 'rejection', suiteIndex, itemIndex: rejIndex, item });
      }
    }

    const jobOutputs = await runWithConcurrency(
      jobs,
      concurrency,
      async (job) =>
        job.kind === 'case'
          ? runValidCase(python, resolveTarget, job.item)
          : runRejectionCase(python, resolveTarget, job.item),
    );

    const perSuiteCases = selectedSuites.map(() => []);
    const perSuiteRejections = selectedSuites.map(() => []);
    for (let i = 0; i < jobs.length; i += 1) {
      const job = jobs[i];
      const output = jobOutputs[i];
      if (job.kind === 'case') {
        perSuiteCases[job.suiteIndex][job.itemIndex] = output;
      } else {
        perSuiteRejections[job.suiteIndex][job.itemIndex] = output;
      }
    }

    for (const [suiteIndex, { file, suite }] of selectedSuites.entries()) {
      const caseResults = perSuiteCases[suiteIndex];
      const rejectionResults = perSuiteRejections[suiteIndex];
      const caseResultById = new Map(
        caseResults.map((entry) => [entry.id, entry]),
      );
      const invariantResults = suite.invariants.map((inv) =>
        evaluateInvariant(inv, caseResultById),
      );

      const stripOutputs = caseResults.map(
        ({ outputs: _outputs, ...rest }) => rest,
      );
      const suiteOk =
        stripOutputs.every((r) => r.ok) &&
        rejectionResults.every((r) => r.ok) &&
        invariantResults.every((r) => r.ok);
      if (!suiteOk) failed = true;

      for (const r of stripOutputs) {
        totals.cases.total += 1;
        if (r.ok) totals.cases.passed += 1;
        else totals.cases.failed += 1;
      }
      for (const r of rejectionResults) {
        totals.rejections.total += 1;
        if (r.ok) totals.rejections.passed += 1;
        else totals.rejections.failed += 1;
      }
      for (const r of invariantResults) {
        totals.invariants.total += 1;
        if (r.ok) totals.invariants.passed += 1;
        else totals.invariants.failed += 1;
      }

      suiteResults.push({
        suite: suite.suite,
        file,
        description: suite.description,
        ok: suiteOk,
        cases: stripOutputs,
        rejections: rejectionResults,
        invariants: invariantResults,
      });
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  if (asJson) {
    process.stdout.write(
      `${JSON.stringify({
        ok: !failed,
        concurrency,
        suites: suiteResults.length,
        cases: totals.cases,
        rejections: totals.rejections,
        invariants: totals.invariants,
        results: suiteResults,
      })}\n`,
    );
  } else {
    for (const suite of suiteResults) {
      const status = suite.ok ? 'PASS' : 'FAIL';
      process.stdout.write(
        `${status} ${suite.suite} (${suite.cases.length} branch case(s), ${suite.rejections.length} rejection(s), ${suite.invariants.length} invariant(s))\n`,
      );
      for (const item of suite.cases) {
        if (!item.ok) {
          process.stdout.write(
            `  FAIL case ${item.id} [${item.target}]: ${item.diagnostics.map((d) => `${d.code}: ${d.message}`).join('; ')}\n`,
          );
        }
      }
      for (const item of suite.rejections) {
        if (!item.ok) {
          process.stdout.write(
            `  FAIL rejection ${item.id} [${item.target}]: ${item.diagnostics.map((d) => `${d.code}: ${d.message}`).join('; ')}\n`,
          );
        }
      }
      for (const item of suite.invariants) {
        if (!item.ok) {
          process.stdout.write(
            `  FAIL invariant ${item.id} (${item.kind}): ${item.diagnostics.map((d) => `${d.code}: ${d.message}`).join('; ')}\n`,
          );
        }
      }
    }
    process.stdout.write(
      `Library test summary: ${totals.cases.passed}/${totals.cases.total} branch case(s), ${totals.rejections.passed}/${totals.rejections.total} rejection(s), ${totals.invariants.passed}/${totals.invariants.total} invariant(s) passed (concurrency ${concurrency}).\n`,
    );
  }
  if (failed) process.exitCode = 1;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    process.stderr.write(`${message}\n`);
  }
  process.exitCode = 1;
}
