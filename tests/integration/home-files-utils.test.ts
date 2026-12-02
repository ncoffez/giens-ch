import { describe, expect, it } from "vitest";
import { moveHomeFileBetweenVisibilities, reorderHomeFiles } from "../../server/utils/homeFiles";

describe("moveHomeFileBetweenVisibilities", () => {
	it("moves a shared file to private and updates visibility", () => {
		const result = moveHomeFileBetweenVisibilities({
			home: {
				id: "home-1",
				name: "Haus 1",
				ownerIds: ["owner-1"],
				photos: [],
				files: [
					{
						id: "file-1",
						name: "Info.pdf",
						type: "application/pdf",
						size: 123,
						url: "https://example.com/info.pdf",
						folderId: null,
						uploadedAt: "2025-01-01T00:00:00.000Z",
						uploadedBy: "owner-1",
						visibility: "shared",
					},
				],
				privateFiles: [],
				folders: [],
				enabled: true,
				createdAt: "2025-01-01T00:00:00.000Z",
				updatedAt: "2025-01-01T00:00:00.000Z",
			},
			fileId: "file-1",
			sourceVisibility: "shared",
			targetVisibility: "private",
		});

		expect(result.sourceFiles).toHaveLength(0);
		expect(result.targetFiles).toHaveLength(1);
		expect(result.targetFiles[0]).toEqual(expect.objectContaining({
			id: "file-1",
			visibility: "private",
		}));
	});

	it("moves a private file to shared without duplicating it", () => {
		const result = moveHomeFileBetweenVisibilities({
			home: {
				id: "home-1",
				name: "Haus 1",
				ownerIds: ["owner-1"],
				photos: [],
				files: [],
				privateFiles: [
					{
						id: "file-1",
						name: "Intern.pdf",
						type: "application/pdf",
						size: 123,
						url: "https://example.com/intern.pdf",
						folderId: null,
						uploadedAt: "2025-01-01T00:00:00.000Z",
						uploadedBy: "owner-1",
						visibility: "private",
					},
				],
				folders: [],
				enabled: true,
				createdAt: "2025-01-01T00:00:00.000Z",
				updatedAt: "2025-01-01T00:00:00.000Z",
			},
			fileId: "file-1",
			sourceVisibility: "private",
			targetVisibility: "shared",
		});

		expect(result.sourceFiles).toHaveLength(0);
		expect(result.targetFiles).toHaveLength(1);
		expect(result.targetFiles[0]).toEqual(expect.objectContaining({
			id: "file-1",
			visibility: "shared",
		}));
	});
});

describe("reorderHomeFiles", () => {
	const files = [
		{ id: "a", name: "A.pdf", type: "application/pdf", size: 1, url: "https://example.com/a.pdf", folderId: null, uploadedAt: "2025-01-01T00:00:00.000Z", uploadedBy: "owner-1" },
		{ id: "b", name: "B.pdf", type: "application/pdf", size: 1, url: "https://example.com/b.pdf", folderId: null, uploadedAt: "2025-01-02T00:00:00.000Z", uploadedBy: "owner-1" },
		{ id: "c", name: "C.pdf", type: "application/pdf", size: 1, url: "https://example.com/c.pdf", folderId: null, uploadedAt: "2025-01-03T00:00:00.000Z", uploadedBy: "owner-1" },
	] as const;

	it("reorders existing files to match the given ids", () => {
		expect(reorderHomeFiles(files, ["c", "a", "b"]).map((file) => file.id)).toEqual(["c", "a", "b"]);
	});

	it("ignores unknown and duplicate ids", () => {
		expect(reorderHomeFiles(files, ["b", "missing", "b", "a", "c"]).map((file) => file.id)).toEqual(["b", "a", "c"]);
	});

	it("keeps files missing from the payload in their previous relative order at the end", () => {
		// A legacy or concurrently uploaded file is not dropped.
		expect(reorderHomeFiles(files, ["c", "a"]).map((file) => file.id)).toEqual(["c", "a", "b"]);
	});

	it("keeps the original order when no ids are given", () => {
		expect(reorderHomeFiles(files, []).map((file) => file.id)).toEqual(["a", "b", "c"]);
	});

	it("does not mutate the input", () => {
		const original = files.map((file) => file.id);
		reorderHomeFiles(files, ["c", "b", "a"]);

		expect(files.map((file) => file.id)).toEqual(original);
	});
});
