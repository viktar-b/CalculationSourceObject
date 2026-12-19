import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiOrigin = process.env.CSO_API_ORIGIN?.trim();
if (apiOrigin) {
  new URL(apiOrigin);
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'cso-api-origin-guard',
      configureServer(server) {
        server.middlewares.use('/api', (request, response, next) => {
          const address = server.httpServer?.address();
          const expected =
            address && typeof address === 'object'
              ? new URL(`http://127.0.0.1:${address.port}`)
              : undefined;
          if (
            !expected ||
            request.headers.host !== expected.host ||
            (request.headers.origin !== undefined &&
              request.headers.origin !== expected.origin)
          ) {
            response.writeHead(403, {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            });
            response.end(
              JSON.stringify({
                error: 'Only same-origin localhost requests are accepted',
              }),
            );
            return;
          }
          next();
        });
      },
    },
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    host: '127.0.0.1',
    cors: false,
    ...(apiOrigin
      ? {
          proxy: {
            '/api': {
              target: apiOrigin,
              changeOrigin: true,
              configure(proxy) {
                proxy.on('proxyReq', (request) => {
                  request.removeHeader('origin');
                });
              },
            },
          },
        }
      : {}),
  },
});
