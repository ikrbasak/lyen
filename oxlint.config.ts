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
    'vitest/consistent-test-it': ['error', { fn: 'test', withinDescribe: 'test' }],
    'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
    'one-var': ['error', 'never'],
    'no-void': ['error', { allowAsStatement: true }],
    'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
    'sort-imports': ['error', { ignoreDeclarationSort: true }],
    'capitalized-comments': ['error', 'always', { ignoreConsecutiveComments: true }],
    // Zod and Valibot are written as `z` and `v` in their own docs.
    'id-length': ['error', { exceptions: ['v', 'z'] }],
    'import/no-namespace': ['error', { ignore: ['valibot'] }],
    'typescript/explicit-member-accessibility': ['error', { accessibility: 'no-public' }],

    // Contradicts a rule that is on, or another part of the setup.
    // `import/no-default-export` is on.
    'import/no-named-export': 'off',
    // `import/no-default-export` is on.
    'import/prefer-default-export': 'off',
    // `vitest/prefer-importing-vitest-globals` is on.
    'vitest/no-importing-vitest-globals': 'off',
    // `typescript/promise-function-async` is on.
    'require-await': 'off',
    // `typescript/promise-function-async` is on.
    'typescript/require-await': 'off',

    // Contradicts the house style in `lyen-style`.
    // The reference `Tool` shape has a `run` method.
    'typescript/method-signature-style': 'off',
    // Shapes are interfaces, `Deps` is a type.
    'typescript/consistent-type-definitions': 'off',
    // Exports sit next to their TSDoc.
    'import/exports-last': 'off',
    // Exports sit next to their TSDoc.
    'import/group-exports': 'off',
    // Tools read in the order id, input, needs, run.
    'sort-keys': 'off',

    // Bans a language feature that this ESNext codebase is meant to use.
    'oxc/no-async-await': 'off',
    'oxc/no-optional-chaining': 'off',
    'oxc/no-rest-spread-properties': 'off',
    'no-ternary': 'off',

    // TypeScript already states the type.
    'jsdoc/require-returns-type': 'off',
    // Cannot be met with types from libraries, or repeats a Vitest default.
    'typescript/prefer-readonly-parameter-types': 'off',
    'vitest/prefer-expect-assertions': 'off',
    'vitest/require-test-timeout': 'off',
  },
  overrides: [
    {
      files: ['**/*.config.ts'],
      rules: { 'import/no-default-export': 'off' },
    },
    {
      files: ['**/test/**'],
      rules: {
        'max-lines-per-function': 'off',
        'no-magic-numbers': 'off',
        'unicorn/max-nested-calls': 'off',
      },
    },
    {
      // A line under `@ts-expect-error` has an error type on purpose.
      files: ['**/*.test-d.ts'],
      rules: { 'typescript/no-unsafe-return': 'off' },
    },
    {
      // Programs that run on Node and print, unlike the packages.
      files: ['examples/**', 'scripts/**'],
      rules: {
        'import/no-nodejs-modules': 'off',
        'no-console': 'off',
        'node/no-sync': 'off',
        'node/no-top-level-await': 'off',
        'vitest/require-hook': 'off',
      },
    },
  ],
});
