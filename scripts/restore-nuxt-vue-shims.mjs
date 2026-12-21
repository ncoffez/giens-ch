import { cpSync, existsSync, mkdirSync, readdirSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

/**
 * Copies Nuxt's synthetic Vue CJS shims back into node_modules.
 *
 * prepare-functions.mjs copies this file to .output/server/vendor/ and points
 * the function package's postinstall at it. Cloud Build deletes node_modules
 * and runs npm install; postinstall then puts the shims back so
 * chunks/_/vue-cjs.mjs can import them. The shim tree lives outside
 * node_modules, so the buildpack does not delete it.
 */
const here = dirname(fileURLToPath(import.meta.url));
const shimsRoot = join(here, "nuxt-vue-shims");
const modulesRoot = join(here, "..", "node_modules");

if (!existsSync(shimsRoot)) {
	console.log("[shims] No Nuxt Vue shims to restore.");
} else {
	mkdirSync(modulesRoot, { recursive: true });

	for (const entry of readdirSync(shimsRoot)) {
		if (entry.startsWith(".")) continue;
		const abs = join(shimsRoot, entry);

		if (entry.startsWith("@")) {
			for (const scoped of readdirSync(abs)) {
				const name = `${entry}/${scoped}`;
				cpSync(join(abs, scoped), join(modulesRoot, entry, scoped), { recursive: true });
				console.log(`[shims] Restored ${name}`);
			}
			continue;
		}

		cpSync(abs, join(modulesRoot, entry), { recursive: true });
		console.log(`[shims] Restored ${entry}`);
	}
}
