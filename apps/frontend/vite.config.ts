import { defineConfig } from "vite";
import solidPlugin from "vite-plugin-solid";

export default defineConfig({
    plugins: [solidPlugin()],
    define: {
        APP_VERSION: JSON.stringify(process.env.npm_package_version),
    },
    server: {
        port: 3000,
        // lolalytics build pages, which the desktop app fetches itself; this
        // lets the builds view work in the browser during development
        proxy: {
            "/lolalytics": {
                target: "https://lolalytics.com",
                changeOrigin: true,
                rewrite: (path) => path.replace(/^\/lolalytics/, ""),
                headers: { "User-Agent": "DraftGap (personal draft analyzer)" },
            },
        },
        watch: {
            ignored: ['**/src-tauri/target/**'],
        },
    },
    build: {
        target: "esnext",
    },
});
