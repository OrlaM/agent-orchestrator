import { defineConfig } from "vite";


// Forge's VitePlugin handles the rest of the preload build configuration.
// Release builds add hidden source maps and Sentry debug IDs, as for main.
export default defineConfig({
	build: {
	},
});
