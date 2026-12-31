import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import { ValidationError } from '#src/run/error';

/**
 * A schema that validates a value and describes it to a model. Zod and ArkType
 * schemas fit as they are.
 *
 * @example
 * ```ts
 * const input: Schema = z.object({ id: z.string() });
 * ```
 */
export type Schema<TInput = unknown, TOutput = TInput> = {
  readonly '~standard': StandardSchemaV1.Props<TInput, TOutput> &
    StandardJSONSchemaV1.Props<TInput, TOutput>;
};

/** The type a schema accepts. */
export type In<TSchema extends Schema> = StandardSchemaV1.InferInput<TSchema>;

/** The type a schema returns. */
export type Out<TSchema extends Schema> = StandardSchemaV1.InferOutput<TSchema>;

export async function parse<TSchema extends Schema>(
  schema: TSchema,
  value: unknown,
  tool: string,
): Promise<Out<TSchema>> {
  const res = await schema['~standard'].validate(value);
  if (res.issues) {
    throw new ValidationError(tool, res.issues);
  }
  return res.value;
}

type Shape = Readonly<Record<string, unknown>>;

const shapes = new WeakMap<Schema, Shape>();

// A schema never changes, and describing one takes longer than the rest of a short run.
export function json(schema: Schema): Shape {
  const shape = shapes.get(schema) ?? schema['~standard'].jsonSchema.input({ target: 'draft-07' });
  shapes.set(schema, shape);
  return shape;
}
