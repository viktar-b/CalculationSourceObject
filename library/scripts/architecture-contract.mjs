import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLibraryRouteIndex } from '../src/lib/routes.ts';
import {
  ASSEMBLY_STEM_REGISTRY,
  CLAUSE_TOPIC_REGISTRY,
  GEOMETRY_SECTION_CATEGORY_BY_DIR,
  parseLibrarySource,
  resolveClauseBucket,
  resolveGeometryCategory,
  STANDARD_TAXONOMY,
  STEEL_PROFILE_BY_DIR,
} from '../src/lib/taxonomy.ts';
import {
  collectCalculationFiles,
  collectFiles,
  toPosixRelPath,
  walkDirectory,
} from './lib-runner-utils.mjs';

export { collectCalculationFiles, collectFiles, toPosixRelPath };

const PYTHON_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u;

// Complete Python 3 keyword.kwlist: prevents bindings.py INVALID_BINDING_NAME
// failures (e.g. country codes like Iceland "is" or India "in").
export const PYTHON_KEYWORDS = new Set([
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
]);

// Declarative standard registry for the 4-rank acyclic DAG under
// library/calculations/standards/<standard>/<edition>/<jurisdiction>/<layer>/.
export const STANDARDS = {
  // Eurocode ecosystem (CEN base jurisdiction, tiers 0..3)
  en1990: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 0,
    allowedStandardDeps: new Set([]),
  },
  en1991: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 1,
    allowedStandardDeps: new Set(['en1990']),
  },
  en1992: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1993: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1995: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1996: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1997: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1999: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 2,
    allowedStandardDeps: new Set(['en1990', 'en1991']),
  },
  en1994: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 3,
    allowedStandardDeps: new Set(['en1990', 'en1991', 'en1992', 'en1993']),
  },
  en1998: {
    ecosystem: 'eurocode',
    baseJurisdiction: 'cen',
    tier: 3,
    allowedStandardDeps: new Set([
      'en1990',
      'en1991',
      'en1992',
      'en1993',
      'en1994',
      'en1995',
      'en1996',
      'en1997',
      'en1999',
    ]),
  },
  // US structural codes ecosystem (base jurisdiction "us")
  asce7: {
    ecosystem: 'us',
    baseJurisdiction: 'us',
    tier: 1,
    allowedStandardDeps: new Set([]),
  },
  aisc360: {
    ecosystem: 'us',
    baseJurisdiction: 'us',
    tier: 2,
    allowedStandardDeps: new Set(['asce7']),
  },
  aci318: {
    ecosystem: 'us',
    baseJurisdiction: 'us',
    tier: 2,
    allowedStandardDeps: new Set(['asce7']),
  },
};

const VALID_TOP_LEVEL_DIRS = new Set(['core', 'standards']);
const VALID_CORE_GEOMETRY_SUBLAYERS = new Set(['primitives', 'sections']);
const LAYER_RANK = { clauses: 0, assemblies: 1 };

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
const DISALLOWED_BS5950_RE = /(?<![A-Za-z0-9])BS[\s_-]*5950(?![A-Za-z0-9])/iu;
const DISALLOWED_CEN_NATIONAL_PREFIX_RE =
  /\b(?:BS|DIN|NF|NEN)[\s-]+EN\b|\bBS[\s-]*4-1\b|(?<![A-Za-z0-9])BS[\s_-]*5950(?![A-Za-z0-9])|\b(?:UK|DIN|NF|NEN)[\s-]+NA\b|\b(?:UK|DIN|NF|NEN)[\s-]+National[\s-]+Annex\b|\bNationalAnnex\b|\bnational[_-]annex\b|\bEN[\s-]*199\d(?:-\d-\d)?\/NA\b|\bNA\.2\.|\bAD[\s-]*351\b|\bDASt\b|\bCNC2M\b/iu;
const EN1993_CEN_NDP_TYPES_RE =
  /^standards\/en1993\/[^/]+\/cen\/clauses\/ndp_types\.py$/u;
const UNBRACED_NON_ASCII_SUBSCRIPT_RE =
  /([A-Za-z\u0370-\u03FF]\u0304?)_(?!\{)([^\sA-Za-z0-9\u0370-\u03FF_\\–—'"`“”‘’.,;:()[\]{}])/gu;
const REDUNDANT_SHORT_TITLE_PREFIX_RE =
  /^(?:EN\s*199\d(?:-\d-\d)?\b|BS\s*EN\s*199\d\b|DIN\s*EN\s*199\d\b|UK\s*NA\b|UK\s+National\s+Annex\b|DE\s*NA\b|German\s+)/iu;
const RAW_MATH_UNDERSCORE_RE = /\b[A-Za-z]_[A-Za-z0-9]/u;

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
  let foundLiteral = false;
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
      foundLiteral = true;
      out += value;
      index = nextIndex;
      continue;
    }
    index += 1;
  }
  return foundLiteral ? out : undefined;
}

function extractStrictPythonStringLiteral(expr) {
  let out = '';
  let foundLiteral = false;
  let index = 0;
  let parenDepth = 0;
  while (index < expr.length) {
    const ch = expr[index];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      index += 1;
      continue;
    }
    if (ch === '#') {
      const nl = expr.indexOf('\n', index);
      index = nl === -1 ? expr.length : nl + 1;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
      index += 1;
      continue;
    }
    if (ch === ')') {
      if (parenDepth === 0) return undefined;
      parenDepth -= 1;
      index += 1;
      continue;
    }
    if (ch === '\\' && (expr[index + 1] === '\n' || (expr[index + 1] === '\r' && expr[index + 2] === '\n'))) {
      index += expr[index + 1] === '\r' ? 3 : 2;
      continue;
    }
    let quoteIdx = index;
    while (quoteIdx < expr.length && /[rRuUbBfF]/u.test(expr[quoteIdx] ?? '')) {
      quoteIdx += 1;
    }
    const prefix = expr.slice(index, quoteIdx);
    const quoteChar = expr[quoteIdx];
    if (
      (quoteChar === '"' || quoteChar === "'") &&
      !/[fFbB]/u.test(prefix) &&
      prefix.length <= 2
    ) {
      const { value, nextIndex } = decodePythonStringLiteral(
        expr,
        quoteIdx,
        /[rR]/u.test(prefix),
      );
      foundLiteral = true;
      out += value;
      index = nextIndex;
      continue;
    }
    return undefined;
  }
  return foundLiteral && parenDepth === 0 ? out : undefined;
}

function extractCalculationDecoratorTitle(source, functionName) {
  let index = 0;
  let atLineStart = true;
  let pendingCalcTitle;

  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      if (nl === -1) return undefined;
      index = nl + 1;
      atLineStart = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(source, index);
      atLineStart = false;
      continue;
    }
    if (atLineStart) {
      if (ch === '@') {
        const anyDecMatch =
          /^@[ \t]*([A-Za-z_][A-Za-z0-9_.]*)[ \t]*(\()?/u.exec(
            source.slice(index),
          );
        if (anyDecMatch) {
          const isCalcDec = /(?:^|\.)calculation$/u.test(anyDecMatch[1] ?? '');
          if (anyDecMatch[2] === '(') {
            let cursor = index + anyDecMatch[0].length;
            const argsStart = cursor;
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
              if (isCalcDec) {
                const args = splitTopLevelCallArgs(
                  source.slice(argsStart, cursor),
                ).map((arg) => arg.replace(/^(?:\s|#[^\n]*\n?)*/gu, ''));
                const titleArg = args.find((arg) => /^title\s*=/u.test(arg));
                pendingCalcTitle = titleArg
                  ? extractStrictPythonStringLiteral(
                      titleArg.replace(/^title\s*=/u, ''),
                    )
                  : undefined;
                if (!functionName && pendingCalcTitle !== undefined) {
                  return pendingCalcTitle;
                }
              }
              index = cursor + 1;
              atLineStart = false;
              continue;
            }
          } else {
            index += anyDecMatch[0].length;
            atLineStart = false;
            continue;
          }
        }
      } else if (ch === 'd') {
        const defMatch = /^def[ \t]+([A-Za-z_][A-Za-z0-9_]*)[ \t]*\(/u.exec(
          source.slice(index),
        );
        if (defMatch) {
          if (!functionName || defMatch[1] === functionName) {
            return pendingCalcTitle;
          }
          pendingCalcTitle = undefined;
        }
      } else if (ch !== '\n' && ch !== '\r' && ch !== ' ' && ch !== '\t') {
        pendingCalcTitle = undefined;
      }
    }
    atLineStart = ch === '\n';
    index += 1;
  }
  return undefined;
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

function extractLogicalStatements(source) {
  const statements = [];
  let current = '';
  let depth = 0;
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '#') {
      const nl = source.indexOf('\n', index);
      index = nl === -1 ? source.length : nl;
      continue;
    }
    if (ch === '"' || ch === "'") {
      index = skipQuotedString(source, index);
      current += ' ';
      continue;
    }
    if (
      ch === '\\' &&
      (source[index + 1] === '\n' ||
        (source[index + 1] === '\r' && source[index + 2] === '\n'))
    ) {
      index += source[index + 1] === '\r' ? 3 : 2;
      current += ' ';
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      current += ch;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === '\n' || ch === ';') && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
    index += 1;
  }
  const trailing = current.trim();
  if (trailing) statements.push(trailing);
  return statements;
}

function parseImportedNames(rawNames) {
  const cleaned = rawNames.replace(/[()]/gu, '');
  const names = [];
  for (const item of cleaned.split(',')) {
    const trimmed = item.trim();
    if (!trimmed || trimmed === '*') continue;
    const baseName = trimmed.split(/\s+as\s+/u)[0]?.trim();
    if (baseName) names.push(baseName);
  }
  return names;
}

function analyzeInternalImports(source, importerRelFromCalcs) {
  const targets = new Set();
  let requiresProjectRoot = false;
  const dirParts = importerRelFromCalcs.split('/').slice(0, -1);

  const pushModulePath = (modulePath, importedNames = []) => {
    let normalized = modulePath;
    if (normalized === '_cso_bindings') {
      requiresProjectRoot = true;
      if (importedNames.length === 0) {
        targets.add('_cso_bindings');
      } else {
        for (const name of importedNames) {
          targets.add(name);
        }
      }
      return;
    }
    if (normalized.startsWith('_cso_bindings.')) {
      requiresProjectRoot = true;
      normalized = normalized.slice('_cso_bindings.'.length);
    } else if (/^(?:core|standards|shared|steel)(?:\.|$)/u.test(normalized)) {
      requiresProjectRoot = true;
    } else {
      return;
    }
    const baseRel = normalized.replaceAll('.', '/');
    targets.add(baseRel);
    for (const name of importedNames) {
      targets.add(`${baseRel}/${name}`);
    }
  };

  for (const stmt of extractLogicalStatements(source)) {
    const fromMatch =
      /^from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*)\s+import\s+(.+)$/su.exec(
        stmt,
      );
    if (fromMatch) {
      const modSpec = fromMatch[1];
      const names = parseImportedNames(fromMatch[2]);
      if (modSpec.startsWith('.')) {
        let level = 0;
        while (modSpec[level] === '.') level += 1;
        const suffix = modSpec.slice(level);
        const up = level - 1;
        if (up > 0 || suffix.includes('.')) {
          requiresProjectRoot = true;
        }
        if (up <= dirParts.length) {
          const baseParts = dirParts.slice(0, dirParts.length - up);
          const resolvedParts = suffix
            ? [...baseParts, ...suffix.split('.')]
            : baseParts;
          if (resolvedParts.length > 0) {
            const baseRel = resolvedParts.join('/');
            targets.add(baseRel);
            for (const name of names) {
              targets.add(`${baseRel}/${name}`);
            }
          } else {
            for (const name of names) {
              targets.add(name);
            }
          }
        }
      } else {
        pushModulePath(modSpec, names);
      }
      continue;
    }

    const importMatch = /^import\s+(.+)$/su.exec(stmt);
    if (importMatch) {
      for (const modName of parseImportedNames(importMatch[1])) {
        pushModulePath(modName);
      }
    }
  }

  return { targets: [...targets], requiresProjectRoot };
}

function parseCalcLocation(relFromCalcs) {
  const parts = relFromCalcs.split('/').filter(Boolean);
  if (parts.length === 0) return { kind: 'invalid', parts };
  if (parts[0] === 'core') {
    return {
      kind: 'core',
      domain: parts[1] ?? null,
      sublayer: parts[2] ?? null,
      parts,
    };
  }
  if (parts[0] === 'standards') {
    return {
      kind: 'standards',
      standard: parts[1] ?? null,
      edition: parts[2] ?? null,
      jurisdiction: parts[3] ?? null,
      layer: parts[4] ?? null,
      rest: parts.slice(5),
      parts,
    };
  }
  return { kind: 'invalid', parts };
}

function isConstantProviderRelFromCalcs(relFromCalcs) {
  const stripped = relFromCalcs
    .replace(/\.cso\.py$/u, '')
    .replace(/\.py$/u, '');
  return /^standards\/en1993\/[^/]+\/cen\/clauses\/material\/elastic_constants$/u.test(
    stripped,
  );
}

function isCenOrCoreRelPath(relPath) {
  return (
    relPath.startsWith('calculations/core/') ||
    /^calculations\/standards\/[^/]+\/[^/]+\/cen\//u.test(relPath)
  );
}

function checkIdentifierSegment(relPath, label, segment, findings) {
  if (!PYTHON_IDENTIFIER_RE.test(segment)) {
    findings.push(
      `${relPath}: ${label} "${segment}" is not a valid Python identifier`,
    );
  } else if (PYTHON_KEYWORDS.has(segment)) {
    findings.push(
      `${relPath}: ${label} "${segment}" is a Python keyword and cannot be used in binding paths (use a safe suffix such as "${segment}_na")`,
    );
  }
}

function validateImportDag(relPath, importerLoc, targetRel, findings) {
  if (
    targetRel === 'shared' ||
    targetRel.startsWith('shared/') ||
    targetRel === 'steel' ||
    targetRel.startsWith('steel/')
  ) {
    findings.push(
      `${relPath}: legacy import "${targetRel}" is disallowed under Layout A; use core/ or standards/<standard>/<edition>/<jurisdiction>/<layer>/`,
    );
    return;
  }

  if (targetRel === '_cso_bindings') {
    findings.push(
      `${relPath}: broad package-level import "${targetRel}" is disallowed; import concrete modules under core/geometry/{primitives,sections}/ or standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`,
    );
    return;
  }

  const targetLoc = parseCalcLocation(targetRel);
  if (targetLoc.kind === 'invalid') {
    if (importerLoc.kind !== 'invalid') {
      findings.push(
        `${relPath}: invalid internal import target "${targetRel}"; import concrete modules under core/geometry/{primitives,sections}/ or standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`,
      );
    }
    return;
  }

  if (
    targetLoc.kind === 'core' &&
    (targetLoc.domain !== 'geometry' ||
      !VALID_CORE_GEOMETRY_SUBLAYERS.has(targetLoc.sublayer))
  ) {
    findings.push(
      `${relPath}: broad package-level import "${targetRel}" is disallowed; import concrete modules under core/geometry/{primitives,sections}/`,
    );
    return;
  }

  // Rule 1: core/** imports only core/** (sections -> primitives allowed, never reverse)
  if (importerLoc.kind === 'core') {
    if (targetLoc.kind !== 'core') {
      findings.push(
        `${relPath}: core/ module must not import from standards/ (${targetRel})`,
      );
      return;
    }
    if (
      importerLoc.domain === 'geometry' &&
      importerLoc.sublayer === 'primitives' &&
      targetLoc.domain === 'geometry' &&
      targetLoc.sublayer === 'sections'
    ) {
      findings.push(
        `${relPath}: core/geometry/primitives/ must not import from core/geometry/sections/ (${targetRel})`,
      );
    }
    return;
  }

  // standards/** may always import concrete core/geometry/{primitives,sections}/**
  if (importerLoc.kind === 'standards' && targetLoc.kind === 'core') {
    return;
  }

  if (importerLoc.kind !== 'standards' || targetLoc.kind !== 'standards') {
    return;
  }

  if (
    !targetLoc.standard ||
    !targetLoc.edition ||
    !targetLoc.jurisdiction ||
    !targetLoc.layer
  ) {
    findings.push(
      `${relPath}: broad package-level import "${targetRel}" is disallowed; import concrete modules under standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`,
    );
    return;
  }

  if (!Object.hasOwn(STANDARDS, targetLoc.standard)) {
    findings.push(
      `${relPath}: import references unknown standard "${targetLoc.standard}" (${targetRel})`,
    );
    return;
  }

  if (!Object.hasOwn(LAYER_RANK, targetLoc.layer)) {
    findings.push(
      `${relPath}: import references invalid layer "${targetLoc.layer}" (${targetRel}); expected "clauses" or "assemblies"`,
    );
    return;
  }

  const stdA =
    importerLoc.standard && Object.hasOwn(STANDARDS, importerLoc.standard)
      ? STANDARDS[importerLoc.standard]
      : null;
  const stdB = STANDARDS[targetLoc.standard];
  if (!stdA) return;

  // Rule 2: Ecosystem isolation
  if (stdA.ecosystem !== stdB.ecosystem) {
    findings.push(
      `${relPath}: cross-ecosystem import disallowed (${importerLoc.standard} [${stdA.ecosystem}] cannot import ${targetLoc.standard} [${stdB.ecosystem}])`,
    );
    return;
  }

  // Rule 3: Edition isolation (Eurocodes: edA === edB; same standard: edA === edB)
  if (
    (stdA.ecosystem === 'eurocode' ||
      importerLoc.standard === targetLoc.standard) &&
    importerLoc.edition !== targetLoc.edition
  ) {
    findings.push(
      `${relPath}: cross-edition import disallowed (${importerLoc.edition} cannot import ${targetLoc.edition} via ${targetRel})`,
    );
    return;
  }

  // Rule 4: Jurisdiction monotonicity
  const baseJur = stdA.baseJurisdiction;
  if (
    importerLoc.jurisdiction === baseJur &&
    targetLoc.jurisdiction !== baseJur
  ) {
    findings.push(
      `${relPath}: base jurisdiction "${baseJur}" must not import national overlay "${targetLoc.jurisdiction}" (${targetRel})`,
    );
    return;
  }
  if (
    importerLoc.jurisdiction !== baseJur &&
    targetLoc.jurisdiction !== baseJur &&
    targetLoc.jurisdiction !== importerLoc.jurisdiction
  ) {
    findings.push(
      `${relPath}: jurisdiction "${importerLoc.jurisdiction}" must not import sibling jurisdiction "${targetLoc.jurisdiction}" (${targetRel}); only "${baseJur}" or "${importerLoc.jurisdiction}" are allowed`,
    );
    return;
  }

  // Rule 5: Standard tier & layer rank
  if (
    importerLoc.standard !== targetLoc.standard &&
    !stdA.allowedStandardDeps.has(targetLoc.standard)
  ) {
    findings.push(
      `${relPath}: standard "${importerLoc.standard}" (tier ${stdA.tier}) must not import "${targetLoc.standard}" (tier ${stdB.tier}) via ${targetRel}`,
    );
    return;
  }

  if (
    importerLoc.layer &&
    Object.hasOwn(LAYER_RANK, importerLoc.layer) &&
    LAYER_RANK[targetLoc.layer] > LAYER_RANK[importerLoc.layer]
  ) {
    findings.push(
      `${relPath}: ${importerLoc.layer}/ must not import from ${targetLoc.layer}/ (${targetRel})`,
    );
  }
}

export function checkArchitectureContract(libraryDir, reports) {
  const calculationsDir = join(libraryDir, 'calculations');
  const standardsDir = join(calculationsDir, 'standards');

  const reportsBySource = new Map();
  for (const report of reports) {
    const entries = reportsBySource.get(report.source);
    if (entries) entries.push(report);
    else reportsBySource.set(report.source, [report]);
  }
  const findings = [];

  // 1. Valid Python-identifier & non-keyword paths + Layout A folder taxonomy
  walkDirectory(calculationsDir, (entry, fullPath) => {
    const relPath = toPosixRelPath(libraryDir, fullPath);
    const relFromCalcs = toPosixRelPath(calculationsDir, fullPath);
    const parts = relFromCalcs.split('/').filter(Boolean);

    if (entry.isDirectory()) {
      checkIdentifierSegment(relPath, 'directory name', entry.name, findings);
      if (parts.length === 1 && !VALID_TOP_LEVEL_DIRS.has(entry.name)) {
        findings.push(
          `${relPath}: top-level calculations/ directory "${entry.name}" is disallowed; use core/ or standards/`,
        );
      } else if (
        parts[0] === 'standards' &&
        parts.length === 2 &&
        !Object.hasOwn(STANDARDS, entry.name)
      ) {
        findings.push(
          `${relPath}: unknown standard directory "${entry.name}" (register it in STANDARDS in architecture-contract.mjs)`,
        );
      } else if (
        parts[0] === 'standards' &&
        parts.length === 5 &&
        !Object.hasOwn(LAYER_RANK, entry.name)
      ) {
        findings.push(
          `${relPath}: invalid layer directory "${entry.name}" under standards/<standard>/<edition>/<jurisdiction>/; expected "clauses" or "assemblies"`,
        );
      }
    } else if (entry.name.endsWith('.cso.py')) {
      const stem = entry.name.slice(0, -'.cso.py'.length);
      checkIdentifierSegment(relPath, 'module stem', stem, findings);
    } else if (entry.name.endsWith('.py')) {
      const stem = entry.name.slice(0, -'.py'.length);
      if (stem !== '__init__') {
        checkIdentifierSegment(relPath, 'Python module stem', stem, findings);
      }
    }
  });

  // 2. All Python files under calculations/: placement, DAG imports, hygiene, subscripts, and projectRoot
  const allPythonFiles = collectFiles(calculationsDir, (name) =>
    name.endsWith('.py'),
  );
  const importTargetsByPath = new Map();
  for (const filePath of allPythonFiles) {
    const relPath = toPosixRelPath(libraryDir, filePath);
    const relFromCalcs = toPosixRelPath(calculationsDir, filePath);
    const source = readFileSync(filePath, 'utf8');
    const loc = parseCalcLocation(relFromCalcs);

    if (loc.kind === 'invalid') {
      findings.push(
        `${relPath}: Python file at invalid location under calculations/; valid locations are core/geometry/{primitives,sections}/, standards/<standard>/<edition>/<jurisdiction>/clauses/, or standards/<standard>/<edition>/<jurisdiction>/assemblies/<profile>/`,
      );
    } else if (loc.kind === 'core') {
      if (
        loc.domain !== 'geometry' ||
        !VALID_CORE_GEOMETRY_SUBLAYERS.has(loc.sublayer) ||
        loc.parts.length < 4
      ) {
        findings.push(
          `${relPath}: file under core/ must live inside core/geometry/{primitives,sections}/`,
        );
      }
    } else if (loc.kind === 'standards') {
      if (loc.parts.length < 6) {
        findings.push(
          `${relPath}: file under standards/ must live inside standards/<standard>/<edition>/<jurisdiction>/{clauses,assemblies}/`,
        );
      } else if (loc.layer === 'assemblies' && loc.parts.length < 7) {
        findings.push(
          `${relPath}: file under assemblies/ must live inside standards/<standard>/<edition>/<jurisdiction>/assemblies/<profile>/`,
        );
      }
    }

    const { targets: importTargets, requiresProjectRoot } =
      analyzeInternalImports(source, relFromCalcs);
    importTargetsByPath.set(filePath, importTargets);
    for (const targetRel of importTargets) {
      validateImportDag(relPath, loc, targetRel, findings);
    }

    if (DISALLOWED_BS5950_RE.test(source)) {
      findings.push(
        `${relPath}: legacy BS 5950 references are disallowed in library/calculations/`,
      );
    }

    if (loc.kind === 'standards' && loc.standard === 'en1993') {
      if (DISALLOWED_LEGACY_CLASS_FLAGS_RE.test(source)) {
        findings.push(
          `${relPath}: redundant is_class_one..four flags are disallowed; expose section_class (1..4) only`,
        );
      }
      if (DISALLOWED_LEGACY_GLYPH_RE.test(source)) {
        findings.push(
          `${relPath}: legacy BS 5950 / K/S/Z/x-x section-property glyphs are disallowed; use EN 1993-1-1 glyphs (I_y, i_y, W_{el,y}, W_{pl,y}, etc.)`,
        );
      }
    }

    if (isCenOrCoreRelPath(relPath)) {
      const prefixMatch = DISALLOWED_CEN_NATIONAL_PREFIX_RE.exec(source);
      if (prefixMatch) {
        findings.push(
          `${relPath}: national standard prefix/reference "${prefixMatch[0]}" is disallowed under core/ and standards/**/cen/ (use plain CEN "EN ..." citations)`,
        );
      }
    }

    if (EN1993_CEN_NDP_TYPES_RE.test(relFromCalcs)) {
      const hasFinal = extractLogicalStatements(source).some((stmt) =>
        /\bFinal\b/u.test(stmt),
      );
      if (hasFinal) {
        findings.push(
          `${relPath}: Option 2A ndp_types.py must define bounded TypeAlias inputs only; Final constants are disallowed in CEN ndp_types.py`,
        );
      }
    }

    if (relPath.endsWith('.cso.py')) {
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

      if (
        requiresProjectRoot &&
        (loc.kind === 'core' || loc.kind === 'standards')
      ) {
        for (const manifestEntry of reportsBySource.get(relPath) ?? []) {
          if (manifestEntry.projectRoot !== 'calculations') {
            findings.push(
              `${relPath} (${manifestEntry.id}): module importing internal project modules must set "projectRoot": "calculations" in reports.json`,
            );
          }
        }
      }
    }
  }

  // 2b. Global BS 5950 ban and CEN/core citation hygiene in reports.json
  for (const report of reports) {
    const fieldsToCheck = [
      ['id', report.id],
      ['title', report.title],
      ['shortTitle', report.shortTitle],
      ['description', report.description],
      ['group', report.group],
      ...(report.standards ?? []).map((std, idx) => [`standards[${idx}]`, std]),
      ...(report.tags ?? []).map((tag, idx) => [`tags[${idx}]`, tag]),
    ];
    const isCenOrCore = isCenOrCoreRelPath(report.source);
    for (const [fieldName, value] of fieldsToCheck) {
      if (typeof value !== 'string') continue;
      const bs5950Match = DISALLOWED_BS5950_RE.exec(value);
      if (bs5950Match) {
        findings.push(
          `reports.json (${report.id}.${fieldName}): legacy BS 5950 reference "${bs5950Match[0]}" is disallowed`,
        );
        continue;
      }
      if (!isCenOrCore) continue;
      const prefixMatch = DISALLOWED_CEN_NATIONAL_PREFIX_RE.exec(value);
      if (prefixMatch) {
        findings.push(
          `reports.json (${report.id}.${fieldName}): national standard prefix/reference "${prefixMatch[0]}" is disallowed on CEN/core entries (use plain CEN "EN ..." citations)`,
        );
      }
    }
  }

  // 2c. Declarative shortTitle, Layout A taxonomy completeness, sibling uniqueness,
  // and verbatim manifest.title === @calculation(title) parity across all reports.
  const siblingShortTitles = new Map();
  for (const report of reports) {
    const shortTitle =
      typeof report.shortTitle === 'string' ? report.shortTitle.trim() : '';
    if (!shortTitle) {
      findings.push(
        `reports.json (${report.id}): missing required non-empty "shortTitle"`,
      );
    } else {
      const redundantPrefix = REDUNDANT_SHORT_TITLE_PREFIX_RE.exec(shortTitle);
      if (redundantPrefix) {
        findings.push(
          `reports.json (${report.id}.shortTitle): redundant standard/jurisdiction prefix "${redundantPrefix[0]}" in "${shortTitle}"`,
        );
      }
      const rawMath = RAW_MATH_UNDERSCORE_RE.exec(shortTitle);
      if (rawMath) {
        findings.push(
          `reports.json (${report.id}.shortTitle): raw math subscript syntax "${rawMath[0]}" is disallowed in "${shortTitle}"`,
        );
      }
    }

    const parsed = parseLibrarySource(report.source ?? '');
    let siblingBucket;
    if (parsed.kind === 'invalid') {
      findings.push(
        `reports.json (${report.id}): source "${report.source ?? ''}" does not match Layout A taxonomy`,
      );
    } else if (parsed.kind === 'standards' && parsed.layer === 'assemblies') {
      if (
        parsed.standard === 'en1993' &&
        !STEEL_PROFILE_BY_DIR.has(parsed.profileDir)
      ) {
        findings.push(
          `reports.json (${report.id}): unregistered EN 1993 assembly profile directory "${parsed.profileDir}" (register it in STEEL_PROFILES in library/src/lib/taxonomy.ts)`,
        );
      }
      if (!Object.hasOwn(ASSEMBLY_STEM_REGISTRY, parsed.stem)) {
        findings.push(
          `reports.json (${report.id}): unregistered assembly stem "${parsed.stem}" (register it in ASSEMBLY_STEM_REGISTRY in library/src/lib/taxonomy.ts)`,
        );
      }
      siblingBucket = `assembly:${parsed.standard}:${parsed.edition}:${parsed.jurisdiction}:${parsed.profileDir}`;
    } else if (parsed.kind === 'standards' && parsed.layer === 'clauses') {
      const baseJur =
        STANDARD_TAXONOMY[parsed.standard]?.baseJurisdiction ?? 'cen';
      if (parsed.jurisdiction === baseJur) {
        if (!parsed.topic || !Object.hasOwn(CLAUSE_TOPIC_REGISTRY, parsed.topic)) {
          findings.push(
            `reports.json (${report.id}): unregistered clause topic "${parsed.topic ?? '(root)'}" (register it in CLAUSE_TOPIC_REGISTRY in library/src/lib/taxonomy.ts)`,
          );
        }
      }
      try {
        const bucket = resolveClauseBucket(parsed, report.standards);
        siblingBucket = `clause:${parsed.standard}:${parsed.edition}:${parsed.jurisdiction}:${bucket.key}`;
      } catch (err) {
        findings.push(
          `reports.json (${report.id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else if (parsed.kind === 'core') {
      if (
        parsed.category === 'sections' &&
        !Object.hasOwn(GEOMETRY_SECTION_CATEGORY_BY_DIR, parsed.shapeDir)
      ) {
        findings.push(
          `reports.json (${report.id}): unregistered geometry section directory "${parsed.shapeDir}" (register it in GEOMETRY_SECTION_CATEGORY_BY_DIR in library/src/lib/taxonomy.ts)`,
        );
      }
      try {
        const cat = resolveGeometryCategory(parsed);
        siblingBucket = `geometry:${cat.key}`;
      } catch (err) {
        findings.push(
          `reports.json (${report.id}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (shortTitle && siblingBucket) {
      const normalizedKey = shortTitle.toLowerCase();
      let seenInBucket = siblingShortTitles.get(siblingBucket);
      if (!seenInBucket) {
        seenInBucket = new Map();
        siblingShortTitles.set(siblingBucket, seenInBucket);
      }
      const existingId = seenInBucket.get(normalizedKey);
      if (existingId && existingId !== report.id) {
        findings.push(
          `reports.json (${report.id}.shortTitle): duplicate sibling shortTitle "${shortTitle}" in ${siblingBucket} (already used by "${existingId}")`,
        );
      } else {
        seenInBucket.set(normalizedKey, report.id);
      }
    }

    if (typeof report.source === 'string' && report.source) {
      const sourcePath = join(libraryDir, report.source);
      if (!existsSync(sourcePath)) {
        findings.push(
          `reports.json (${report.id}): referenced calculation source "${report.source}" does not exist on disk`,
        );
      } else {
        const pySource = readFileSync(sourcePath, 'utf8');
        const pyTitle = extractCalculationDecoratorTitle(
          pySource,
          typeof report.function === 'string' ? report.function : undefined,
        );
        if (pyTitle === undefined) {
          findings.push(
            `${report.source} (${report.id}): could not extract string literal @calculation(title=...) for function "${report.function ?? 'calculate'}"`,
          );
        } else if (report.title !== pyTitle) {
          findings.push(
            `reports.json (${report.id}.title): manifest title ${JSON.stringify(report.title)} does not match @calculation(title=${JSON.stringify(pyTitle)}) in ${report.source}`,
          );
        }
      }
    }
  }

  // 3. EN 1993 CEN clauses & assemblies contracts across all editions under standards/en1993/
  const en1993Dir = join(standardsDir, 'en1993');
  const en1993Editions = existsSync(en1993Dir)
    ? readdirSync(en1993Dir, { withFileTypes: true })
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !entry.name.startsWith('.') &&
            !entry.name.startsWith('_'),
        )
        .map((entry) => entry.name)
        .sort()
    : [];

  let clauseModuleCount = 0;
  let profileDirCount = 0;
  let profileModuleCount = 0;
  let overlayModuleCount = 0;

  for (const edition of en1993Editions) {
    const editionDir = join(en1993Dir, edition);
    const cenDir = join(editionDir, 'cen');
    const clausesDir = join(cenDir, 'clauses');
    const assembliesDir = join(cenDir, 'assemblies');

    // 3a. CEN clauses/ registration and constant-provider discipline
    const clauseCalcs = collectCalculationFiles(clausesDir);
    clauseModuleCount += clauseCalcs.length;
    for (const filePath of clauseCalcs) {
      const relPath = toPosixRelPath(libraryDir, filePath);
      const relFromCalcs = toPosixRelPath(calculationsDir, filePath);
      const manifestEntries = reportsBySource.get(relPath) ?? [];

      if (manifestEntries.length === 0) {
        findings.push(
          `${relPath}: standards/en1993/${edition}/cen/clauses/ module must be registered in library/reports.json`,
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
        }
      }

      if (!isConstantProviderRelFromCalcs(relFromCalcs)) {
        const importTargets = importTargetsByPath.get(filePath) ?? [];
        if (importTargets.some(isConstantProviderRelFromCalcs)) {
          findings.push(
            `${relPath}: CEN clause leaf helper must not call constant-provider modules directly; accept numeric constants as parameters`,
          );
        }
      }
    }

    // 3b. CEN assemblies/<profile>/ profile-first rules
    const profileDirs = existsSync(assembliesDir)
      ? readdirSync(assembliesDir, { withFileTypes: true })
          .filter(
            (entry) =>
              entry.isDirectory() &&
              !entry.name.startsWith('.') &&
              !entry.name.startsWith('_'),
          )
          .map((entry) => entry.name)
          .sort()
      : [];
    profileDirCount += profileDirs.length;

    for (const profileName of profileDirs) {
      const profileDir = join(assembliesDir, profileName);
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

        if (manifestEntries.length === 0) {
          findings.push(
            `${relPath}: profile-first module must be registered in library/reports.json`,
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
            for (const forbiddenParam of [
              'young_modulus',
              'poisson_ratio',
              'density',
            ]) {
              if (paramNames.has(forbiddenParam)) {
                findings.push(
                  `${relPath}: pure geometry properties.cso.py (${fnName}) must not accept fixed material parameter "${forbiddenParam}"`,
                );
              }
            }
          }
          const importTargets = importTargetsByPath.get(filePath) ?? [];
          if (importTargets.some(isConstantProviderRelFromCalcs)) {
            findings.push(
              `${relPath}: pure geometry properties.cso.py must not import material constant providers`,
            );
          }
          const returnBlock = extractReturnBlock(source);
          for (const legacyKey of DISALLOWED_LEGACY_PROPERTY_KEYS) {
            if (
              new RegExp(`['"]${legacyKey}['"]\\s*:`, 'u').test(returnBlock)
            ) {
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

    // 3c. EN 1993 national overlay jurisdictions (uk/, de/, is_na/, etc.)
    const overlayJurisdictions = readdirSync(editionDir, {
      withFileTypes: true,
    })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          entry.name !== 'cen' &&
          !entry.name.startsWith('.') &&
          !entry.name.startsWith('_'),
      )
      .map((entry) => entry.name)
      .sort();

    for (const jurisdiction of overlayJurisdictions) {
      const jurDir = join(editionDir, jurisdiction);
      const expectedPrefix = `${jurisdiction.replace(/_na$/u, '')}-`;
      const overlayClausesDir = join(jurDir, 'clauses');
      const overlayAssembliesDir = join(jurDir, 'assemblies');

      for (const [layerName, layerDir] of [
        ['clauses', overlayClausesDir],
        ['assemblies', overlayAssembliesDir],
      ]) {
        const layerCalcs = collectCalculationFiles(layerDir);
        overlayModuleCount += layerCalcs.length;
        for (const filePath of layerCalcs) {
          const relPath = toPosixRelPath(libraryDir, filePath);
          const manifestEntries = reportsBySource.get(relPath) ?? [];

          if (manifestEntries.length === 0) {
            findings.push(
              `${relPath}: national overlay module under standards/en1993/${edition}/${jurisdiction}/${layerName}/ must be registered in library/reports.json`,
            );
          } else {
            for (const manifestEntry of manifestEntries) {
              if (!manifestEntry.id.startsWith(expectedPrefix)) {
                findings.push(
                  `${relPath} (${manifestEntry.id}): national overlay report id must start with "${expectedPrefix}"`,
                );
              }
              if (manifestEntry.projectRoot !== 'calculations') {
                findings.push(
                  `${relPath} (${manifestEntry.id}): national overlay module must set "projectRoot": "calculations" in reports.json`,
                );
              }
              if (layerName === 'clauses' && manifestEntry.kind !== 'shared') {
                findings.push(
                  `${relPath} (${manifestEntry.id}): national overlay clause module must set "kind": "shared" in reports.json (found ${JSON.stringify(manifestEntry.kind)})`,
                );
              }
              if (
                layerName === 'assemblies' &&
                manifestEntry.kind === 'shared'
              ) {
                findings.push(
                  `${relPath} (${manifestEntry.id}): national overlay assembly module must not set "kind": "shared" in reports.json`,
                );
              }
            }
          }
        }
      }
    }
  }

  // 4. Bidirectional 1:1 canonical Option 2 URL route contract for all reports
  const routeIndex = buildLibraryRouteIndex(reports);
  for (const error of routeIndex.errors) {
    findings.push(`canonical-routes: ${error}`);
  }
  if (
    routeIndex.pathById.size !== reports.length ||
    routeIndex.idByPath.size !== reports.length
  ) {
    findings.push(
      `canonical-routes: expected ${reports.length} unique bidirectional canonical paths, got ${routeIndex.idByPath.size}`,
    );
  }

  if (findings.length > 0) {
    throw new Error(
      `Library architecture contract violations found (see library/ARCHITECTURE.md):\n${findings.map((item) => `  - ${item}`).join('\n')}`,
    );
  }
  return {
    ok: true,
    en1993ClauseModules: clauseModuleCount,
    profileDirs: profileDirCount,
    profileModules: profileModuleCount,
    overlayModules: overlayModuleCount,
    canonicalRoutes: routeIndex.idByPath.size,
  };
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(resolve(process.argv[1])) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectExecution()) {
  const libraryDir = fileURLToPath(new URL('..', import.meta.url));
  const reports = JSON.parse(
    readFileSync(join(libraryDir, 'reports.json'), 'utf8'),
  );
  const summary = checkArchitectureContract(libraryDir, reports);
  process.stdout.write(
    `[ok] Architecture contract passed (${summary.canonicalRoutes}/${reports.length} unique canonical routes, ${summary.en1993ClauseModules} EN 1993 clause modules, ${summary.profileDirs} profile-first assembly dirs, ${summary.overlayModules} national overlay modules).\n`,
  );
}
