import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Движок: только целые числа, никакого времени и случайности извне (ТЗ 8.1, 8.2).
const engineDeterminism = [
  { selector: "Literal[raw=/^[0-9_]*\\.[0-9]/]", message: 'Дробные числа в движке запрещены.' },
  { selector: "Literal[raw=/^[0-9._]+[eE]-/]", message: 'Дробные числа в движке запрещены.' },
  { selector: "BinaryExpression[operator='/']", message: 'Деление в движке запрещено (даёт дроби).' },
  { selector: "AssignmentExpression[operator='/=']", message: 'Деление в движке запрещено (даёт дроби).' },
  { selector: "BinaryExpression[operator='**']", message: 'Возведение в степень в движке запрещено.' },
  {
    selector: "MemberExpression[object.name='Math']:not([property.name=/^(imul|min|max|abs)$/])",
    message: 'Из Math в движке разрешены только imul, min, max, abs.',
  },
  { selector: "CallExpression[callee.name=/^(parseFloat|Number)$/]", message: 'Разбор дробей в движке запрещён.' },
  { selector: "NewExpression[callee.name='Date']", message: 'Время в движке запрещено.' },
];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'reports/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['packages/engine/src/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...engineDeterminism],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'Время в движке запрещено.' },
        { name: 'performance', message: 'Время в движке запрещено.' },
        { name: 'setTimeout', message: 'Время в движке запрещено.' },
        { name: 'setInterval', message: 'Время в движке запрещено.' },
        { name: 'crypto', message: 'Внешняя случайность в движке запрещена.' },
        { name: 'parseFloat', message: 'Дроби в движке запрещены.' },
      ],
      'no-restricted-imports': ['error', { patterns: [{ regex: '^[^.]', message: 'Движок ни от чего не зависит.' }, { regex: '^\\.\\./', message: 'Движок не выходит за свой каталог.' }] }],
    },
  },
  {
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@storm/tools', '@storm/client', '@storm/server'], message: 'shared зависит только от engine.' }] }],
    },
  },
);
