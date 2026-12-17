import type { MathMathMLAttributes } from './attributes.ts';

export const defaultMathBlockProps: MathMathMLAttributes = {
  className: 'cso-math',
};

export const mergeMathBlockProps = (
  mathProps?: MathMathMLAttributes,
  extraClass?: string,
  extraProps?: MathMathMLAttributes,
): MathMathMLAttributes => {
  const className = [
    defaultMathBlockProps.className,
    extraClass,
    extraProps?.className,
    mathProps?.className,
  ]
    .filter(Boolean)
    .join(' ');
  const style =
    defaultMathBlockProps.style || extraProps?.style || mathProps?.style
      ? {
          ...defaultMathBlockProps.style,
          ...extraProps?.style,
          ...mathProps?.style,
        }
      : undefined;
  return {
    ...defaultMathBlockProps,
    ...extraProps,
    ...mathProps,
    className: className || undefined,
    ...(style ? { style } : {}),
  };
};
