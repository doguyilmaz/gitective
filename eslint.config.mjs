import tseslint from "typescript-eslint";

export default tseslint.config(
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      eqeqeq: ["error", "smart"],
      "no-console": "error",
    },
  },
  {
    files: ["src/core/**/*.ts", "src/git/**/*.ts", "src/cli/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "vscode", message: "Keep shared code independent of the extension host." },
          ],
          patterns: [
            {
              regex: "^\\.\\./(?!core/|git/|\\.\\./package\\.json$)",
              message: "Only import shared modules here.",
            },
          ],
        },
      ],
    },
  },
  {
    ignores: ["dist/", "out-test/", "node_modules/", "*.mjs", "test-vscode/", ".vscode-test/"],
  },
);
