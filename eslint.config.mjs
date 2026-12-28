import js from "@eslint/js";
import globals from "globals";

export default [
    js.configs.recommended,
    {
        files: ["js/*.js"],
        languageOptions: { sourceType: "script", globals: globals.browser },
        rules: { "no-implicit-globals": ["error", { lexicalBindings: false }] },
    },
    {
        files: ["js/webworker.js"],
        languageOptions: { globals: globals.worker },
    },
    {
        files: ["tests/*.mjs"],
        languageOptions: { globals: { ...globals.node, ...globals.browser } },
    },
    {
        rules: {
            "eqeqeq": "error",
            "no-var": "error",
            "prefer-const": "error",
            "max-len": ["error", { code: 100 }],
            "semi": ["error", "always"],
        },
    },
];
