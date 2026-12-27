import { readFileSync } from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const RAW = "https://raw.githubusercontent.com/lywjkl2-rgb/porgast02131/main/dist/pokerogue-assistant.user.js";

// `@grant none` + `@inject-into page`: 게임 객체에 접근하려면 페이지 컨텍스트에서 실행되어야 한다.
// `@run-at document-start`: 게임이 생성되기 전에 훅을 걸어야 한다.
const banner = `// ==UserScript==
// @name         포켓로그 어시스턴트
// @namespace    https://github.com/lywjkl2-rgb/porgast02131
// @version      ${version}
// @description  상점 추천, 공략, 융합 조합, 플레이 기록과 피드백을 보여주는 오버레이
// @match        https://pokerogue.net/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @noframes
// @downloadURL  ${RAW}
// @updateURL    ${RAW}
// ==/UserScript==
`;

await build({
  entryPoints: ["src/main.js"],
  outfile: "dist/pokerogue-assistant.user.js",
  bundle: true,
  format: "iife",
  target: "es2020",
  charset: "utf8",
  loader: { ".css": "text" },
  banner: { js: banner },
});
