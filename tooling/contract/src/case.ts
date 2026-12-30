/** Something that every adapter of one kind must do. */
export type Case<TService> = {
  readonly name: string;
  /** Uses a new, empty service, and returns what it saw. */
  readonly run: (service: TService) => Promise<unknown>;
  readonly expected: unknown;
};
