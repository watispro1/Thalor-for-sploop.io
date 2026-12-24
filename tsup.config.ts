import { defineConfig } from "tsup";

const USERSCRIPT_BANNER = `// ==UserScript==
// @name         Thalor [Sploop.io]
// @namespace    https://github.com/watispro1/Thalor-for-sploop.io
// @version      2.10.1
// @description  Thalor — Modular Sploop.io utility, combat & modder-debug client powered by sploop.io-api v2
// @author       watispro1
// @match        *://sploop.io/*
// @icon         https://sploop.io/img/ui/favicon.png
// @run-at       document-start
// @grant        none
// @license      MIT
// @downloadURL  https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// @updateURL    https://raw.githubusercontent.com/watispro1/Thalor-for-sploop.io/main/thalor.user.js
// ==/UserScript==
`;

export default defineConfig({
  entry: { thalor: "src/index.ts" },
  outDir: ".",
  format: ["iife"],
  target: "es2022",
  platform: "browser",
  splitting: false,
  sourcemap: false,
  clean: false,
  minify: false,
  noExternal: ["sploop.io-api"],
  outExtension: () => ({ js: ".user.js" }),
  banner: {
    js: USERSCRIPT_BANNER,
  },
});
