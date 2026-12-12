import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lanQrPlugin } from './vite-plugin-lan-qr';
var __dirname = path.dirname(fileURLToPath(import.meta.url));
function readRootVersion() {
    try {
        var pkgPath = path.resolve(__dirname, '../../package.json');
        var pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
    }
    catch (_a) {
        return '0.0.0';
    }
}
var rootVersion = readRootVersion();
export default defineConfig({
    define: {
        'import.meta.env.VITE_APP_VERSION': JSON.stringify(rootVersion),
    },
    plugins: [react(), lanQrPlugin()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
            /** Bundle shared from TS source so Vite gets proper ESM named exports (dist is CJS). */
            '@treadmill-challenge/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
        },
    },
    server: {
        /** Listen on all interfaces so the app is reachable at http://<local-ip>:5173 on the LAN. */
        host: true,
        port: Number(process.env.FRONTEND_PORT) || 5173,
        strictPort: true,
        proxy: {
            '/api': {
                target: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
                changeOrigin: true,
            },
            /** 1K Knockout operator console and its public running order (served by the backend). */
            '/knockout': {
                target: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
                changeOrigin: true,
            },
        },
    },
});
