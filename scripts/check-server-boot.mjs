import { cpSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, sep } from "path";
import { spawnSync } from "child_process";
import { pathToFileURL } from "url";

/**
 * Rehearses the Cloud Functions Node.js buildpack before deploy:
 * it deletes the traced node_modules, installs .output/server dependencies
 * the way Cloud Build does, then imports the function entry.
 *
 * Nuxt 4.7.1's Vue CJS shims are not npm packages. If postinstall does not
 * put them back, importing the entry throws ERR_MODULE_NOT_FOUND and Cloud
 * Run never listens on PORT=8080.
 */

const outputDir = join(process.cwd(), ".output", "server");
const staging = mkdtempSync(join(tmpdir(), "giens-server-boot-"));

function fail(message) {
	console.error(`[server-boot] ${message}`);
	rmSync(staging, { recursive: true, force: true });
	process.exit(1);
}

try {
	cpSync(outputDir, staging, {
		recursive: true,
		filter: (src) => !src.split(sep).includes("node_modules"),
	});
} catch (error) {
	fail(`Could not stage .output/server (${error instanceof Error ? error.message : error}). Run npm run build first.`);
}

const npmExecPath = process.env.npm_execpath;
const installArgs = ["install", "--omit=dev", "--no-audit", "--no-fund"];
const install = npmExecPath
	? spawnSync(process.execPath, [npmExecPath, ...installArgs], {
		cwd: staging,
		stdio: "inherit",
		env: { ...process.env, NODE_ENV: "production" },
	})
	: spawnSync("npm", installArgs, {
		cwd: staging,
		stdio: "inherit",
		env: { ...process.env, NODE_ENV: "production" },
	});

if (install.status !== 0) {
	fail(`npm install in the staged function exited ${install.status ?? install.signal}.`);
}

const entryUrl = pathToFileURL(join(staging, "index.mjs")).href;
const imported = spawnSync(process.execPath, [
	"--input-type=module",
	"-e",
	`
		const timer = setTimeout(() => {
			console.error("[server-boot] Importing the function entry hung.");
			process.exit(2);
		}, 30000);
		try {
			const mod = await import(${JSON.stringify(entryUrl)});
			clearTimeout(timer);
			if (typeof mod.server !== "function") {
				console.error("[server-boot] Entry did not export a server function.");
				process.exit(1);
			}
			console.log("[server-boot] Function entry imported and exported server().");
		} catch (error) {
			clearTimeout(timer);
			console.error("[server-boot] Function entry failed to load.");
			console.error(error instanceof Error ? error.stack : error);
			process.exit(1);
		}
	`,
], {
	cwd: staging,
	stdio: "inherit",
	env: {
		...process.env,
		NODE_ENV: "production",
		PORT: "8080",
		FUNCTION_TARGET: "server",
		FUNCTION_SIGNATURE_TYPE: "http",
		K_SERVICE: "server",
	},
});

rmSync(staging, { recursive: true, force: true });

if (imported.status !== 0) {
	console.error("[server-boot] The staged function would fail the Cloud Run startup healthcheck.");
	process.exit(imported.status || 1);
}

console.log("[server-boot] Clean install boots the function entry.");
