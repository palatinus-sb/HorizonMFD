import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// typescript-eslint can't use TypeScript 7 yet, so "typescript" in package.json is Microsoft's
// TypeScript 6 package for tools like it, and `tsc` comes from "@typescript/native" (7).
export default defineConfig(globalIgnores(["dist/", "server/", "docs/"]), {
  // Phones that only show layouts don't download the editor: only App.tsx loads it, with import(), when it's opened.
  files: ["web/src/**/*.{ts,tsx}"],
  ignores: ["web/src/editor/**"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [{ regex: "/editor(/|$)", message: "Phones would download the editor with this. Move what's shared to layout/, widgets/ or components/." }] }],
  },
}, {
  files: ["web/src/**/*.{ts,tsx}"],
  extends: [tseslint.configs.recommended, reactHooks.configs.flat["recommended-latest"]],
  languageOptions: { parserOptions: { project: "./web/tsconfig.json", tsconfigRootDir: import.meta.dirname } },
  linterOptions: { reportUnusedDisableDirectives: "error" },
  rules: {
    // Effects may not depend on something only the React Compiler keeps the same between renders:
    // without the compiler they would run on every render. useEffectEvent is the way out.
    "react-hooks/exhaustive-deps": "error",
    // It flags every page that loads its data when it opens, though the state is only set once the answer is there.
    "react-hooks/set-state-in-effect": "off",
    "@typescript-eslint/no-floating-promises": "error",
    // An async function as an event handler is fine: ours handle their own errors.
    "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
    "@typescript-eslint/await-thenable": "error",
    "@typescript-eslint/no-unnecessary-type-assertion": "error",
    "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
  },
});
