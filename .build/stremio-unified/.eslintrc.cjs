/** @type {import('eslint').Linter.Config} */
module.exports = {
  root: true,
  env: {
    node: true,
    es2022: true
  },
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module'
  },
  extends: ['eslint:recommended'],
  rules: {
    // Los errores de variables no usadas suelen ser bugs reales (imports muertos,
    // parámetros olvidados). Permitimos el prefijo `_` para descartes explícitos.
    'no-unused-vars': ['error', {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrors: 'none'
    }],
    'no-console': 'off',
    'no-empty': ['error', { allowEmptyCatch: true }],
    eqeqeq: ['error', 'smart'],
    'prefer-const': 'error',
    'no-var': 'error'
  },
  overrides: [
    {
      files: ['tests/**/*.js'],
      env: { jest: true }
    }
  ]
};
