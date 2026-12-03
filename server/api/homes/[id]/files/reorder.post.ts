import { db } from "../../../../useFirebaseAdmin";
import { assertHomeSection } from "../../../../utils/permissionAccess";
import { reorderHomeFiles } from "../../../../utils/homeFiles";
import type { HomeFile } from "../../../../../types";

export default defineEventHandler(async (event) => {
	const homeId = getRouterParam(event, "id");
	const body = await readBody(event);

	if (!homeId) {
		throw createError({ statusCode: 400, message: "Home ID is required" });
	}

	if (!Array.isArray(body?.fileIds) || !body.fileIds.every((id: unknown) => typeof id === "string" && id.length > 0)) {
		throw createError({ statusCode: 400, message: "fileIds must be a list of file IDs" });
	}

	const visibility = body.private === true || body.visibility === "private" ? "private" : "shared";
	await assertHomeSection(event, homeId, "home.files.upload");

	const collectionKey = visibility === "private" ? "privateFiles" : "files";
	const homeRef = db.collection("homes").doc(homeId);

	// Read and rewrite the list in one transaction, so a parallel upload cannot
	// be dropped when the reorder lands.
	const files = await db.runTransaction(async (transaction) => {
		const snapshot = await transaction.get(homeRef);
		if (!snapshot.exists) {
			throw createError({ statusCode: 404, message: "Home not found" });
		}

		const current = (snapshot.data() || {}) as Record<string, unknown>;
		const existing = Array.isArray(current[collectionKey]) ? current[collectionKey] as HomeFile[] : [];
		const next = reorderHomeFiles(existing, body.fileIds);

		transaction.update(homeRef, {
			[collectionKey]: next,
			updatedAt: new Date().toISOString(),
		});

		return next;
	});

	return { success: true, files };
});
