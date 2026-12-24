import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { aliceApiPlugin } from './server/aliceApi.ts';

export default defineConfig({
	plugins: [react(), tailwindcss(), aliceApiPlugin()],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, './src'),
		},
	},
	server: {
		host: '127.0.0.1',
		port: 5173,
	},
	build: {
		rollupOptions: {
			output: {
				manualChunks: {
					react: ['react', 'react-dom'],
					'base-ui': ['@base-ui/react'],
					markdown: ['react-markdown', 'remark-gfm'],
					highlight: ['highlight.js'],
					yaml: ['yaml'],
				},
			},
		},
	},
});
