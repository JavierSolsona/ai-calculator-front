// Runs on staged files from the pre-commit hook (.husky/pre-commit).
export default {
  '*.{ts,tsx,js}': ['eslint --fix --max-warnings=0', 'prettier --write'],
  '*.{json,md,css,html,yml,yaml}': 'prettier --write',
}
