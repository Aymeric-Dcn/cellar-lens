import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** js-aruco2 exports through a bare top-level `this`, which bundlers cannot see. */
function arucoAsModule(): Plugin {
  return {
    name: "aruco-as-module",
    enforce: "pre",
    transform(code, id) {
      if (!/js-aruco2\/src\/(aruco|cv)\.js/.test(id)) return;
      return {
        code: code
          .replace(/^var CV = this\.CV \|\| require\('\.\/cv'\)\.CV;/m, 'import { CV } from "./cv.js";')
          .replace(/^this\.(AR|CV) = \1;/m, "export { $1 };"),
        map: null,
      };
    },
  };
}

/** Writes the name of every file of the app in its page, so that the service worker can keep them all. */
function listAssets(): Plugin {
  return {
    name: "list-assets",
    transformIndexHtml: {
      order: "post",
      handler: (_html, { bundle }) =>
        bundle ? [{ tag: "meta", attrs: { name: "assets", content: Object.keys(bundle).filter((f) => f.startsWith("assets/")).map((f) => `/${f}`).join(" ") } }] : [],
    },
  };
}

export default defineConfig({
  plugins: [arucoAsModule(), react(), listAssets()],
  optimizeDeps: { exclude: ["js-aruco2"] },
  server: { proxy: { "/api": "http://localhost:8000" } },
  build: { chunkSizeWarningLimit: 900 },
});
