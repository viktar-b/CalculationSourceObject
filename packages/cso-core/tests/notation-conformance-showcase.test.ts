import { describe, expect, test } from 'vitest';
import {
  assertNever,
  type NotationDiagnostic,
  type NotationExpression,
  type NotationNode,
  parseNotation,
} from '../src/index.ts';

type ShowcaseReviewStatus = 'supported' | 'literal' | 'error';
type ShowcaseConsumer = 'notation' | 'optional-unit';
type ShowcaseObservedStatus = 'rendered' | 'error';

type ShowcaseCase = {
  readonly group: string;
  readonly consumer: ShowcaseConsumer;
  readonly label: string;
  readonly expression: string;
  readonly status: ShowcaseReviewStatus;
};

type ObservedOutcome =
  | { readonly status: 'rendered'; readonly semantic: string }
  | { readonly status: 'error'; readonly diagnostic: NotationDiagnostic };

const nodeSemantic = (node: NotationNode): string => {
  switch (node.kind) {
    case 'identifier':
      return `identifier(${JSON.stringify(node.value)})`;
    case 'number':
      return `number(${JSON.stringify(node.value)})`;
    case 'operator':
      return `operator(${JSON.stringify(node.value)})`;
    case 'text':
      return `text(${JSON.stringify(node.value)})`;
    case 'group':
      return `group(${node.fence},${notationSemantic(node.body)})`;
    case 'fraction':
      return `fraction(${nodeSemantic(node.numerator)},${nodeSemantic(node.denominator)})`;
    case 'subscript':
      return `subscript(${nodeSemantic(node.base)},${nodeSemantic(node.subscript)})`;
    case 'superscript':
      return `superscript(${nodeSemantic(node.base)},${nodeSemantic(node.superscript)})`;
    case 'subsup':
      return `subsup(${nodeSemantic(node.base)},${nodeSemantic(node.subscript)},${nodeSemantic(node.superscript)})`;
    case 'overbar':
      return `overbar(${nodeSemantic(node.base)})`;
    default:
      return assertNever(node);
  }
};

const notationSemantic = (expression: NotationExpression): string =>
  `sequence(${expression.map(nodeSemantic).join(',')})`;

const supported = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  group,
  label,
  expression,
  status: 'supported',
  consumer: 'notation',
});

const literal = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  group,
  label,
  expression,
  status: 'literal',
  consumer: 'notation',
});

const errorCase = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  group,
  label,
  expression,
  status: 'error',
  consumer: 'notation',
});

const supportedUnit = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  ...supported(group, label, expression),
  consumer: 'optional-unit',
});

const literalUnit = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  ...literal(group, label, expression),
  consumer: 'optional-unit',
});

const optionalUnitErrorCase = (
  group: string,
  label: string,
  expression: string,
): ShowcaseCase => ({
  ...errorCase(group, label, expression),
  consumer: 'optional-unit',
});

const showcaseCases: readonly ShowcaseCase[] = [
  // Variables And Text
  supported('Variables And Text', 'Single lowercase', 'b'),
  supported('Variables And Text', 'Single uppercase', 'M'),
  supported('Variables And Text', 'Multi-letter word', 'width'),
  supported('Variables And Text', 'Mixed case word', 'Mcr'),
  supported('Variables And Text', 'Adjacent words', 'Delta c'),
  supported('Variables And Text', 'Adjacent number', 'x1'),
  supported('Variables And Text', 'Repeated token', 'ccc'),
  supported('Variables And Text', 'Quoted text', '"gross area"'),
  supported('Variables And Text', 'Escaped quote', '"quote \\"inside\\""'),
  literal('Variables And Text', 'Percent character', '%'),
  literal('Variables And Text', 'Hyphenated text', 'f-ck'),

  // Numbers
  supported('Numbers', 'Integer', '123'),
  supported('Numbers', 'Decimal', '3.14'),
  supported('Numbers', 'Trailing decimal', '3.'),
  supported('Numbers', 'Leading decimal', '.5'),
  supported('Numbers', 'Negative integer', '-12'),
  supported('Numbers', 'Negative decimal', '-0.5'),
  supported('Numbers', 'Zero', '0'),
  literal('Numbers', 'Scientific notation text', '1e3'),
  literal('Numbers', 'NaN text', 'NaN'),
  literal('Numbers', 'Infinity text', 'Infinity'),

  // Subscripts And Superscripts
  supported('Subscripts And Superscripts', 'Subscript', 'f_ck'),
  supported('Subscripts And Superscripts', 'Superscript', 'mm^2'),
  supported('Subscripts And Superscripts', 'Subscript and power', 'x_i^2'),
  literal('Subscripts And Superscripts', 'Power then subscript', 'x^2_i'),
  supported('Subscripts And Superscripts', 'Brace subscript', 'c_{min,dur}'),
  supported('Subscripts And Superscripts', 'Brace superscript', 'A^{alpha+1}'),
  supported('Subscripts And Superscripts', 'Both grouped', 'x_{a+b}^{n-1}'),
  supported('Subscripts And Superscripts', 'Nested brace script', 'x_{{a+b}}'),
  supported(
    'Subscripts And Superscripts',
    'Greek subscript',
    'Delta c_{dur,gamma}',
  ),
  supported(
    'Subscripts And Superscripts',
    'Backslash Greek script',
    '\\Delta c_{dur,\\gamma}',
  ),
  supported('Subscripts And Superscripts', 'Whitespace after marker', 'x_ {i}'),
  literal('Subscripts And Superscripts', 'Dangling subscript marker', 'x_'),
  literal(
    'Subscripts And Superscripts',
    'Paren script fallback',
    'omega_(abc)',
  ),
  literal('Subscripts And Superscripts', 'Square script fallback', 'x_[abc]'),

  // Fractions And Groups
  supported('Fractions And Groups', 'Simple fraction', '1/3'),
  supported('Fractions And Groups', 'Symbol fraction', 'a/b'),
  supported('Fractions And Groups', 'Visible paren group', '(a+b)'),
  supported('Fractions And Groups', 'Visible square group', '[a+b]'),
  supported('Fractions And Groups', 'Unit fraction', 'kN/m^2'),
  supported('Fractions And Groups', 'Grouped fraction', '{a+b}/{c+d}'),
  supported('Fractions And Groups', 'Visible numerator group', '(M1+M2)/m_3'),
  supported('Fractions And Groups', 'Invisible numerator group', '{M1+M2}/m_3'),
  supported('Fractions And Groups', 'Grouped numerator', '{M_cr+M_Rd}/M_Ed'),
  supported('Fractions And Groups', 'Grouped denominator', 'a/{b+c}'),
  supported('Fractions And Groups', 'Grouped product', '{b*h}/12'),
  supported('Fractions And Groups', 'Nested grouped fraction', '{{a+b}/c}/d'),
  supported('Fractions And Groups', 'Leading slash', '/a'),
  errorCase('Fractions And Groups', 'Missing denominator', 'a/'),
  errorCase('Fractions And Groups', 'Unclosed group', '{a+b'),
  errorCase('Fractions And Groups', 'Empty group', '{}'),

  // Greek Letters
  supported('Greek Letters', 'Lowercase core', 'alpha beta gamma delta'),
  supported('Greek Letters', 'Lowercase extended', 'zeta eta theta iota kappa'),
  supported(
    'Greek Letters',
    'Lowercase tail',
    'lambda mu nu xi pi rho sigma tau',
  ),
  supported(
    'Greek Letters',
    'Lowercase variants',
    'epsilon varepsilon vartheta phi varphi',
  ),
  supported('Greek Letters', 'Lowercase final', 'upsilon chi psi omega'),
  supported('Greek Letters', 'Uppercase core', 'Gamma Delta Theta Lambda Xi'),
  supported('Greek Letters', 'Uppercase tail', 'Pi Sigma Phi Psi Omega'),
  supported('Greek Letters', 'Backslash lowercase', '\\alpha \\delta \\omega'),
  supported('Greek Letters', 'Single backslash Greek', '\\delta'),
  supported('Greek Letters', 'Backslash uppercase', '\\Delta \\Omega'),
  literal('Greek Letters', 'Unsupported backslash word', '\\betaValue'),

  // Known Alias Sweep
  supported('Known Alias Sweep', 'Products', '* cdot ** ast *** star'),
  supported(
    'Known Alias Sweep',
    'Division aliases',
    '// backslash setminus -: div',
  ),
  supported('Known Alias Sweep', 'Times aliases', 'xx times |>< ><| |><|'),
  supported(
    'Known Alias Sweep',
    'Circle operators',
    '@ circ o+ oplus ox otimes o. odot',
  ),
  supported('Known Alias Sweep', 'Large operators', 'sum prod int oint'),
  supported('Known Alias Sweep', 'Calculus aliases', 'del partial grad nabla'),
  supported('Known Alias Sweep', 'And word', 'and'),
  supported('Known Alias Sweep', 'Or word', 'or'),
  supported('Known Alias Sweep', 'If word', 'if'),
  supported('Known Alias Sweep', 'Negation aliases', 'not neg'),
  supported('Known Alias Sweep', 'Logic quantifiers', 'AA forall EE exists'),
  supported('Known Alias Sweep', 'Bottom symbol alias', '_|_'),
  supported('Known Alias Sweep', 'Bottom word alias', 'bot'),
  supported('Known Alias Sweep', 'Top symbol alias', 'TT'),
  supported('Known Alias Sweep', 'Top word alias', 'top'),
  supported('Known Alias Sweep', 'Implication aliases', '=> implies <=> iff'),
  supported(
    'Known Alias Sweep',
    'Set aliases',
    'nn cap nnn bigcap uu cup uuu bigcup',
  ),
  supported(
    'Known Alias Sweep',
    'Membership aliases',
    'in !in notin sub subset sube subseteq',
  ),
  supported(
    'Known Alias Sweep',
    'Superset aliases',
    'sup supset supe supseteq',
  ),
  supported(
    'Known Alias Sweep',
    'Relation aliases',
    '= != ne < lt > gt <= le >= ge',
  ),
  supported(
    'Known Alias Sweep',
    'Advanced relations',
    'll gg -< prec -<= preceq >- succ >-= succeq',
  ),
  supported(
    'Known Alias Sweep',
    'Equivalence aliases',
    '-= equiv ~= cong ~~ approx prop propto',
  ),
  supported(
    'Known Alias Sweep',
    'Arrow aliases',
    '-> to rarr larr harr rArr lArr hArr',
  ),
  supported('Known Alias Sweep', 'Advanced arrows', '>-> ->> >->> |->'),
  supported(
    'Known Alias Sweep',
    'Geometry aliases',
    '/_ angle /_\\ triangle diamond square frown',
  ),
  supported(
    'Known Alias Sweep',
    'Left floors and ceilings',
    '|__ lfloor |~ lceiling',
  ),
  supported(
    'Known Alias Sweep',
    'Right floors and ceilings',
    '__| rfloor ~| rceiling',
  ),
  supported('Known Alias Sweep', 'Number sets', 'CC NN QQ RR ZZ'),
  supported(
    'Known Alias Sweep',
    'Dots and constants',
    "oo infty aleph :. therefore :' because vdots ddots",
  ),

  // Units
  supportedUnit('Units', 'Length', 'mm'),
  supportedUnit('Units', 'Area', 'mm^2'),
  supportedUnit('Units', 'Volume', 'm^3'),
  supportedUnit('Units', 'Stress', 'N/mm^2'),
  supportedUnit('Units', 'Moment', 'kN*m'),
  supportedUnit('Units', 'Acceleration', 'm/s^2'),
  literalUnit('Units', 'Percent unit', '%'),
  literalUnit('Units', 'Degree abbreviation', 'degC'),
  optionalUnitErrorCase('Units', 'Malformed sheet unit', 'N/'),

  // Regression Guards
  supported('Regression Guards', 'Slash alias after operand', 'a // b'),
  supported('Regression Guards', 'Angle alias after operand', 'a /_ b'),
  supported('Regression Guards', 'Triangle alias after operand', 'a /_\\ b'),
  supported('Regression Guards', 'Conjunction alias after operand', 'a ^^ b'),
  supported('Regression Guards', 'Bottom alias after operand', 'x _|_ y'),
  supported('Regression Guards', 'Word beginning ox', 'oxygen'),
  supported('Regression Guards', 'Word beginning oo', 'ooops'),
  supported('Regression Guards', 'Word beginning xx', 'xxValue'),
  literal('Regression Guards', 'Unsupported command with alias prefix', '\\ox'),
  supported('Regression Guards', 'Scalar roles', '123 + sum "x"'),
  supported('Regression Guards', 'Supplementary Unicode scalar', '𝛼'),

  // Intentional Literal Fallback
  literal('Intentional Literal Fallback', 'Command word', 'sqrt x'),
  literal('Intentional Literal Fallback', 'Backslash command', '\\sqrt x'),
  literal('Intentional Literal Fallback', 'Binary command text', 'frac a b'),
  literal('Intentional Literal Fallback', 'Root command text', 'root 3 x'),
  literal('Intentional Literal Fallback', 'Color command text', 'color red x'),
  literal('Intentional Literal Fallback', 'Font command text', 'bb x'),
  literal('Intentional Literal Fallback', 'Old angle group', '(:a+b:)'),
  literal('Intentional Literal Fallback', 'Old brace marker group', '{:a+b:}'),
  literal('Intentional Literal Fallback', 'Comma sequence', 'a,b:c'),

  // Invalid Inputs
  errorCase('Invalid Inputs', 'Empty expression', ''),
  errorCase('Invalid Inputs', 'Unclosed quote', '"gross area'),
  errorCase('Invalid Inputs', 'Only open brace', '{'),
  errorCase('Invalid Inputs', 'Only fraction numerator', 'a/'),
  errorCase('Invalid Inputs', 'Brace without expression', '{}/a'),
];

// Reviewed expected parser semantics for every successfully rendered showcase input.
const expectedNotationSemantics = new Map<string, string>([
  ['b', 'sequence(identifier("b"))'],
  ['M', 'sequence(identifier("M"))'],
  ['width', 'sequence(identifier("width"))'],
  ['Mcr', 'sequence(identifier("Mcr"))'],
  ['Delta c', 'sequence(identifier("Δ"),identifier("c"))'],
  ['x1', 'sequence(identifier("x"),number("1"))'],
  ['ccc', 'sequence(identifier("ccc"))'],
  ['"gross area"', 'sequence(text("gross area"))'],
  ['"quote \\"inside\\""', 'sequence(text("quote \\"inside\\""))'],
  ['%', 'sequence(text("%"))'],
  ['f-ck', 'sequence(identifier("f"),operator("−"),identifier("ck"))'],
  ['123', 'sequence(number("123"))'],
  ['3.14', 'sequence(number("3.14"))'],
  ['3.', 'sequence(number("3."))'],
  ['.5', 'sequence(number(".5"))'],
  ['-12', 'sequence(number("-12"))'],
  ['-0.5', 'sequence(number("-0.5"))'],
  ['0', 'sequence(number("0"))'],
  ['1e3', 'sequence(number("1"),identifier("e"),number("3"))'],
  ['NaN', 'sequence(identifier("NaN"))'],
  ['Infinity', 'sequence(identifier("Infinity"))'],
  ['f_ck', 'sequence(subscript(identifier("f"),identifier("ck")))'],
  ['mm^2', 'sequence(superscript(identifier("mm"),number("2")))'],
  ['x_i^2', 'sequence(subsup(identifier("x"),identifier("i"),number("2")))'],
  [
    'x^2_i',
    'sequence(superscript(identifier("x"),number("2")),text("_"),identifier("i"))',
  ],
  [
    'c_{min,dur}',
    'sequence(subscript(identifier("c"),group(none,sequence(identifier("min"),text(","),identifier("dur")))))',
  ],
  [
    'A^{alpha+1}',
    'sequence(superscript(identifier("A"),group(none,sequence(identifier("α"),operator("+"),number("1")))))',
  ],
  [
    'x_{a+b}^{n-1}',
    'sequence(subsup(identifier("x"),group(none,sequence(identifier("a"),operator("+"),identifier("b"))),group(none,sequence(identifier("n"),number("-1")))))',
  ],
  [
    'x_{{a+b}}',
    'sequence(subscript(identifier("x"),group(none,sequence(group(none,sequence(identifier("a"),operator("+"),identifier("b")))))))',
  ],
  [
    'Delta c_{dur,gamma}',
    'sequence(identifier("Δ"),subscript(identifier("c"),group(none,sequence(identifier("dur"),text(","),identifier("γ")))))',
  ],
  [
    '\\Delta c_{dur,\\gamma}',
    'sequence(identifier("Δ"),subscript(identifier("c"),group(none,sequence(identifier("dur"),text(","),identifier("γ")))))',
  ],
  [
    'x_ {i}',
    'sequence(subscript(identifier("x"),group(none,sequence(identifier("i")))))',
  ],
  ['x_', 'sequence(identifier("x"),text("_"))'],
  [
    'omega_(abc)',
    'sequence(identifier("ω"),text("_"),group(round,sequence(identifier("abc"))))',
  ],
  [
    'x_[abc]',
    'sequence(identifier("x"),text("_"),group(square,sequence(identifier("abc"))))',
  ],
  ['1/3', 'sequence(fraction(number("1"),number("3")))'],
  ['a/b', 'sequence(fraction(identifier("a"),identifier("b")))'],
  [
    '(a+b)',
    'sequence(group(round,sequence(identifier("a"),operator("+"),identifier("b"))))',
  ],
  [
    '[a+b]',
    'sequence(group(square,sequence(identifier("a"),operator("+"),identifier("b"))))',
  ],
  [
    'kN/m^2',
    'sequence(fraction(identifier("kN"),superscript(identifier("m"),number("2"))))',
  ],
  [
    '{a+b}/{c+d}',
    'sequence(fraction(group(none,sequence(identifier("a"),operator("+"),identifier("b"))),group(none,sequence(identifier("c"),operator("+"),identifier("d")))))',
  ],
  [
    '(M1+M2)/m_3',
    'sequence(fraction(group(round,sequence(identifier("M"),number("1"),operator("+"),identifier("M"),number("2"))),subscript(identifier("m"),number("3"))))',
  ],
  [
    '{M1+M2}/m_3',
    'sequence(fraction(group(none,sequence(identifier("M"),number("1"),operator("+"),identifier("M"),number("2"))),subscript(identifier("m"),number("3"))))',
  ],
  [
    '{M_cr+M_Rd}/M_Ed',
    'sequence(fraction(group(none,sequence(subscript(identifier("M"),identifier("cr")),operator("+"),subscript(identifier("M"),identifier("Rd")))),subscript(identifier("M"),identifier("Ed"))))',
  ],
  [
    'a/{b+c}',
    'sequence(fraction(identifier("a"),group(none,sequence(identifier("b"),operator("+"),identifier("c")))))',
  ],
  [
    '{b*h}/12',
    'sequence(fraction(group(none,sequence(identifier("b"),operator("⋅"),identifier("h"))),number("12")))',
  ],
  [
    '{{a+b}/c}/d',
    'sequence(fraction(group(none,sequence(fraction(group(none,sequence(identifier("a"),operator("+"),identifier("b"))),identifier("c")))),identifier("d")))',
  ],
  ['/a', 'sequence(operator("/"),identifier("a"))'],
  [
    'alpha beta gamma delta',
    'sequence(identifier("α"),identifier("β"),identifier("γ"),identifier("δ"))',
  ],
  [
    'zeta eta theta iota kappa',
    'sequence(identifier("ζ"),identifier("η"),identifier("θ"),identifier("ι"),identifier("κ"))',
  ],
  [
    'lambda mu nu xi pi rho sigma tau',
    'sequence(identifier("λ"),identifier("μ"),identifier("ν"),identifier("ξ"),identifier("π"),identifier("ρ"),identifier("σ"),identifier("τ"))',
  ],
  [
    'epsilon varepsilon vartheta phi varphi',
    'sequence(identifier("ε"),identifier("ɛ"),identifier("ϑ"),identifier("ϕ"),identifier("φ"))',
  ],
  [
    'upsilon chi psi omega',
    'sequence(identifier("υ"),identifier("χ"),identifier("ψ"),identifier("ω"))',
  ],
  [
    'Gamma Delta Theta Lambda Xi',
    'sequence(identifier("Γ"),identifier("Δ"),identifier("Θ"),identifier("Λ"),identifier("Ξ"))',
  ],
  [
    'Pi Sigma Phi Psi Omega',
    'sequence(identifier("Π"),identifier("Σ"),identifier("Φ"),identifier("Ψ"),identifier("Ω"))',
  ],
  [
    '\\alpha \\delta \\omega',
    'sequence(identifier("α"),identifier("δ"),identifier("ω"))',
  ],
  ['\\delta', 'sequence(identifier("δ"))'],
  ['\\Delta \\Omega', 'sequence(identifier("Δ"),identifier("Ω"))'],
  ['\\betaValue', 'sequence(identifier("\\\\betaValue"))'],
  [
    '* cdot ** ast *** star',
    'sequence(operator("⋅"),operator("⋅"),operator("*"),operator("*"),operator("⋆"),operator("⋆"))',
  ],
  [
    '// backslash setminus -: div',
    'sequence(operator("/"),operator("\\\\"),operator("\\\\"),operator("÷"),operator("÷"))',
  ],
  [
    'xx times |>< ><| |><|',
    'sequence(operator("×"),operator("×"),operator("⋉"),operator("⋊"),operator("⋈"))',
  ],
  [
    '@ circ o+ oplus ox otimes o. odot',
    'sequence(operator("∘"),operator("∘"),operator("⊕"),operator("⊕"),operator("⊗"),operator("⊗"),operator("⊙"),operator("⊙"))',
  ],
  [
    'sum prod int oint',
    'sequence(operator("∑"),operator("∏"),operator("∫"),operator("∮"))',
  ],
  [
    'del partial grad nabla',
    'sequence(operator("∂"),operator("∂"),operator("∇"),operator("∇"))',
  ],
  ['and', 'sequence(operator("and"))'],
  ['or', 'sequence(operator("or"))'],
  ['if', 'sequence(operator("if"))'],
  ['not neg', 'sequence(operator("¬"),operator("¬"))'],
  [
    'AA forall EE exists',
    'sequence(operator("∀"),operator("∀"),operator("∃"),operator("∃"))',
  ],
  ['_|_', 'sequence(operator("⊥"))'],
  ['bot', 'sequence(operator("⊥"))'],
  ['TT', 'sequence(operator("⊤"))'],
  ['top', 'sequence(operator("⊤"))'],
  [
    '=> implies <=> iff',
    'sequence(operator("⇒"),operator("⇒"),operator("⇔"),operator("⇔"))',
  ],
  [
    'nn cap nnn bigcap uu cup uuu bigcup',
    'sequence(operator("∩"),operator("∩"),operator("⋂"),operator("⋂"),operator("∪"),operator("∪"),operator("⋃"),operator("⋃"))',
  ],
  [
    'in !in notin sub subset sube subseteq',
    'sequence(operator("∈"),operator("∉"),operator("∉"),operator("⊂"),operator("⊂"),operator("⊆"),operator("⊆"))',
  ],
  [
    'sup supset supe supseteq',
    'sequence(operator("⊃"),operator("⊃"),operator("⊇"),operator("⊇"))',
  ],
  [
    '= != ne < lt > gt <= le >= ge',
    'sequence(operator("="),operator("≠"),operator("≠"),operator("<"),operator("<"),operator(">"),operator(">"),operator("≤"),operator("≤"),operator("≥"),operator("≥"))',
  ],
  [
    'll gg -< prec -<= preceq >- succ >-= succeq',
    'sequence(operator("≪"),operator("≫"),operator("≺"),operator("≺"),operator("⪯"),operator("⪯"),operator("≻"),operator("≻"),operator("⪰"),operator("⪰"))',
  ],
  [
    '-= equiv ~= cong ~~ approx prop propto',
    'sequence(operator("≡"),operator("≡"),operator("≅"),operator("≅"),operator("≈"),operator("≈"),operator("∝"),operator("∝"))',
  ],
  [
    '-> to rarr larr harr rArr lArr hArr',
    'sequence(operator("→"),operator("→"),operator("→"),operator("←"),operator("↔"),operator("⇒"),operator("⇐"),operator("⇔"))',
  ],
  [
    '>-> ->> >->> |->',
    'sequence(operator("↣"),operator("↠"),operator("⤖"),operator("↦"))',
  ],
  [
    '/_ angle /_\\ triangle diamond square frown',
    'sequence(operator("∠"),operator("∠"),operator("△"),operator("△"),operator("⋄"),operator("□"),operator("⌢"))',
  ],
  [
    '|__ lfloor |~ lceiling',
    'sequence(operator("⌊"),operator("⌊"),operator("⌈"),operator("⌈"))',
  ],
  [
    '__| rfloor ~| rceiling',
    'sequence(operator("⌋"),operator("⌋"),operator("⌉"),operator("⌉"))',
  ],
  [
    'CC NN QQ RR ZZ',
    'sequence(identifier("ℂ"),identifier("ℕ"),identifier("ℚ"),identifier("ℝ"),identifier("ℤ"))',
  ],
  [
    "oo infty aleph :. therefore :' because vdots ddots",
    'sequence(operator("∞"),operator("∞"),identifier("ℵ"),operator("∴"),operator("∴"),operator("∵"),operator("∵"),operator("⋮"),operator("⋱"))',
  ],
  ['mm', 'sequence(identifier("mm"))'],
  ['m^3', 'sequence(superscript(identifier("m"),number("3")))'],
  [
    'N/mm^2',
    'sequence(fraction(identifier("N"),superscript(identifier("mm"),number("2"))))',
  ],
  ['kN*m', 'sequence(identifier("kN"),operator("⋅"),identifier("m"))'],
  [
    'm/s^2',
    'sequence(fraction(identifier("m"),superscript(identifier("s"),number("2"))))',
  ],
  ['degC', 'sequence(identifier("degC"))'],
  ['a // b', 'sequence(identifier("a"),operator("/"),identifier("b"))'],
  ['a /_ b', 'sequence(identifier("a"),operator("∠"),identifier("b"))'],
  ['a /_\\ b', 'sequence(identifier("a"),operator("△"),identifier("b"))'],
  ['a ^^ b', 'sequence(identifier("a"),operator("∧"),identifier("b"))'],
  ['x _|_ y', 'sequence(identifier("x"),operator("⊥"),identifier("y"))'],
  ['oxygen', 'sequence(identifier("oxygen"))'],
  ['ooops', 'sequence(identifier("ooops"))'],
  ['xxValue', 'sequence(identifier("xxValue"))'],
  ['\\ox', 'sequence(identifier("\\\\ox"))'],
  [
    '123 + sum "x"',
    'sequence(number("123"),operator("+"),operator("∑"),text("x"))',
  ],
  ['𝛼', 'sequence(identifier("𝛼"))'],
  ['sqrt x', 'sequence(identifier("sqrt"),identifier("x"))'],
  ['\\sqrt x', 'sequence(identifier("\\\\sqrt"),identifier("x"))'],
  ['frac a b', 'sequence(identifier("frac"),identifier("a"),identifier("b"))'],
  ['root 3 x', 'sequence(identifier("root"),number("3"),identifier("x"))'],
  [
    'color red x',
    'sequence(identifier("color"),identifier("red"),identifier("x"))',
  ],
  ['bb x', 'sequence(identifier("bb"),identifier("x"))'],
  [
    '(:a+b:)',
    'sequence(group(round,sequence(text(":"),identifier("a"),operator("+"),identifier("b"),text(":"))))',
  ],
  [
    '{:a+b:}',
    'sequence(group(none,sequence(text(":"),identifier("a"),operator("+"),identifier("b"),text(":"))))',
  ],
  [
    'a,b:c',
    'sequence(identifier("a"),text(","),identifier("b"),text(":"),identifier("c"))',
  ],
]);

const observeCase = (item: ShowcaseCase) => {
  const parsed = parseNotation(item.expression);
  const expectedStatus: ShowcaseObservedStatus =
    item.status === 'error' ? 'error' : 'rendered';
  const expectedSemantic = expectedNotationSemantics.get(item.expression);
  const observed: ObservedOutcome = parsed.ok
    ? { status: 'rendered', semantic: notationSemantic(parsed.value) }
    : { status: 'error', diagnostic: parsed.diagnostic };
  const matchesExpectation =
    expectedStatus === 'error'
      ? observed.status === 'error'
      : observed.status === 'rendered' &&
        expectedSemantic !== undefined &&
        observed.semantic === expectedSemantic;

  return {
    item,
    expectedSemantic,
    expectedStatus,
    observed,
    matchesExpectation,
  };
};

const observations = showcaseCases.map(observeCase);

describe('notation parser showcase conformance matrix', () => {
  test('reports the authored and observed totals separately across all 125 cases', () => {
    const summary = {
      total: observations.length,
      authored: {
        supported: observations.filter(
          ({ item }) => item.status === 'supported',
        ).length,
        literal: observations.filter(({ item }) => item.status === 'literal')
          .length,
        error: observations.filter(({ item }) => item.status === 'error')
          .length,
      },
      observed: {
        rendered: observations.filter(
          ({ observed }) => observed.status === 'rendered',
        ).length,
        error: observations.filter(
          ({ observed }) => observed.status === 'error',
        ).length,
      },
      semanticChecks: observations.filter(
        ({ expectedSemantic }) => expectedSemantic !== undefined,
      ).length,
      matches: observations.filter(
        ({ matchesExpectation }) => matchesExpectation,
      ).length,
      mismatches: observations.filter(
        ({ matchesExpectation }) => !matchesExpectation,
      ).length,
    };

    expect(summary).toEqual({
      total: 125,
      authored: { supported: 94, literal: 22, error: 9 },
      observed: { rendered: 116, error: 9 },
      semanticChecks: 116,
      matches: 125,
      mismatches: 0,
    });
  });

  test('every case matches its reviewed AST semantics or diagnostic expectation', () => {
    for (const observation of observations) {
      const tag = `${observation.item.group} / ${observation.item.label}`;
      if (observation.expectedStatus === 'error') {
        expect(observation.observed.status, tag).toBe('error');
        if (observation.observed.status === 'error') {
          expect(
            observation.observed.diagnostic.code.length,
            tag,
          ).toBeGreaterThan(0);
          expect(
            observation.observed.diagnostic.offset,
            tag,
          ).toBeGreaterThanOrEqual(0);
        }
        continue;
      }

      expect(observation.observed.status, tag).toBe('rendered');
      expect(observation.expectedSemantic, tag).toBeDefined();
      if (observation.observed.status === 'rendered') {
        expect(observation.observed.semantic, tag).toBe(
          observation.expectedSemantic,
        );
      }
    }
  });

  test('every expected semantic entry is exercised by the showcase matrix', () => {
    const seen = new Set(showcaseCases.map(({ expression }) => expression));
    for (const expression of expectedNotationSemantics.keys()) {
      expect(seen.has(expression), expression).toBe(true);
    }
  });
});
