import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CalculationSourceObjectSchema,
  createPythonFromSheetDocument,
  createSheetFromCalculationSourceObject,
} from '@cs-object/core';

const libraryDir = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(libraryDir, 'fixtures/og-cso');
const sourceAssetsArg = process.argv[2];

if (!sourceAssetsArg) {
  process.stderr.write(
    'Usage: node library/scripts/freeze-og-cso.mjs <path-to-og-assets-dir>\n',
  );
  process.exit(2);
}

const assetsDir = resolve(sourceAssetsArg);
const csDir = join(assetsDir, 'calculation-sources');
const twDir = join(assetsDir, 'template-workspaces');
const hashesPath = join(
  assetsDir,
  'document-preservation/unchanged-reference-hashes.json',
);

if (!existsSync(csDir)) {
  process.stderr.write(`Missing calculation-sources directory: ${csDir}\n`);
  process.exit(1);
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Explicit notation scopes matching examples/section-properties/unequal_tapered_i_beam/calculate.cso.py.
const NOTATION_SCOPES = new Map([
  [
    '12-basic-section-properties-unequal-tapered-i-beam-wsw45ef1741.json',
    new Map([
      ['wsy5080e7861a', 'x-axis'],
      ['wsy1205120995', 'y-axis'],
    ]),
  ],
]);

// Known upstream export quirks retained verbatim in the frozen snapshots for traceability.
const KNOWN_QUIRKS = new Map([
  [
    '05-basic-section-properties-circle-wsw2e67b7da.json',
    [
      'C_y description reads "Distance to centroid (x-axis)" in original export.',
    ],
  ],
  [
    '12-basic-section-properties-unequal-tapered-i-beam-wsw45ef1741.json',
    [
      'Original export contains four known geometric formula errors documented in examples/section-properties/README.md; frozen verbatim here as a regression baseline.',
    ],
  ],
  [
    '45-pure-bending-effective-section-properties-hot-formed-I-sections-wsw2e0f7600.json',
    [
      'Primary root section is titled "Effective Section Properties - Compression" in original export (copy-paste from #29).',
    ],
  ],
  [
    '52-pure-bending-effective-section-properties-hot-formed-tees-split-from-I-section-wsw2533a7de.json',
    [
      'Original export section title includes "(WIP)"; review before promoting to published library.',
    ],
  ],
]);

let expectedHashes = new Map();
let sourceCommit = null;
if (existsSync(hashesPath)) {
  const baseline = JSON.parse(readFileSync(hashesPath, 'utf8'));
  sourceCommit = baseline.base ?? null;
  expectedHashes = new Map(
    baseline.files.map((entry) => [entry.path, entry.sha256]),
  );
}

function walkReachableSections(doc) {
  const byId = new Map(doc.sections.map((section) => [section.id, section]));
  const visited = new Set();
  const stack = [...doc.rootSectionIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (visited.has(id) || !byId.has(id)) continue;
    visited.add(id);
    for (const item of byId.get(id).items) {
      if (item.kind === 'section') stack.push(item.id);
    }
  }
  return visited;
}

function pruneValueTreeNodes(valueTree) {
  const byKey = new Map(valueTree.nodes.map((node) => [node.key, node]));
  const visited = new Set();
  const stack = [valueTree.rootKey];
  while (stack.length > 0) {
    const key = stack.pop();
    if (visited.has(key) || !byKey.has(key)) continue;
    visited.add(key);
    for (const arg of byKey.get(key).funcArgs ?? []) stack.push(arg.key);
  }
  const nodes = valueTree.nodes.filter((node) => visited.has(node.key));
  return {
    valueTree: { ...valueTree, nodes },
    removed: valueTree.nodes.length - nodes.length,
  };
}

function tagUnsafeIntegers(value, counter) {
  if (Array.isArray(value))
    return value.map((item) => tagUnsafeIntegers(item, counter));
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    out[key] = tagUnsafeIntegers(entry, counter);
  }
  if (
    out.kind === 'number' &&
    typeof out.value === 'number' &&
    Number.isFinite(out.value) &&
    Number.isInteger(out.value) &&
    !Number.isSafeInteger(out.value) &&
    out.numericKind === undefined
  ) {
    out.numericKind = 'float';
    counter.tagged += 1;
  }
  return out;
}

mkdirSync(outDir, { recursive: true });

const files = readdirSync(csDir)
  .filter((name) => name.endsWith('.json') && !name.startsWith('_'))
  .sort();

const rawManifestPath = join(csDir, '_manifest.json');
const rawManifest = existsSync(rawManifestPath)
  ? JSON.parse(readFileSync(rawManifestPath, 'utf8'))
  : [];
const manifestByFile = new Map(rawManifest.map((entry) => [entry.file, entry]));

const frozenHashesPath = join(outDir, 'frozen-hashes.json');
const existingReportIds = new Map();
if (existsSync(frozenHashesPath)) {
  const previous = JSON.parse(readFileSync(frozenHashesPath, 'utf8'));
  for (const entry of previous.files ?? []) {
    if (entry.file && entry.reportId) {
      existingReportIds.set(entry.file, entry.reportId);
    }
  }
}

const hashEntries = [];
const frozenManifest = [];
let totalFrozenBytes = 0;

for (const file of files) {
  const rawBytes = readFileSync(join(csDir, file));
  const originalSha256 = sha256(rawBytes);
  const expectedCs = expectedHashes.get(`assets/calculation-sources/${file}`);
  if (expectedCs && expectedCs !== originalSha256) {
    throw new Error(
      `${file}: calculation-sources SHA-256 mismatch vs unchanged-reference-hashes.json`,
    );
  }

  let workspaceSha256 = null;
  const twPath = join(twDir, file);
  if (existsSync(twPath)) {
    workspaceSha256 = sha256(readFileSync(twPath));
    const expectedTw = expectedHashes.get(`assets/template-workspaces/${file}`);
    if (expectedTw && expectedTw !== workspaceSha256) {
      throw new Error(
        `${file}: template-workspaces SHA-256 mismatch vs unchanged-reference-hashes.json`,
      );
    }
  }

  const raw = JSON.parse(rawBytes.toString('utf8'));
  const reachableSectionIds = walkReachableSections(raw);
  const detachedItems = raw.detachedItems ?? [];
  const detachedSymbolIds = new Set(
    detachedItems
      .filter((item) => item.kind === 'symbol')
      .map((item) => item.symbol.id),
  );

  const scopes = NOTATION_SCOPES.get(file);
  let removedValueTreeNodes = 0;
  let scopedSymbols = 0;
  let reachableSymbols = 0;
  let reachableInputs = 0;
  let reachableFormulas = 0;
  let booleanSymbols = 0;
  const reachableSymbolIds = new Set();

  for (const section of raw.sections) {
    if (!reachableSectionIds.has(section.id)) continue;
    for (const item of section.items) {
      if (item.kind === 'symbol') reachableSymbolIds.add(item.symbol.id);
    }
  }

  const sections = [];
  for (const section of raw.sections) {
    if (!reachableSectionIds.has(section.id)) continue;
    const items = section.items.map((item) => {
      if (item.kind !== 'symbol') return item;
      const pruned = pruneValueTreeNodes(item.symbol.valueTree);
      removedValueTreeNodes += pruned.removed;
      for (const node of pruned.valueTree.nodes) {
        if (node.mode !== 'SYMBOL') continue;
        const targetId = node.symbol?.id;
        if (
          targetId &&
          detachedSymbolIds.has(targetId) &&
          !reachableSymbolIds.has(targetId)
        ) {
          throw new Error(
            `${file}: reachable symbol ${item.symbol.id} references detached symbol ${targetId}`,
          );
        }
      }
      reachableSymbols += 1;
      if (
        pruned.valueTree.nodes.length === 1 &&
        pruned.valueTree.nodes[0].mode === 'LITERAL'
      ) {
        reachableInputs += 1;
      } else {
        reachableFormulas += 1;
      }
      if (pruned.valueTree.result?.kind === 'boolean') booleanSymbols += 1;

      const symbol = { ...item.symbol, valueTree: pruned.valueTree };
      const scope = scopes?.get(symbol.id);
      if (scope) {
        symbol.notationScope = scope;
        scopedSymbols += 1;
      }
      return { ...item, symbol };
    });
    sections.push({ ...section, items });
  }

  const floatCounter = { tagged: 0 };
  const removedSections = raw.sections.length - sections.length;
  const removedDetachedItems = detachedItems.length;

  const transforms = [];
  if (removedDetachedItems > 0) transforms.push('prune-detached-items');
  if (removedSections > 0) transforms.push('prune-unreachable-sections');
  if (removedValueTreeNodes > 0)
    transforms.push('prune-unreachable-value-tree-nodes');
  if (scopedSymbols > 0) transforms.push('scope-duplicate-glyphs');

  const tagged = tagUnsafeIntegers(
    {
      ...raw,
      detachedItems: [],
      sections,
      source: {
        ...raw.source,
        metadata: {
          ...(raw.source?.metadata ?? {}),
          frozenProvenance: {
            originalFile: file,
            originalSha256,
            ...(workspaceSha256 ? { workspaceSha256 } : {}),
            ...(sourceCommit ? { sourceCommit } : {}),
          },
        },
      },
    },
    floatCounter,
  );
  if (floatCounter.tagged > 0) transforms.push('tag-unsafe-integer-float');
  tagged.source.metadata.frozenProvenance.transforms = transforms;

  const parsed = CalculationSourceObjectSchema.parse(tagged);
  const calculation = createSheetFromCalculationSourceObject(parsed, {
    id: file,
    label: parsed.title,
  });
  if (
    calculation.diagnostics.unresolvedReferences !== 0 ||
    calculation.diagnostics.unsupportedFunctions !== 0
  ) {
    throw new Error(
      `${file}: unexpected sheet diagnostics ${JSON.stringify(calculation.diagnostics)}`,
    );
  }
  createPythonFromSheetDocument(calculation.sheet);

  const output = `${JSON.stringify(parsed)}\n`;
  const outBytes = Buffer.from(output, 'utf8');
  const frozenSha256 = sha256(outBytes);
  const target = join(outDir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, outBytes);
  totalFrozenBytes += outBytes.length;

  const reportId = existingReportIds.get(file);
  hashEntries.push({
    file,
    ...(reportId ? { reportId } : {}),
    originalSha256,
    ...(workspaceSha256 ? { workspaceSha256 } : {}),
    frozenSha256,
    sizeBytes: outBytes.length,
    counts: {
      reachableSections: sections.length,
      reachableSymbols,
      reachableInputs,
      reachableFormulas,
      booleanSymbols,
      removedSections,
      removedDetachedItems,
      removedValueTreeNodes,
      taggedUnsafeFloats: floatCounter.tagged,
      scopedSymbols,
    },
    transforms,
    notes: KNOWN_QUIRKS.get(file) ?? [],
  });

  const meta = manifestByFile.get(file);
  if (meta) {
    frozenManifest.push({
      index: meta.index,
      file: meta.file,
      category: meta.category,
      subcategory: meta.subcategory,
      title: meta.title,
      sourceId: meta.sourceId,
      rootSectionId: meta.rootSectionId,
      description: meta.description,
      notes: KNOWN_QUIRKS.get(file) ?? [],
    });
  }
}

writeFileSync(
  join(outDir, '_manifest.json'),
  `${JSON.stringify(frozenManifest, null, 2)}\n`,
  'utf8',
);
writeFileSync(
  frozenHashesPath,
  `${JSON.stringify(
    {
      version: 1,
      schemaVersion: '1.0.0',
      sourceCommit,
      count: hashEntries.length,
      totalBytes: totalFrozenBytes,
      files: hashEntries,
    },
    null,
    2,
  )}\n`,
  'utf8',
);

process.stdout.write(
  `Froze ${hashEntries.length} CSO JSON files into ${outDir} (${(totalFrozenBytes / 1048576).toFixed(2)} MiB).\n`,
);
