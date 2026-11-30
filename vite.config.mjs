import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

/**
 * Relative path from `public/scripts/extensions/third-party/ST-Card-Workbench/dist/`
 * back to SillyTavern's `public/` root. Hardcoded rather than derived from local
 * checkout path so builds remain 100% deterministic across machines.
 */
const SILLYTAVERN_PUBLIC_RELATIVE = '../../../../../';

const HOST_EXTERNALS = {
  jquery: '$',
  toastr: 'toastr',
};

export default defineConfig(({ mode }) => ({
  define: {
    __CW_VERSION__: JSON.stringify(String(pkg.version ?? '0.1.0')),
    'process.env.NODE_ENV': JSON.stringify(mode === 'production' ? 'production' : 'development'),
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },

  plugins: [
    vue(),
    {
      name: 'sillytavern-external-resolver',
      enforce: 'pre',
      resolveId(id) {
        if (id.startsWith('@sillytavern/')) {
          const stripped = id.slice('@sillytavern/').replace(/\.js$/, '');
          return {
            id: `${SILLYTAVERN_PUBLIC_RELATIVE}${stripped}.js`,
            external: true,
          };
        }
        if (id in HOST_EXTERNALS) {
          return { id, external: true };
        }
        return null;
      },
    },
  ],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },

  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: mode === 'production' ? false : 'inline',
    minify: mode === 'production',
    target: 'es2022',
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, 'src/index.ts'),
      },
      external: (id) => id in HOST_EXTERNALS || id.startsWith(SILLYTAVERN_PUBLIC_RELATIVE),
      output: {
        format: 'es',
        entryFileNames: 'index.js',
        chunkFileNames: '[name].chunk.js',
        assetFileNames: (assetInfo) => {
          const names = assetInfo.names ?? (assetInfo.name ? [assetInfo.name] : []);
          if (names.some((name) => name.endsWith('.css'))) {
            return 'index.css';
          }
          return '[name][extname]';
        },
        globals: HOST_EXTERNALS,
        inlineDynamicImports: true,
      },
    },
  },
}));
