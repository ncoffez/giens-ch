import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeFile } from "../../types";
import { readDoc, resetFakeFirebase, seedDoc } from "../helpers/fakeFirebaseAdmin";

vi.mock("../../server/useFirebaseAdmin", async () => (await import("../helpers/fakeFirebaseAdmin")).fakeFirebaseAdmin);

const claims = { uid: "owner-1", owner: true };

vi.mock("../../server/utils/auth", () => ({
	getUserClaims: vi.fn(async () => claims),
	requireSignedIn: vi.fn(async () => claims),
}));

const assertHomeSection = vi.fn(async (_event: unknown, homeId: string) => ({
	claims,
	home: { id: homeId, ...readDoc("homes", homeId) },
}));

vi.mock("../../server/utils/permissionAccess", () => ({
	assertHomeSection,
}));

interface FakeEvent {
	body?: Record<string, unknown>;
	params?: Record<string, string>;
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("readBody", async (event: FakeEvent) => JSON.parse(JSON.stringify(event.body ?? {})));
vi.stubGlobal("getRouterParam", (event: FakeEvent, name: string) => event.params?.[name]);
vi.stubGlobal("createError", (input: { statusCode?: number; message?: string }) => {
	return Object.assign(new Error(input.message || "Error"), input);
});

type Handler = (event: FakeEvent) => Promise<{ success: boolean; files: HomeFile[] }>;

const loadHandler = async (): Promise<Handler> => (
	await import(/* @vite-ignore */ "../../server/api/homes/[id]/files/reorder.post.ts")
).default as Handler;

const file = (id: string, name: string): HomeFile => ({
	id,
	name,
	type: "application/pdf",
	size: 10,
	url: `https://example.com/${id}.pdf`,
	folderId: null,
	uploadedAt: "2025-01-01T00:00:00.000Z",
	uploadedBy: "owner-1",
	visibility: "shared",
});

const seedHome = (overrides: Record<string, unknown> = {}) => seedDoc("homes", "home-1", {
	name: "Haus 1",
	ownerIds: ["owner-1"],
	files: [file("a", "A.pdf"), file("b", "B.pdf"), file("c", "C.pdf")],
	privateFiles: [
		{ ...file("p1", "Privat-1.pdf"), visibility: "private" },
		{ ...file("p2", "Privat-2.pdf"), visibility: "private" },
	],
	photos: [],
	enabled: true,
	...overrides,
});

beforeEach(() => {
	resetFakeFirebase();
	assertHomeSection.mockClear();
	assertHomeSection.mockImplementation(async (_event: unknown, homeId: string) => ({
		claims,
		home: { id: homeId, ...readDoc("homes", homeId) },
	}));
	seedHome();
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("POST /api/homes/[id]/files/reorder", () => {
	it("persists the new shared-file order in a transaction", async () => {
		const handler = await loadHandler();
		const result = await handler({
			params: { id: "home-1" },
			body: { fileIds: ["c", "a", "b"] },
		});

		expect(assertHomeSection).toHaveBeenCalledWith(expect.anything(), "home-1", "home.files.upload");
		expect(result.success).toBe(true);
		expect(result.files.map((entry) => entry.id)).toEqual(["c", "a", "b"]);
		expect((readDoc("homes", "home-1").files as HomeFile[]).map((entry) => entry.id)).toEqual(["c", "a", "b"]);
		// Private files stay untouched.
		expect((readDoc("homes", "home-1").privateFiles as HomeFile[]).map((entry) => entry.id)).toEqual(["p1", "p2"]);
	});

	it("reorders the private list when private is true", async () => {
		const handler = await loadHandler();
		const result = await handler({
			params: { id: "home-1" },
			body: { fileIds: ["p2", "p1"], private: true },
		});

		expect(result.files.map((entry) => entry.id)).toEqual(["p2", "p1"]);
		expect((readDoc("homes", "home-1").privateFiles as HomeFile[]).map((entry) => entry.id)).toEqual(["p2", "p1"]);
		expect((readDoc("homes", "home-1").files as HomeFile[]).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
	});

	it("keeps a file that is missing from the payload (legacy or concurrent upload)", async () => {
		const handler = await loadHandler();
		const result = await handler({
			params: { id: "home-1" },
			body: { fileIds: ["c", "a"] },
		});

		expect(result.files.map((entry) => entry.id)).toEqual(["c", "a", "b"]);
		expect((readDoc("homes", "home-1").files as HomeFile[]).map((entry) => entry.id)).toEqual(["c", "a", "b"]);
	});

	it("preserves every field of a reordered file", async () => {
		const handler = await loadHandler();
		const result = await handler({
			params: { id: "home-1" },
			body: { fileIds: ["b", "a", "c"] },
		});

		expect(result.files[0]).toEqual(expect.objectContaining({
			id: "b",
			name: "B.pdf",
			url: "https://example.com/b.pdf",
			visibility: "shared",
		}));
	});

	it("rejects callers who cannot edit house files", async () => {
		assertHomeSection.mockRejectedValue(Object.assign(new Error("Forbidden"), { statusCode: 403 }));
		const handler = await loadHandler();

		await expect(handler({
			params: { id: "home-1" },
			body: { fileIds: ["c", "a", "b"] },
		})).rejects.toMatchObject({ statusCode: 403, message: "Forbidden" });

		expect((readDoc("homes", "home-1").files as HomeFile[]).map((entry) => entry.id)).toEqual(["a", "b", "c"]);
	});

	it("rejects a missing home id or a malformed fileIds list", async () => {
		const handler = await loadHandler();

		await expect(handler({ body: { fileIds: ["a"] } })).rejects.toMatchObject({ statusCode: 400 });
		await expect(handler({
			params: { id: "home-1" },
			body: { fileIds: "a,b" },
		})).rejects.toMatchObject({ statusCode: 400 });
		await expect(handler({
			params: { id: "home-1" },
			body: { fileIds: [""] },
		})).rejects.toMatchObject({ statusCode: 400 });
	});
});
