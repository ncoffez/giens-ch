import { describe, expect, it } from "vitest";
import { searchCollections } from "~/utils/search";
import {
	buildSavedLinkResults,
	mergeSavedLinkLocales,
	parseSavedLinkList,
	readStoredContentLocale,
	sanitizeSavedLinkUrl,
} from "~/utils/searchLinks";

const copy = {
	de: {
		sectionLabel: "Nützliche Links",
		keywords: ["nützliche links"],
	},
	fr: {
		sectionLabel: "Liens utiles",
		keywords: ["liens utiles"],
	},
};

const germanJson = JSON.stringify([
	{
		title: "Notfallnummern",
		description: "Polizei, Feuerwehr und Ärztedienst",
		url: "https://example.com/notfall",
	},
	{
		title: "Tourismusbüro",
		description: "Öffnungszeiten und Karte",
		url: "https://example.com/tourisme",
	},
	{
		title: "Unsicher",
		description: "Wird verworfen",
		url: "javascript:alert(1)",
	},
]);

const frenchJson = JSON.stringify([
	{
		title: "Office de tourisme",
		description: "Horaires et plan",
		url: "https://example.com/tourisme",
	},
	{
		title: "Numéros d'urgence",
		description: "Police, pompiers et médecins",
		url: "https://example.com/notfall",
	},
]);

describe("saved link parsing", () => {
	it("keeps http, tel, mailto, and in-site paths", () => {
		expect(sanitizeSavedLinkUrl(" https://example.com/notfall ")).toBe("https://example.com/notfall");
		expect(sanitizeSavedLinkUrl("tel:+33494000000")).toBe("tel:+33494000000");
		expect(sanitizeSavedLinkUrl("mailto:info@example.com")).toBe("mailto:info@example.com");
		expect(sanitizeSavedLinkUrl("/entdecken#links")).toBe("/entdecken#links");
		expect(sanitizeSavedLinkUrl("javascript:alert(1)")).toBe("");
		expect(sanitizeSavedLinkUrl("//evil.example")).toBe("");
	});

	it("parses saved links and drops entries without a safe url", () => {
		const links = parseSavedLinkList(germanJson);

		expect(links.map((link) => link.title)).toEqual(["Notfallnummern", "Tourismusbüro"]);
	});

	it("reads a translated JSON array wrapped by the translator", () => {
		const wrapped = "Voici les liens :\n```json\n" + frenchJson + "\n```";
		expect(parseSavedLinkList(wrapped)).toHaveLength(2);
		expect(parseSavedLinkList("not json")).toEqual([]);
	});

	it("reads German source content and the French translation field", () => {
		const stored = {
			content: germanJson,
			translated: { fr: frenchJson },
		};

		expect(readStoredContentLocale(stored, "de")).toBe(germanJson);
		expect(readStoredContentLocale(stored, "fr")).toBe(frenchJson);
		expect(readStoredContentLocale({
			content: { de: germanJson, fr: frenchJson },
		}, "fr")).toBe(frenchJson);
	});

	it("pairs locales by URL even when the translation changes the order", () => {
		const merged = mergeSavedLinkLocales(germanJson, frenchJson);

		expect(merged).toEqual([
			{
				url: "https://example.com/notfall",
				de: {
					title: "Notfallnummern",
					description: "Polizei, Feuerwehr und Ärztedienst",
				},
				fr: {
					title: "Numéros d'urgence",
					description: "Police, pompiers et médecins",
				},
			},
			{
				url: "https://example.com/tourisme",
				de: {
					title: "Tourismusbüro",
					description: "Öffnungszeiten und Karte",
				},
				fr: {
					title: "Office de tourisme",
					description: "Horaires et plan",
				},
			},
		]);
	});

	it("keeps the German URL when a translation rewrites it but stays in the same position", () => {
		const merged = mergeSavedLinkLocales(
			JSON.stringify([{
				title: "Notfallnummern",
				description: "Polizei und Feuerwehr",
				url: "https://example.com/notfall",
			}]),
			JSON.stringify([{
				title: "Numéros d'urgence",
				description: "Police et pompiers",
				url: "https://example.com/urgence",
			}]),
		);

		expect(merged).toEqual([
			{
				url: "https://example.com/notfall",
				de: {
					title: "Notfallnummern",
					description: "Polizei und Feuerwehr",
				},
				fr: {
					title: "Numéros d'urgence",
					description: "Police et pompiers",
				},
			},
		]);
	});
});

describe("saved link search results", () => {
	it("shows the French title while still matching the German source", () => {
		const links = buildSavedLinkResults({
			sourceId: "travel-links",
			germanRaw: germanJson,
			frenchRaw: frenchJson,
			locale: "fr",
			copy,
		});

		expect(links[0]).toMatchObject({
			title: "Numéros d'urgence",
			description: "Police, pompiers et médecins",
			url: "https://example.com/notfall",
			context: "Liens utiles · Police, pompiers et médecins",
		});
		expect(links[0]?.keywords).toContain("Notfallnummern");

		const results = searchCollections({
			pages: [],
			headings: [],
			features: [],
			timeline: [],
			documents: [],
			links,
			query: "notfallnummern",
			locale: "fr",
			canAccessDocuments: false,
			getUsageCount: () => 0,
		});

		expect(results[0]).toMatchObject({
			type: "link",
			label: "Numéros d'urgence",
			to: "https://example.com/notfall",
		});
	});

	it("falls back to German when the French translation is missing", () => {
		const links = buildSavedLinkResults({
			sourceId: "travel-links",
			germanRaw: germanJson,
			frenchRaw: "",
			locale: "fr",
			copy,
		});

		expect(links[0]?.title).toBe("Notfallnummern");
		expect(links[0]?.context.startsWith("Liens utiles")).toBe(true);
	});

	it("matches the section name in both languages", () => {
		const links = buildSavedLinkResults({
			sourceId: "travel-links",
			germanRaw: germanJson,
			frenchRaw: frenchJson,
			locale: "de",
			copy,
		});

		const results = searchCollections({
			pages: [],
			headings: [],
			features: [],
			timeline: [],
			documents: [],
			links,
			query: "liens utiles",
			locale: "de",
			canAccessDocuments: false,
			getUsageCount: () => 0,
		});

		expect(results.map((result) => result.label)).toEqual(["Notfallnummern", "Tourismusbüro"]);
	});
});
