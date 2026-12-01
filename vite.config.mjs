import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig, transformWithEsbuild } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

const HOST_EXTERNALS = {
  jquery: '$',
  toastr: 'toastr',
};

export default defineConfig(({ mode }) => {
  const isProd = mode === 'production';

  return {
    base: './',

    define: {
      __CW_VERSION__: JSON.stringify(String(pkg.version ?? '0.1.0')),
      'process.env.NODE_ENV': JSON.stringify(isProd ? 'production' : 'development'),
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },

    plugins: [
      vue(),
      // Vite's ES library mode avoids injecting __vitePreload / modulepreload helpers,
      // but forces minifyWhitespace=false. Apply full esbuild minification in prod so
      // both the thin shell entry and async body chunk are compact and deterministic.
      isProd && {
        name: 'st-cw-full-es-minify',
        enforce: 'post',
        async generateBundle(_options, bundle) {
          for (const item of Object.values(bundle)) {
            if (item.type !== 'chunk') continue;
            const res = await transformWithEsbuild(item.code, item.fileName, {
              minify: true,
              target: 'es2022',
              legalComments: 'none',
            });
            item.code = res.code;
          }
        },
      },
    ].filter(Boolean),

    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },

    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
      css: true,
    },

    build: {
      outDir: 'dist',
      emptyOutDir: true,
      cssCodeSplit: false,
      cssMinify: isProd,
      modulePreload: false,
      sourcemap: isProd ? false : 'inline',
      minify: false,
      target: 'es2022',
      lib: {
        entry: path.resolve(__dirname, 'src/index.ts'),
        formats: ['es'],
        fileName: () => 'index.js',
      },
      rollupOptions: {
        preserveEntrySignatures: false,
        external: (id) => id in HOST_EXTERNALS,
        output: {
          format: 'es',
          entryFileNames: 'index.js',
          chunkFileNames: '[name].chunk.js',
          assetFileNames: '[name][extname]',
          globals: HOST_EXTERNALS,
        },
      },
    },
  };
});
