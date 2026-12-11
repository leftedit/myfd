import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  // Relative asset URLs so the build works from any sub-path (e.g. GitHub Pages /myfd/).
  base: './',
  build: {
    rollupOptions: {
      input: {
        game: resolve(__dirname, 'index.html'),
        editor: resolve(__dirname, 'editor.html'),
      },
    },
  },
});
