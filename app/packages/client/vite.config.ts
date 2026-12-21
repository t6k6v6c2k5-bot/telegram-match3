import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { cssVariables } from './src/core/tokens';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

/** Переменные CSS из design/tokens.json попадают в страницу до первого кадра. */
function tokens(): Plugin {
  return {
    name: 'storm-tokens',
    transformIndexHtml(html) {
      return html.replace('<!--tokens-->', '<style>' + cssVariables() + '</style>');
    },
  };
}

export default defineConfig({
  root: here('.'),
  base: '/next/',
  publicDir: false,
  plugins: [tokens()],
  server: { fs: { allow: [here('../../..')] }, host: true },
  build: {
    outDir: here('../../../public/next'),
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/shell-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
