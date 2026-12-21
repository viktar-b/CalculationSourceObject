import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  collectCalculationFiles,
  collectFiles,
  toPosixRelPath,
  walkDirectory,
} from './lib-runner-utils.mjs';

export { collectCalculationFiles, collectFiles, toPosixRelPath };

const PYTHON_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const LEGACY_EN1993_CATEGORY_DIRS = new Set([
  'sections',
  'summaries',
  'effective_compression',
  'effective_bending',
  'capacity_compression',
]);
const DISALLOWED_LEGACY_PROPERTY_KEYS = [
  'cross_section_area',
  'mass_per_metre_length',
  'second_moment_of_area_about_major_axis',
  'second_moment_of_area_about_minor_axis',
  'radius_of_gyration_about_major_axis',
  'radius_of_gyration_about_minor_axis',
  'elastic_section_modulus_about_the_major_axis',
  'elastic_section_modulus_about_the_minor_axis',
  'plastic_section_modulus_about_major_axis',
  'plastic_section_modulus_about_minor_axis',
  'buckling_parameter',
  'torsional_index',
];
const DISALLOWED_LEGACY_CLASS_FLAGS_RE = /\bis_class_(?:one|two|three|four)\b/u;
const DISALLOWED_LEGACY_GLYPH_RE =
  /\bglyph\s*=\s*r?['"](?:[KSZ]_\{?"?(?:yy|zz|xx|uu|vv|t|x|y)(?![A-Za-z])|Z_\{?"?P|[Ii]_\{?"?(?:eff,?"?)?(?:xx|x)(?![A-Za-z])|W_\{?"?(?:el|pl|eff),?"?(?:xx|x)(?![A-Za-z]))/u;
const DISALLOWED_BS5950_RE = /\bBS\s*5950\b/iu;
const CONSTANT_PROVIDER_IMPORT_RE =
  /^\s*(?:(?:from|import)\s+_cso_bindings\.shared\.en1993\.(?:material\.elastic_constants|national_annex)\b|from\s+_cso_bindings\.shared\.en1993\.material\s+import\s+(?:[^#\n]*\b|\([^)]*\b)elastic_constants\b|from\s+_cso_bindings\.shared\.en1993\s+import\s+(?:[^#\n]*\b|\([^)]*\b)national_annex\b)/mu;
const CSO_BINDINGS_IMPORT_RE = /^\s*(?:from|import)\s+(?:_cso_bindings|shared)\b/mu;
const SHARED_TO_STEEL_IMPORT_RE =
  /^\s*(?:(?:from|import)\s+(?:_cso_bindings\.)?steel\b|from\s+_cso_bindings\s+import\s+(?:[^#\n]*\b|\([^)]*\b)steel\b)/mu;
const GEOMETRY_TO_EN1993_IMPORT_RE =
  /^\s*(?:(?:from|import)\s+(?:_cso_bindings\.)?shared\.en1993\b|from\s+(?:_cso_bindings\.)?shared\s+import\s+(?:[^#\n]*\b|\([^)]*\b)en1993\b)/mu;
const UNBRACED_NON_ASCII_SUBSCRIPT_RE =
  /([A-Za-z\u0370-\u03FF]\u0304?)_(?!\{)([^\sA-Za-z0-9\u0370-\u03FF_\\–—'"`“”‘’.,;:()[\]{}])/gu;

function decodePythonStringLiteral(source, quoteIndex, isRaw) {
  const quote = source[quoteIndex];
  const isTriple =
    source[quoteIndex + 1] === quote && source[quoteIndex + 2] === quote;
  const endIndex = skipQuotedString(source, quoteIndex);
  const bodyStart = quoteIndex + (isTriple ? 3 : 1);
  const closingLen = isTriple ? 3 : 1;
  const hasClosing =
    endIndex >= bodyStart + closingLen &&
    source.slice(endIndex - closingLen, endIndex) === quote.repeat(closingLen);
  const rawBody = source.slice(
    bodyStart,
    hasClosing ? endIndex - closingLen : endIndex,
  );
  if (isRaw) {
    return { value: rawBody, nextIndex: endIndex };
  }
  const value = rawBody.replace(
    /\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|x[0-9A-Fa-f]{2}|\r?\n|[\\'"nrt])/gu,
    (match, seq) => {
      if (seq === '\\') return '\\';
      if (seq === "'") return "'";
      if (seq === '"') return '"';
      if (seq === 'n') return '\n';
      if (seq === 'r') return '\r';
      if (seq === 't') return '\t';
      if (seq === '\n' || seq === '\r\n') return '';
      if (seq.startsWith('u') || seq.startsWith('U') || seq.startsWith('x')) {
        return String.fromCodePoint(Number.parseInt(seq.slice(1), 16));
      }
      return match;
    },
  );
  return { value, nextIndex: endIndex };
}

function splitTopLevelCallArgs(argsSlice) {
  const args = [];
  let depth = 0;
  let segStart = 0;
  let index = 0;
  while (index < argsSlice.length) {
    const ch = argsSlice[index];
    if (ch === '#') {
      const nl = argsSlice.indexOf('\n', index);
      index = nl === -1 ? argsSlice.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(argsSlice, index);
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 0) {
      args.push(argsSlice.slice(segStart, index));
      segStart = index + 1;
    }
    index += 1;
  }
  if (segStart < argsSlice.length) {
    args.push(argsSlice.slice(segStart));
  }
  return args;
}

function extractStringLiteralsConcat(expr) {
  let out = '';
  let index = 0;
  while (index < expr.length) {
    const ch = expr[index];
    if (ch === '#') {
      const nl = expr.indexOf('\n', index);
      index = nl === -1 ? expr.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let prefixStart = index;
      while (
        prefixStart > 0 &&
        /[rRuUfFbB]/u.test(expr[prefixStart - 1] ?? '')
      ) {
        prefixStart -= 1;
      }
      const prefix =
        prefixStart === 0 || !/[A-Za-z0-9_]/u.test(expr[prefixStart - 1] ?? '')
          ? expr.slice(prefixStart, index)
          : '';
      const { value, nextIndex } = decodePythonStringLiteral(
        expr,
        index,
        /[rR]/u.test(prefix),
      );
      out += value;
      index = nextIndex;
      continue;
    }
    index += 1;
  }
  return out;
}

function extractTextCallContents(source) {
  const contents = [];
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      index = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(source, index);
      continue;
    }
    if (
      ch === 't' &&
      source.startsWith('text', index) &&
      (index === 0 || !/[A-Za-z0-9_.]/u.test(source[index - 1] ?? '')) &&
      !/[A-Za-z0-9_]/u.test(source[index + 4] ?? '')
    ) {
      const prevLine = source.slice(
        Math.max(0, source.lastIndexOf('\n', index - 1) + 1),
        index,
      );
      if (/\b(?:def|import|from)\s+$/u.test(prevLine)) {
        index += 4;
        continue;
      }
      let cursor = index + 4;
      while (cursor < source.length && /[ \t]/u.test(source[cursor] ?? '')) {
        cursor += 1;
      }
      if (source[cursor] === '(') {
        const argsStart = cursor + 1;
        cursor = argsStart;
        let depth = 1;
        while (cursor < source.length && depth > 0) {
          const cur = source[cursor];
          if (cur === '#') {
            const nl = source.indexOf('\n', cursor);
            cursor = nl === -1 ? source.length : nl + 1;
            continue;
          }
          if (cur === '"' || cur === "'") {
            cursor = skipQuotedString(source, cursor);
            continue;
          }
          if (cur === '(') depth += 1;
          else if (cur === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          cursor += 1;
        }
        if (depth === 0) {
          const args = splitTopLevelCallArgs(
            source.slice(argsStart, cursor),
          ).map((arg) => arg.replace(/^(?:\s|#[^\n]*\n?)*/gu, ''));
          const contentKwArg = args.find((arg) => /^content\s*=/u.test(arg));
          let targetExpr = '';
          if (contentKwArg) {
            targetExpr = contentKwArg.replace(/^content\s*=/u, '');
          } else {
            const positional = args.filter(
              (arg) =>
                arg.length > 0 && !/^[A-Za-z_][A-Za-z0-9_]*\s*=/u.test(arg),
            );
            targetExpr = positional[1] ?? positional[0] ?? '';
          }
          const extracted = extractStringLiteralsConcat(targetExpr);
          if (extracted) contents.push(extracted);
          index = cursor + 1;
          continue;
        }
      }
    }
    index += 1;
  }
  return contents;
}

function findUnbracedNonAsciiSubscripts(source) {
  const seen = new Set();
  const hits = [];
  for (const prose of extractTextCallContents(source)) {
    const withoutUrls = prose.replace(/https?:\/\/\S+/gu, '');
    for (const match of withoutUrls.matchAll(UNBRACED_NON_ASCII_SUBSCRIPT_RE)) {
      const base = match[1] ?? '';
      const subscript = match[2] ?? '';
      const token = `${base}_${subscript}`;
      if (!seen.has(token)) {
        seen.add(token);
        hits.push({ base, subscript, token });
      }
    }
  }
  return hits;
}

function isConstantProvider(relPath) {
  return (
    relPath ===
      'calculations/shared/en1993/material/elastic_constants.cso.py' ||
    relPath === 'calculations/shared/en1993/national_annex.cso.py' ||
    relPath.startsWith('calculations/shared/en1993/national_annex/')
  );
}

function checkEn1993Hygiene(relPath, source, scopeLabel, findings) {
  if (DISALLOWED_BS5950_RE.test(source)) {
    findings.push(
      `${relPath}: legacy BS 5950 references are disallowed in ${scopeLabel}`,
    );
  }
  if (DISALLOWED_LEGACY_CLASS_FLAGS_RE.test(source)) {
    findings.push(
      `${relPath}: redundant is_class_one..four flags are disallowed; expose section_class (1..4) only`,
    );
  }
}

function skipQuotedString(source, startIndex) {
  const quote = source[startIndex];
  const isTriple =
    source[startIndex + 1] === quote && source[startIndex + 2] === quote;
  let index = startIndex + (isTriple ? 3 : 1);
  while (index < source.length) {
    const ch = source[index];
    if (ch === '\\') {
      if (source[index + 1] === '\r' && source[index + 2] === '\n') {
        index += 3;
      } else {
        index += 2;
      }
      continue;
    }
    if (isTriple) {
      if (
        ch === quote &&
        source[index + 1] === quote &&
        source[index + 2] === quote
      ) {
        return index + 3;
      }
    } else {
      if (ch === quote) return index + 1;
      if (ch === '\n') return index;
    }
    index += 1;
  }
  return source.length;
}

function extractFunctionSignature(source, functionName) {
  const escapedName = functionName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const defRe = new RegExp(`^def[ \\t]+${escapedName}[ \\t]*\\(`, 'u');
  let index = 0;
  let atLineStart = true;

  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      if (nl === -1) return '';
      index = nl + 1;
      atLineStart = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(source, index);
      atLineStart = false;
      continue;
    }
    if (atLineStart && ch === 'd') {
      const match = defRe.exec(source.slice(index));
      if (match) {
        let cursor = index + match[0].length;
        const sigStart = cursor;
        let depth = 1;
        while (cursor < source.length && depth > 0) {
          const cur = source[cursor];
          if (cur === '#') {
            const nl = source.indexOf('\n', cursor);
            cursor = nl === -1 ? source.length : nl + 1;
            continue;
          }
          if (cur === '"' || cur === "'") {
            cursor = skipQuotedString(source, cursor);
            continue;
          }
          if (cur === '(') depth += 1;
          else if (cur === ')') {
            depth -= 1;
            if (depth === 0) return source.slice(sigStart, cursor);
          }
          cursor += 1;
        }
        return '';
      }
    }
    atLineStart = ch === '\n';
    index += 1;
  }
  return '';
}

function extractSignatureParamNames(signature) {
  const names = new Set();
  let depth = 0;
  let segStart = 0;
  let index = 0;

  const pushSegment = (segment) => {
    const cleaned = segment.replace(/^(?:\s|#[^\n]*\n?)*/gu, '');
    const match = /^\*{0,2}([A-Za-z_][A-Za-z0-9_]*)/u.exec(cleaned);
    if (match) names.add(match[1]);
  };

  while (index < signature.length) {
    const ch = signature[index];
    if (ch === '#') {
      const nl = signature.indexOf('\n', index);
      index = nl === -1 ? signature.length : nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(signature, index);
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 0) {
      pushSegment(signature.slice(segStart, index));
      segStart = index + 1;
    }
    index += 1;
  }
  if (segStart < signature.length) {
    pushSegment(signature.slice(segStart));
  }
  return names;
}

function extractReturnBlock(source) {
  let lastIndex = -1;
  for (const match of source.matchAll(/\breturn\s*\{/gu)) {
    lastIndex = match.index ?? -1;
  }
  return lastIndex === -1 ? '' : source.slice(lastIndex);
}

export function checkArchitectureContract(libraryDir, reports) {
  const calculationsDir = join(libraryDir, 'calculations');
  const sharedDir = join(calculationsDir, 'shared');
  const sharedEn1993Dir = join(sharedDir, 'en1993');
  const steelEn1993Dir = join(calculationsDir, 'steel', 'en1993');

  const reportsBySource = new Map();
  for (const report of reports) {
    const entries = reportsBySource.get(report.source);
    if (entries) entries.push(report);
    else reportsBySource.set(report.source, [report]);
  }
  const findings = [];

  // 1. Valid Python-identifier paths across calculations/
  walkDirectory(calculationsDir, (entry, fullPath) => {
    const relPath = toPosixRelPath(libraryDir, fullPath);
    if (entry.isDirectory()) {
      if (!PYTHON_IDENTIFIER_RE.test(entry.name)) {
        findings.push(
          `${relPath}: directory name "${entry.name}" is not a valid Python identifier`,
        );
      }
    } else if (entry.name.endsWith('.cso.py')) {
      const stem = entry.name.slice(0, -'.cso.py'.length);
      if (!PYTHON_IDENTIFIER_RE.test(stem)) {
        findings.push(
          `${relPath}: module stem "${stem}" is not a valid Python identifier`,
        );
      }
    }
  });

  // 1b. Prose subscript hygiene across all calculations/**/*.cso.py modules
  for (const filePath of collectCalculationFiles(calculationsDir)) {
    const relPath = toPosixRelPath(libraryDir, filePath);
    const source = readFileSync(filePath, 'utf8');
    const unbracedSubscripts = findUnbracedNonAsciiSubscripts(source);
    if (unbracedSubscripts.length > 0) {
      const examples = unbracedSubscripts
        .map(
          ({ base, subscript }) =>
            `"${base}_${subscript}" -> "${base}_{${subscript}}"`,
        )
        .join(', ');
      findings.push(
        `${relPath}: unbraced non-ASCII/non-Greek subscript in text() (${examples}); wrap subscripts in braces so FormattedProse renders them`,
      );
    }
  }

  // 2. Layer dependency boundaries (single pass over shared/: never imports steel/; shared/geometry/ never imports shared/en1993/)
  const sharedPythonFiles = collectFiles(sharedDir, (name) =>
    name.endsWith('.py'),
  );
  for (const filePath of sharedPythonFiles) {
    const relPath = toPosixRelPath(libraryDir, filePath);
    const source = readFileSync(filePath, 'utf8');
    if (SHARED_TO_STEEL_IMPORT_RE.test(source)) {
      findings.push(
        `${relPath}: shared/ module must not import from steel/ (Layer A/B cannot depend on Layer C)`,
      );
    }
    if (
      relPath.startsWith('calculations/shared/geometry/') &&
      GEOMETRY_TO_EN1993_IMPORT_RE.test(source)
    ) {
      findings.push(
        `${relPath}: shared/geometry/ module must not import from shared/en1993/ (Layer A is code-agnostic)`,
      );
    }
  }

  // 3. Layer B (shared/en1993/) manifest registration, constant discipline, and EN 1993 hygiene
  const sharedEn1993Calcs = collectCalculationFiles(sharedEn1993Dir);
  for (const filePath of sharedEn1993Calcs) {
    const relPath = toPosixRelPath(libraryDir, filePath);
    const source = readFileSync(filePath, 'utf8');
    const manifestEntries = reportsBySource.get(relPath) ?? [];
    const importsBindings = CSO_BINDINGS_IMPORT_RE.test(source);

    if (manifestEntries.length === 0) {
      findings.push(
        `${relPath}: shared/en1993/ module must be registered in library/reports.json`,
      );
    } else {
      for (const manifestEntry of manifestEntries) {
        if (manifestEntry.kind !== 'shared') {
          findings.push(
            `${relPath} (${manifestEntry.id}): reports.json entry must set "kind": "shared" (found ${JSON.stringify(manifestEntry.kind)})`,
          );
        }
        if (manifestEntry.group !== 'Shared · EN 1993') {
          findings.push(
            `${relPath} (${manifestEntry.id}): reports.json entry must set "group": "Shared · EN 1993" (found ${JSON.stringify(manifestEntry.group)})`,
          );
        }
        if (importsBindings && manifestEntry.projectRoot !== 'calculations') {
          findings.push(
            `${relPath} (${manifestEntry.id}): composed module importing _cso_bindings must set "projectRoot": "calculations" in reports.json`,
          );
        }
      }
    }

    if (
      !isConstantProvider(relPath) &&
      CONSTANT_PROVIDER_IMPORT_RE.test(source)
    ) {
      findings.push(
        `${relPath}: Layer B leaf helper must not call constant-provider modules directly; accept numeric constants as parameters`,
      );
    }
    checkEn1993Hygiene(relPath, source, 'shared/en1993/ modules', findings);
  }

  // 4. Layer C profile-first (steel/en1993/<profile>/) rules (excludes legacy pre-migration category dirs)
  const profileDirs = existsSync(steelEn1993Dir)
    ? readdirSync(steelEn1993Dir, { withFileTypes: true })
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !entry.name.startsWith('.') &&
            !entry.name.startsWith('_') &&
            !LEGACY_EN1993_CATEGORY_DIRS.has(entry.name),
        )
        .map((entry) => entry.name)
        .sort()
    : [];

  let profileModuleCount = 0;
  for (const profileName of profileDirs) {
    const profileDir = join(steelEn1993Dir, profileName);
    const profileRel = toPosixRelPath(libraryDir, profileDir);
    if (!existsSync(join(profileDir, 'diagram.svg'))) {
      findings.push(
        `${profileRel}: profile-first folder must include a co-located diagram.svg`,
      );
    }
    if (!existsSync(join(profileDir, 'inputs.py'))) {
      findings.push(
        `${profileRel}: profile-first folder must include a shared inputs.py`,
      );
    }
    const profileCalcs = collectCalculationFiles(profileDir);
    profileModuleCount += profileCalcs.length;
    if (profileCalcs.length === 0) {
      findings.push(
        `${profileRel}: profile-first folder must contain at least one .cso.py module`,
      );
    }
    for (const filePath of profileCalcs) {
      const relPath = toPosixRelPath(libraryDir, filePath);
      const source = readFileSync(filePath, 'utf8');
      const manifestEntries = reportsBySource.get(relPath) ?? [];
      const importsBindings = CSO_BINDINGS_IMPORT_RE.test(source);

      if (manifestEntries.length === 0) {
        findings.push(
          `${relPath}: profile-first module must be registered in library/reports.json`,
        );
      } else if (importsBindings) {
        for (const manifestEntry of manifestEntries) {
          if (manifestEntry.projectRoot !== 'calculations') {
            findings.push(
              `${relPath} (${manifestEntry.id}): composed module importing _cso_bindings must set "projectRoot": "calculations" in reports.json`,
            );
          }
        }
      }

      checkEn1993Hygiene(
        relPath,
        source,
        'profile-first EN 1993 modules',
        findings,
      );
      if (DISALLOWED_LEGACY_GLYPH_RE.test(source)) {
        findings.push(
          `${relPath}: legacy BS 5950 / K/S/Z/x-x section-property glyphs are disallowed; use EN 1993-1-1 glyphs (I_y, i_y, W_{el,y}, W_{pl,y}, etc.)`,
        );
      }

      if (filePath === join(profileDir, 'properties.cso.py')) {
        const entryFunctions =
          manifestEntries.length > 0
            ? [...new Set(manifestEntries.map((entry) => entry.function))]
            : ['calculate'];
        for (const fnName of entryFunctions) {
          const signature = extractFunctionSignature(source, fnName);
          const paramNames = extractSignatureParamNames(signature);
          for (const forbiddenParam of ['young_modulus', 'poisson_ratio', 'density']) {
            if (paramNames.has(forbiddenParam)) {
              findings.push(
                `${relPath}: pure geometry properties.cso.py (${fnName}) must not accept fixed material parameter "${forbiddenParam}"`,
              );
            }
          }
        }
        if (CONSTANT_PROVIDER_IMPORT_RE.test(source)) {
          findings.push(
            `${relPath}: pure geometry properties.cso.py must not import material/national_annex constant providers`,
          );
        }
        const returnBlock = extractReturnBlock(source);
        for (const legacyKey of DISALLOWED_LEGACY_PROPERTY_KEYS) {
          if (new RegExp(`['"]${legacyKey}['"]\\s*:`, 'u').test(returnBlock)) {
            findings.push(
              `${relPath}: legacy return key "${legacyKey}" is disallowed; use the canonical vocabulary in library/ARCHITECTURE.md`,
            );
          }
        }
        for (const requiredKey of ['area', 'mass_per_metre']) {
          if (
            !new RegExp(`['"]${requiredKey}['"]\\s*:`, 'u').test(returnBlock)
          ) {
            findings.push(
              `${relPath}: canonical properties.cso.py must export "${requiredKey}"`,
            );
          }
        }
      }
    }
  }

  if (findings.length > 0) {
    throw new Error(
      `Library architecture contract violations found (see library/ARCHITECTURE.md):\n${findings.map((item) => `  - ${item}`).join('\n')}`,
    );
  }
  return {
    ok: true,
    sharedEn1993Modules: sharedEn1993Calcs.length,
    profileDirs: profileDirs.length,
    profileModules: profileModuleCount,
  };
}
