import { z } from 'zod';

export type PlainJsonValue = z.infer<ReturnType<typeof z.json>>;
export type PlainJsonObject = Record<string, PlainJsonValue>;

export interface InvalidPlainObjectIssue {
  readonly message: string;
  readonly diagnosticCode: string;
}

const DEFAULT_PLAIN_OBJECT_ISSUE: InvalidPlainObjectIssue = {
  message: 'Expected a plain JSON object',
  diagnosticCode: 'INVALID_JSON_OBJECT',
};

export const isPlainObject = (
  value: unknown,
): value is Record<string, unknown> =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

/**
 * Prototype-safe record validator that rejects custom prototypes and copies
 * own enumerable entries via `Object.fromEntries`, preserving own `__proto__`
 * data keys without mutating prototypes.
 */
export const plainRecordSchema = <K extends string, V>(
  keySchema: z.ZodType<K, string>,
  valueSchema: z.ZodType<V>,
  invalidObjectIssue: InvalidPlainObjectIssue,
): z.ZodType<Record<K, V>> =>
  z
    .unknown()
    .transform((value, ctx) => {
      if (!isPlainObject(value)) {
        ctx.addIssue({
          code: 'custom',
          message: invalidObjectIssue.message,
          params: { diagnosticCode: invalidObjectIssue.diagnosticCode },
        });
        return z.NEVER;
      }
      return Object.entries(value);
    })
    .pipe(z.array(z.tuple([keySchema, valueSchema])))
    .transform(
      (entries): Record<K, V> => Object.fromEntries(entries) as Record<K, V>,
    );

export const createPlainJsonObjectSchema = (
  invalidObjectIssue: InvalidPlainObjectIssue = DEFAULT_PLAIN_OBJECT_ISSUE,
): z.ZodType<PlainJsonObject> => {
  const valueSchema: z.ZodType<PlainJsonValue> = z.lazy(() =>
    z.union([
      z.null(),
      z.boolean(),
      z.number(),
      z.string(),
      z.array(valueSchema),
      objectSchema,
    ]),
  );
  const objectSchema: z.ZodType<PlainJsonObject> = plainRecordSchema(
    z.string(),
    valueSchema,
    invalidObjectIssue,
  );
  return objectSchema;
};

export const PlainJsonObjectSchema: z.ZodType<PlainJsonObject> =
  createPlainJsonObjectSchema();

const pointerKey = (key: string): string =>
  key.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * Deeply validates that a value consists exclusively of finite JSON primitives,
 * dense plain arrays, and prototype-safe plain objects without cycles or
 * enumerable symbol properties.
 */
export const assertPlainJson = (
  value: unknown,
  path: string,
  onInvalid: (message: string) => never,
  ancestors = new Set<object>(),
): void => {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return;
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    ancestors.has(value) ||
    (!Array.isArray(value) && !isPlainObject(value)) ||
    Object.getOwnPropertySymbols(value).some((key) =>
      Object.prototype.propertyIsEnumerable.call(value, key),
    )
  ) {
    onInvalid(
      `Document field '${path}' must contain finite JSON values without cycles or custom objects`,
    );
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) {
      onInvalid(
        `Document array '${path}' must be dense and contain only indexed values`,
      );
    }
    for (let index = 0; index < value.length; index++) {
      assertPlainJson(value[index], `${path}/${index}`, onInvalid, ancestors);
    }
  } else {
    for (const [key, entry] of Object.entries(value)) {
      assertPlainJson(
        entry,
        `${path}/${pointerKey(key)}`,
        onInvalid,
        ancestors,
      );
    }
  }
  ancestors.delete(value);
};
