import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

const root = process.cwd();
const outputDir = join(root, ".output/server");
const targetModules = join(outputDir, "node_modules");
const packageJsonPath = join(outputDir, "package.json");
const shimsRoot = join(outputDir, "vendor", "nuxt-vue-shims");
const VUE_SHIM_MARKER = "Symbol.for('nuxt.vue')";
const RESTORE_SCRIPT = "node vendor/restore-nuxt-vue-shims.mjs";

// Clean up package.json to remove platform-specific sharp dependencies.
// Cloud Build installs sharp for the runtime OS; a linux binary traced on the
// CI runner must not be pinned into the function package.json.
if (existsSync(packageJsonPath)) {
	console.log("Cleaning up .output/server/package.json...");
	const pkg = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
	if (pkg.dependencies) {
		let changed = false;
		for (const dep of Object.keys(pkg.dependencies)) {
			if (dep.startsWith("@img/sharp-")) {
				console.log(`Removing platform-specific dependency: ${dep}`);
				delete pkg.dependencies[dep];
				changed = true;
			}
		}
		if (changed) {
			writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + "\n");
			console.log("Updated package.json.");
		}
	}
}

// Ensure node_modules exists in .output/server
if (!existsSync(targetModules)) {
	mkdirSync(targetModules, { recursive: true });
}

const modulesToCopy = ["firebase-functions", "firebase-admin"];

for (const mod of modulesToCopy) {
	const source = join(root, "node_modules", mod);
	const destination = join(targetModules, mod);

	if (existsSync(source)) {
		console.log(`Copying ${mod} to ${destination}...`);
		cpSync(source, destination, { recursive: true });
	} else {
		console.error(`Source module not found: ${source}`);
		process.exit(1);
	}
}

// Nuxt 4.7.1 emits chunks/_/vue-cjs.mjs, which imports a synthetic Vue layout
// (vue/server-renderer.mjs, @vue/runtime-core/index.mjs, ...). Nitro traces
// those files into node_modules but does not list vue or @vue/* in the
// function package.json. The Node.js buildpack deletes node_modules and runs
// npm install, so the synthetic files disappear and the container throws
// ERR_MODULE_NOT_FOUND before it listens on PORT.
//
// Keep a copy outside node_modules and restore it from postinstall, which
// npm install runs after the real dependencies are in place.
const shimPackages = snapshotVueShims();
if (shimPackages.length) {
	mkdirSync(join(outputDir, "vendor"), { recursive: true });
	cpSync(
		join(root, "scripts", "restore-nuxt-vue-shims.mjs"),
		join(outputDir, "vendor", "restore-nuxt-vue-shims.mjs"),
	);
	const pkg = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
	pkg.scripts = pkg.scripts || {};
	pkg.scripts.postinstall = RESTORE_SCRIPT;
	writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + "\n");
	console.log(`Saved Nuxt Vue CJS shims for Cloud Build: ${shimPackages.join(", ")}`);
}

console.log("Function staging complete.");

function isVueShimPackage(pkgDir) {
	let entries;
	try {
		entries = readdirSync(pkgDir);
	} catch {
		return false;
	}

	for (const entry of entries) {
		if (!entry.endsWith(".cjs")) continue;
		const contents = readFileSync(join(pkgDir, entry), "utf8");
		if (contents.includes(VUE_SHIM_MARKER)) return true;
	}

	return false;
}

function snapshotVueShims() {
	rmSync(shimsRoot, { recursive: true, force: true });
	if (!existsSync(targetModules)) return [];

	const saved = [];
	for (const entry of readdirSync(targetModules)) {
		if (entry.startsWith(".")) continue;
		const abs = join(targetModules, entry);

		if (entry.startsWith("@")) {
			let scopedEntries;
			try {
				scopedEntries = readdirSync(abs);
			} catch {
				continue;
			}
			for (const scoped of scopedEntries) {
				const pkgDir = join(abs, scoped);
				if (!isVueShimPackage(pkgDir)) continue;
				mkdirSync(join(shimsRoot, entry), { recursive: true });
				cpSync(pkgDir, join(shimsRoot, entry, scoped), { recursive: true });
				saved.push(`${entry}/${scoped}`);
			}
			continue;
		}

		if (!isVueShimPackage(abs)) continue;
		mkdirSync(shimsRoot, { recursive: true });
		cpSync(abs, join(shimsRoot, entry), { recursive: true });
		saved.push(entry);
	}

	return saved;
}
