import path from 'node:path';
import { sharedUiChunk } from '@alice/shared/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, './src'),
		},
	},
	build: {
		outDir: 'dist',
		rollupOptions: {
			output: {
				// Keep React out of the lazy 3D bundle so replays never load WebGL.
				manualChunks(id) {
					if (id.endsWith('/three.core.js')) return 'three-core';
					if (id.includes('/node_modules/three/')) return 'three';
					if (id.includes('/node_modules/framer-motion/')) return 'motion';
					return sharedUiChunk(id);
				},
			},
		},
	},
	server: {
		host: '127.0.0.1',
		port: 5174,
		open: process.env.ALICE_NO_OPEN !== '1',
	},
});
