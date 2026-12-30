import type { StandardSchemaV1 } from "@standard-schema/spec";

/**
 * Thrown when the input for a tool does not match its schema. The tool's `run`
 * has not been called. `tool` is the tool's id and `issues` are the problems
 * the schema reported.
 *
 * @example
 * ```ts
 * try {
 *   await app.run("user", input);
 * } catch (error) {
 *   if (error instanceof ValidationError) console.error(error.issues);
 * }
 * ```
 */
export class ValidationError extends Error {
  override readonly name = "ValidationError";
  readonly tool: string;
  readonly issues: readonly StandardSchemaV1.Issue[];

  constructor(tool: string, issues: readonly StandardSchemaV1.Issue[]) {
    super(`Invalid input for tool "${tool}": ${issues.map((issue) => issue.message).join("; ")}`);
    this.tool = tool;
    this.issues = issues;
  }
}
