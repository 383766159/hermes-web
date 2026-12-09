import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { hermesProxyPlugin } from './vite-plugin-hermes-proxy';
import { webviewCompatPlugin } from './vite-plugin-webview-compat';

const isWebViewCompat = process.env.VITE_WEBVIEW_COMPAT === '1';

export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE_PATH || (command === 'build' ? '/new/' : '/'),
  plugins: [
    react(),
    tailwindcss(),
    hermesProxyPlugin(),
    ...(isWebViewCompat ? [webviewCompatPlugin()] : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      '@tanstack/react-query',
      '@tanstack/react-virtual',
      'zustand',
      'motion/react',
      '@dnd-kit/core',
      'recharts',
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  build: {
    target: isWebViewCompat ? 'chrome90' : 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', '@tanstack/react-virtual', 'zustand'],
          'vendor-motion': ['motion', 'lucide-react', 'sonner'],
          'vendor-markdown': ['react-markdown', 'remark-gfm', 'remark-math', 'rehype-katex', 'rehype-highlight', 'highlight.js', 'katex'],
          'vendor-charts': ['recharts'],
          'vendor-dnd': ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
        },
      },
    },
  },
}));
