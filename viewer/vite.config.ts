import path from 'node:path';
import { sharedUiChunk } from '@alice/shared/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { aliceApiPlugin } from '../src/server/api.ts';

export default defineConfig({
	plugins: [react(), tailwindcss(), aliceApiPlugin()],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, './src'),
		},
	},
	build: {
		rollupOptions: { output: { manualChunks: sharedUiChunk } },
	},
	server: {
		host: '127.0.0.1',
		port: 5173,
		open: process.env.ALICE_NO_OPEN !== '1',
	},
});
