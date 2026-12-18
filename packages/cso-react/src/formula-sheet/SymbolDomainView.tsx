import {
  type InputBounds,
  type InputChoice,
  type NumericKind,
  formatBoundValue,
  matchesInputBounds,
  parseNotation,
} from '@cs-object/core';
import type { CSSProperties, ReactElement } from 'react';
import { NotationMathmlView } from '../ascii-math/NotationMathmlView.tsx';
import { GlyphMathBlock } from '../mathml/GlyphMathBlock.tsx';
import { renderScientificMathml } from '../mathml/scientific.tsx';
import { NumericalValue } from './NumericalValue.tsx';

export { renderScientificMathml };

export type SymbolDomain =
  | {
      readonly kind: 'bounds';
      readonly bounds: InputBounds;
      readonly value?: number;
      readonly glyph: string;
      readonly unit?: string;
      readonly symbolicOnly?: boolean;
    }
  | {
      readonly kind: 'choices';
      readonly choices: readonly InputChoice[];
      readonly value?: number;
      readonly glyph: string;
      readonly symbolicOnly?: boolean;
      readonly numericKind?: NumericKind;
    };

export interface SymbolDomainViewProps {
  readonly domain: SymbolDomain;
  readonly showGlyphForOneSided?: boolean;
  readonly hideReason?: boolean;
}

const INK = '#334155';
const ACTIVE_INK = '#0f172a';
const DANGER = '#b42318';
const TAIL = '#cbd5e1';

const GAUGE_WIDTH = 120;
const GAUGE_HEIGHT = 12;
const GAUGE_CY = 6;
const GAUGE_X0 = 10;
const GAUGE_X1 = 110;
const GAUGE_SPAN = GAUGE_X1 - GAUGE_X0;
const PIN_RADIUS = 3.8;
const PIN_HALF_WIDTH = 3.23;

const INLINE_MATH_STYLE: CSSProperties = {
  fontSize: '10.5px',
  mathStyle: 'compact',
};

const renderBoundNumber = (value: number): ReactElement =>
  renderScientificMathml(formatBoundValue(value));

const formatChoiceValue = (value: number): string =>
  Object.is(value, -0) ? '-0.0' : String(value);

export const hasSignedZeroPair = (choices: readonly InputChoice[]): boolean =>
  choices.some((choice) => Object.is(choice.value, -0)) &&
  choices.some((choice) => Object.is(choice.value, 0));

const renderGlyph = (glyph: string): ReactElement => {
  const parsed = parseNotation(glyph);
  return parsed.ok ? (
    <NotationMathmlView expression={parsed.value} />
  ) : (
    <mi>{glyph}</mi>
  );
};

const renderUnitSuffix = (
  unit: string | undefined,
  show: boolean,
): ReactElement | null => {
  const trimmed = unit?.trim();
  return trimmed && show ? (
    <span className="cso-domain-unit">{trimmed}</span>
  ) : null;
};

const renderGaugePin = (
  value: number,
  lo: number,
  hi: number,
  loInc: boolean,
  hiInc: boolean,
  invalidLo: boolean,
  invalidHi: boolean,
): ReactElement => {
  let px: number;
  if (invalidLo) {
    px = 4;
  } else if (invalidHi) {
    px = GAUGE_WIDTH - 4;
  } else {
    const denom = hi / 2 - lo / 2;
    const tRaw = denom === 0 ? 0.5 : (value / 2 - lo / 2) / denom;
    const tClamped = Math.max(0, Math.min(1, tRaw));
    const inset = 6 / GAUGE_SPAN;
    const t =
      value === lo && loInc
        ? 0
        : value === hi && hiInc
          ? 1
          : Math.max(inset, Math.min(1 - inset, tClamped));
    px = GAUGE_X0 + t * GAUGE_SPAN;
  }
  const color = invalidLo || invalidHi ? DANGER : ACTIVE_INK;
  const points = [
    `${px.toFixed(1)},${(GAUGE_CY - PIN_RADIUS).toFixed(1)}`,
    `${(px + PIN_HALF_WIDTH).toFixed(2)},${GAUGE_CY}`,
    `${px.toFixed(1)},${(GAUGE_CY + PIN_RADIUS).toFixed(1)}`,
    `${(px - PIN_HALF_WIDTH).toFixed(2)},${GAUGE_CY}`,
  ].join(' ');
  return (
    <polygon points={points} fill={color} stroke="#ffffff" strokeWidth={0.9} />
  );
};

export const SymbolDomainView = ({
  domain,
  showGlyphForOneSided = false,
  hideReason = false,
}: SymbolDomainViewProps): ReactElement | null => {
  if (domain.kind === 'choices') {
    const {
      choices,
      value,
      glyph,
      symbolicOnly = false,
      numericKind,
    } = domain;
    if (choices.length === 0) return null;
    const hasLabels = choices.some(
      (choice) => choice.label !== undefined && choice.label.length > 0,
    );
    const signedZeroPair = hasSignedZeroPair(choices);
    return (
      <div className="cso-domain-choices" data-domain="choices">
        <span className="cso-domain-choices-lhs">
          <GlyphMathBlock glyph={glyph} mathProps={{ className: 'shrink-0' }} />
          <span>{'\u2208'}</span>
        </span>
        <div
          className={
            hasLabels
              ? 'cso-domain-choices-list'
              : 'cso-domain-choices-list cso-domain-choices-list--codes-only'
          }
        >
          {choices.map((choice) => {
            const code = formatChoiceValue(choice.value);
            const hasLabel =
              choice.label !== undefined && choice.label.length > 0;
            const active =
              !symbolicOnly &&
              value !== undefined &&
              Object.is(choice.value, value);
            const dim = !symbolicOnly && !active;
            const rowClass = active
              ? 'cso-domain-choice cso-domain-choice--active'
              : dim
                ? 'cso-domain-choice cso-domain-choice--dim'
                : 'cso-domain-choice';
            const marker = active ? (
              <span className="cso-domain-choice-marker" aria-hidden="true">
                {' \u25c2'}
              </span>
            ) : null;
            return (
              <span
                key={code}
                className={rowClass}
                data-choice-value={code}
                data-choice-active={active ? 'true' : undefined}
              >
                <span className="cso-domain-choice-code">
                  {signedZeroPair && Object.is(choice.value, -0) ? (
                    '-0.0'
                  ) : (
                    <NumericalValue
                      value={choice.value}
                      numericKind={numericKind}
                    />
                  )}
                  {!hasLabel ? marker : null}
                </span>
                {hasLabels ? (
                  <span className="cso-domain-choice-text">
                    {choice.label ?? ''}
                    {hasLabel ? marker : null}
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>
      </div>
    );
  }
  const { bounds, value, glyph, unit, symbolicOnly = false } = domain;
  const lo = bounds.gt ?? bounds.ge;
  const hi = bounds.lt ?? bounds.le;
  const loInc = bounds.ge !== undefined;
  const hiInc = bounds.le !== undefined;
  if (lo === undefined && hi === undefined) return null;

  const hasFiniteValue =
    !symbolicOnly && value !== undefined && Number.isFinite(value);
  const invalid = hasFiniteValue && !matchesInputBounds(value, bounds);
  const reason =
    !hideReason && bounds.reason ? (
      <span className="cso-domain-reason">{bounds.reason}</span>
    ) : null;

  if (lo !== undefined && hi !== undefined) {
    const invalidLo = invalid && (loInc ? value < lo : value <= lo);
    const invalidHi = invalid && (hiInc ? value > hi : value >= hi);
    return (
      <div className="cso-domain-gauge" data-domain="bounds">
        <span
          className={
            invalid
              ? 'cso-domain-gauge-label is-invalid'
              : 'cso-domain-gauge-label'
          }
        >
          <math style={INLINE_MATH_STYLE}>
            {renderBoundNumber(lo)}
            <mo>{loInc ? '≤' : '<'}</mo>
            {renderGlyph(glyph)}
            <mo>{hiInc ? '≤' : '<'}</mo>
            {renderBoundNumber(hi)}
          </math>
          {renderUnitSuffix(unit, lo !== 0 || hi !== 0)}
        </span>
        <svg
          className="cso-domain-gauge-svg"
          width={GAUGE_WIDTH}
          height={GAUGE_HEIGHT}
          viewBox={`0 0 ${GAUGE_WIDTH} ${GAUGE_HEIGHT}`}
          aria-hidden="true"
        >
          <line
            x1={1}
            y1={GAUGE_CY}
            x2={7.2}
            y2={GAUGE_CY}
            stroke={invalidLo ? DANGER : TAIL}
            strokeWidth={invalidLo ? 1.35 : 0.9}
            strokeDasharray="1.8 1.8"
          />
          <line
            x1={112.8}
            y1={GAUGE_CY}
            x2={119}
            y2={GAUGE_CY}
            stroke={invalidHi ? DANGER : TAIL}
            strokeWidth={invalidHi ? 1.35 : 0.9}
            strokeDasharray="1.8 1.8"
          />
          <line
            x1={GAUGE_X0}
            y1={GAUGE_CY}
            x2={GAUGE_X1}
            y2={GAUGE_CY}
            stroke={INK}
            strokeWidth={1.5}
          />
          <circle
            cx={GAUGE_X0}
            cy={GAUGE_CY}
            r={2.7}
            fill={loInc ? (invalidLo ? DANGER : INK) : '#ffffff'}
            stroke={invalidLo ? DANGER : INK}
            strokeWidth={1.35}
          />
          <circle
            cx={GAUGE_X1}
            cy={GAUGE_CY}
            r={2.7}
            fill={hiInc ? (invalidHi ? DANGER : INK) : '#ffffff'}
            stroke={invalidHi ? DANGER : INK}
            strokeWidth={1.35}
          />
          {hasFiniteValue
            ? renderGaugePin(value, lo, hi, loInc, hiInc, invalidLo, invalidHi)
            : null}
        </svg>
        {reason}
      </div>
    );
  }

  const isLower = lo !== undefined;
  const boundVal = lo ?? hi;
  if (boundVal === undefined) return null;
  const inclusive = isLower ? loInc : hiInc;
  const op = isLower ? (inclusive ? '≥' : '>') : inclusive ? '≤' : '<';
  const stroke = invalid ? DANGER : INK;
  const dotFill = inclusive ? stroke : '#ffffff';

  return (
    <div className="cso-domain-onesided" data-domain="bounds">
      <span
        className={invalid ? 'cso-domain-ray is-invalid' : 'cso-domain-ray'}
      >
        <svg
          width={26}
          height={10}
          viewBox="0 0 26 10"
          aria-hidden="true"
          style={{ flexShrink: 0 }}
        >
          {isLower ? (
            <>
              <line
                x1={4}
                y1={5}
                x2={21.5}
                y2={5}
                stroke={stroke}
                strokeWidth={1.35}
              />
              <polygon points="20.5,2.3 25,5 20.5,7.7" fill={stroke} />
              <circle
                cx={4}
                cy={5}
                r={2.6}
                fill={dotFill}
                stroke={stroke}
                strokeWidth={1.35}
              />
            </>
          ) : (
            <>
              <line
                x1={4.5}
                y1={5}
                x2={22}
                y2={5}
                stroke={stroke}
                strokeWidth={1.35}
              />
              <polygon points="5.5,2.3 1,5 5.5,7.7" fill={stroke} />
              <circle
                cx={22}
                cy={5}
                r={2.6}
                fill={dotFill}
                stroke={stroke}
                strokeWidth={1.35}
              />
            </>
          )}
        </svg>
        <span>
          <math style={INLINE_MATH_STYLE}>
            {showGlyphForOneSided ? renderGlyph(glyph) : null}
            <mo>{op}</mo>
            {renderBoundNumber(boundVal)}
          </math>
          {renderUnitSuffix(unit, boundVal !== 0)}
        </span>
      </span>
      {reason}
    </div>
  );
};
