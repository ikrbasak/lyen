import { defineConfig } from 'oxlint';

export default defineConfig({
  plugins: ['typescript', 'unicorn', 'oxc', 'import', 'vitest', 'node', 'promise', 'jsdoc'],
  options: { typeAware: true, denyWarnings: true, reportUnusedDisableDirectives: 'error' },
  // Every category is on. A rule is off only for a reason given below.
  categories: {
    correctness: 'error',
    suspicious: 'error',
    pedantic: 'error',
    perf: 'error',
    style: 'error',
    restriction: 'error',
  },
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { regex: String.raw`^\.{1,2}/`, message: 'Use an absolute import, such as #src/tool.' },
        ],
      },
    ],
    'vitest/require-top-level-describe': ['error', { maxNumberOfTopLevelDescribes: 1 }],
    'vitest/max-expects': ['error', { max: 10 }],
    'vitest/consistent-test-it': ['error', { fn: 'test', withinDescribe: 'test' }],
    'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
    'max-lines-per-function': ['error', 80],
    'one-var': ['error', 'never'],
    'no-void': ['error', { allowAsStatement: true }],
    'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
    'sort-imports': ['error', { ignoreDeclarationSort: true }],
    'capitalized-comments': ['error', 'always', { ignoreConsecutiveComments: true }],
    // Zod is written as `z` in its own docs.
    'id-length': ['error', { exceptions: ['z'] }],
    'no-magic-numbers': ['error', { ignore: [-1, 0, 1] }],
    'max-classes-per-file': ['error', 10],
    // Type imports are erased, so they couple nothing at run time.
    'import/max-dependencies': ['error', { max: 10, ignoreTypeImports: true }],
    'max-params': ['error', 4],
    'typescript/consistent-type-definitions': ['error', 'type'],
    'max-statements': ['error', 20],
    'typescript/explicit-member-accessibility': ['error', { accessibility: 'no-public' }],

    // Contradicts a rule that is on, or another part of the setup.
    // `import/no-default-export` is on.
    'import/no-named-export': 'off',
    // `import/no-default-export` is on.
    'import/prefer-default-export': 'off',
    // `vitest/prefer-importing-vitest-globals` is on.
    'vitest/no-importing-vitest-globals': 'off',
    // `vitest/prefer-called-times` is on.
    'vitest/prefer-called-once': 'off',
    // `typescript/promise-function-async` is on.
    'require-await': 'off',
    // `typescript/promise-function-async` is on.
    'typescript/require-await': 'off',

    // `typescript/strict-boolean-expressions` asks for explicit comparisons.
    'no-undefined': 'off',

    // `Record<never, never>` is the honest type for an agent without tools.
    'typescript/no-generated-empty-object-type': 'off',

    // Contradicts the house style in `lyen-style`.
    // The reference `Tool` shape has a `run` method.
    'typescript/method-signature-style': 'off',
    // Exports sit next to the TSDoc.
    'import/exports-last': 'off',
    // Exports sit next to the TSDoc.
    'import/group-exports': 'off',
    // Tools read in the order id, input, needs, run.
    'sort-keys': 'off',

    // Bans a language feature that this ESNext codebase is meant to use.
    'oxc/no-async-await': 'off',
    'oxc/no-optional-chaining': 'off',
    'oxc/no-rest-spread-properties': 'off',
    'no-ternary': 'off',

    // Agents, workflows and retries run the steps in order.
    'no-await-in-loop': 'off',

    // TypeScript already states the type.
    'jsdoc/require-returns-type': 'off',
    'jsdoc/require-param-type': 'off',
    // Cannot be met with types from libraries, or repeats a Vitest default.
    'typescript/prefer-readonly-parameter-types': 'off',
    'vitest/prefer-expect-assertions': 'off',
    'vitest/require-test-timeout': 'off',
  },
  overrides: [
    {
      files: ['**/*.config.ts'],
      rules: { 'import/no-default-export': 'off', 'no-magic-numbers': 'off' },
    },
    {
      files: ['**/test/**'],
      rules: {
        'import/no-nodejs-modules': 'off',
        'max-lines-per-function': 'off',
        'no-magic-numbers': 'off',
        'unicorn/max-nested-calls': 'off',
      },
    },
    {
      // Test cases that are shared by several packages, and servers for tests.
      files: ['tooling/{contract,providers}/**'],
      rules: {
        'import/no-nodejs-modules': 'off',
        'no-magic-numbers': 'off',
        'typescript/explicit-function-return-type': 'off',
        // A store has to keep null, and providers send it.
        'unicorn/no-null': 'off',
      },
    },
    {
      // These use what Node itself offers instead of a dependency.
      files: [
        'packages/{a2a,acp,browser,chat,evals,files,mcp,postgres,rag,sandbox,skills,sqlite,voice}/**',
        // The global `crypto` has no `randomUUIDv7`.
        'packages/core/src/run/id.ts',
      ],
      rules: { 'import/no-nodejs-modules': 'off' },
    },
    {
      // A line under `@ts-expect-error` has an error type on purpose.
      files: ['**/*.test-d.ts'],
      rules: { 'typescript/no-unsafe-return': 'off' },
    },
    {
      // Programs that run on Node and print, unlike the packages.
      files: ['examples/**', 'scripts/**', 'site/**', 'tooling/scenarios/**'],
      rules: {
        'import/no-nodejs-modules': 'off',
        'no-console': 'off',
        'node/no-sync': 'off',
        'node/no-top-level-await': 'off',
        'vitest/require-hook': 'off',
      },
    },
    {
      // Components of Astro have names like types, and no exports that say that they are modules. An
      // import in their scripts is there for what it does.
      files: ['**/*.astro'],
      rules: {
        'unicorn/filename-case': 'off',
        'import/unambiguous': 'off',
        'import/no-unassigned-import': 'off',
      },
    },
    {
      // Takes the `find` of a search, whose second argument has options, for that of an array.
      files: ['examples/**'],
      rules: { 'unicorn/no-array-method-this-argument': 'off' },
    },
  ],
});
