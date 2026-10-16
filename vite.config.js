import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react()],
	base: "./",
	build: {
		outDir: "dist",
		emptyOutDir: true,
		target: "chrome110",
		rollupOptions: {
			output: {
				// MV3 pages load fine with hashed names, but stable names keep the
				// unpacked folder readable while reloading the extension by hand.
				entryFileNames: "assets/[name].js",
				chunkFileNames: "assets/[name].js",
				assetFileNames: "assets/[name].[ext]",
			},
		},
	},
});
