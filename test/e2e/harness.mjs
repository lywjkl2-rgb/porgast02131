import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const SCRIPT = fileURLToPath(new URL("../../dist/pokerogue-assistant.user.js", import.meta.url));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".svg": "image/svg+xml" };

export const DEVICES = {
  phone: devices["Pixel 7"],
  landscape: devices["Pixel 7 landscape"],
  // 키보드를 붙인 안드로이드 태블릿의 크롬 창
  tablet: { viewport: { width: 1280, height: 660 }, deviceScaleFactor: 1.5, hasTouch: true, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" },
  desktop: { viewport: { width: 1920, height: 970 } },
  // PC에서 좁게 줄인 창
  window: { viewport: { width: 720, height: 860 } },
};

/** 포켓로그 프로덕션 빌드(dist)를 띄우고 유저스크립트를 document-start에 주입한다. */
export async function launch(dist, { device = "phone", bookmarklet = false } = {}) {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
    const file = join(dist, path === "/" ? "index.html" : path);
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...DEVICES[device], locale: "ko-KR", serviceWorkers: "block" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => m.text().includes("[어시스턴트]") && errors.push(m.text()));
  // 테스트가 게임 상태를 조작·대조하기 위한 별도 훅 (어시스턴트와 다른 속성을 쓴다)
  await page.addInitScript(() => {
    Object.defineProperty(Object.prototype, "pendingDestroy", {
      configurable: true,
      set(value) {
        Object.defineProperty(this, "pendingDestroy", { value, writable: true, configurable: true, enumerable: true });
        if (this.config?.sceneConfig) {
          delete Object.prototype.pendingDestroy;
          window.__game = this;
          Object.defineProperty(window, "__scene", { get: () => this.scene.getScene("battle") });
        }
      },
    });
  });
  const script = readFileSync(SCRIPT, "utf8");
  if (!bookmarklet) await page.addInitScript(script);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  return { page, errors, inject: () => page.evaluate(script), close: async () => { await browser.close(); server.close(); } };
}
