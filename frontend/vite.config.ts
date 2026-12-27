import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const { API_PROXY_TARGET } = loadEnv(mode, process.cwd(), "API_PROXY_");
  const proxy = { "/api": API_PROXY_TARGET || "http://127.0.0.1:4000" };
  return {
    build: { rollupOptions: { output: { manualChunks: { maps: ["leaflet", "react-leaflet"] } } } },
    server: { proxy }, preview: { proxy } };
});
