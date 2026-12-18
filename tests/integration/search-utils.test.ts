import { describe, expect, it } from "vitest";
import {
	buildSearchTarget,
	isExternalSearchTarget,
	normalizeText,
	savedLinkIcon,
	searchCollections,
	searchLinkTarget,
	searchResultAriaKey,
	type SearchDocument,
	type SearchFeature,
	type SearchHeading,
	type SearchLink,
	type SearchPage,
	type SearchTimeline,
} from "~/utils/search";

const pages: SearchPage[] = [
	{
		id: "page-home",
		label: "Home",
		context: "Mediterrane Ruhe und Gemeinschaft",
		to: "/",
		icon: "i-lucide-house",
		usageKey: "page:/",
		keywords: ["beausoleil", "giens"],
	},
	{
		id: "page-organisatorisches",
		label: "Organisatorisches",
		context: "WLAN, Ankunft und Hinweise",
		to: "/organisatorisches",
		icon: "i-lucide-clipboard-list",
		usageKey: "page:/organisatorisches",
		keywords: ["wifi", "check-in"],
	},
	{
		id: "page-travel",
		label: "Comment venir",
		context: "Anreise mit Auto, Zug oder Flug",
		to: "/travel",
		icon: "i-lucide-car",
		usageKey: "page:/travel",
		keywords: ["anreise", "auto", "zug"],
	},
	{
		id: "page-memoriam",
		label: "In Memoriam",
		context: "Zum Gedenken an Eigentümerinnen und Eigentümer",
		to: "/memoriam",
		icon: "i-lucide-flower-2",
		usageKey: "page:/memoriam",
		keywords: ["memoriam", "gedenken", "souvenir"],
	},
];

const headings: SearchHeading[] = [
	{
		id: "wifi",
		text: "WLAN und Internet",
		context: "Netzwerk, Passwort und Hinweise",
		page: "Organisatorisches",
		pagePath: "/organisatorisches",
	},
	{
		id: "markets",
		text: "Marchés hebdomadaires",
		context: "Märkte und Dorfleben",
		page: "Découvrir",
		pagePath: "/entdecken",
	},
	{
		id: "memoriam-anna",
		text: "Anna Meier",
		context: "In Memoriam · 1990–2010",
		page: "In Memoriam",
		pagePath: "/memoriam",
	},
];

const documents: SearchDocument[] = [
	{
		id: "global-house-rules",
		name: "Hausordnung Beausoleil.pdf",
		type: "application/pdf",
		context: "Gemeinsame Dokumente · Reglement",
		to: "/documents?fileId=1",
		usageKey: "global-document:1",
		icon: "i-lucide-file-text",
	},
	{
		id: "owner-budget",
		name: "Budget-2026.xlsx",
		type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		context: "Eigentümer-Dokument · Haus 7",
		to: "/owner/documents?fileId=2",
		usageKey: "owner-document:7:2",
		icon: "i-lucide-file-spreadsheet",
	},
];

const features: SearchFeature[] = [
	{
		id: "community",
		title: "Gemeinschaftsgut",
		description: "Fahrräder, Strandspielzeug und Bibliothek für alle",
	},
];

const timeline: SearchTimeline[] = [
	{
		id: "foundation",
		title: "Gründung der Résidence",
		description: "Die Gemeinschaft entsteht auf Giens.",
		date: "1979/1980",
	},
];

const links: SearchLink[] = [
	{
		id: "link-travel-links-0",
		title: "Notfallnummern",
		description: "Polizei, Feuerwehr und Ärztedienst",
		url: "https://example.com/notfall",
		context: "Nützliche Links · Polizei, Feuerwehr und Ärztedienst",
		usageKey: "link:travel-links:https://example.com/notfall",
		keywords: ["Numéros d'urgence", "Police et pompiers", "Liens utiles", "Nützliche Links"],
	},
	{
		id: "link-travel-links-1",
		title: "Notruf",
		description: "Direkt anrufen",
		url: "tel:+33494000000",
		context: "Nützliche Links · Direkt anrufen",
		usageKey: "link:travel-links:tel:+33494000000",
		keywords: ["Appel d'urgence"],
	},
];

const search = (query: string, canAccessDocuments = true, extraLinks: SearchLink[] = links) => searchCollections({
	pages,
	headings,
	features,
	timeline,
	documents,
	links: extraLinks,
	query,
	locale: "de",
	canAccessDocuments,
	getUsageCount: () => 0,
});

describe("search utilities", () => {
	it("normalizes accents and umlauts for matching", () => {
		expect(normalizeText("Marchés & Märkte")).toBe("marches & markte");
	});

	it("returns page matches for typed queries", () => {
		const results = search("comment venir");

		expect(results.some((result) => result.type === "page" && result.to === "/travel")).toBe(true);
	});

	it("finds headings from organisatorisches and other pages", () => {
		const wifiResults = search("wlan");
		const marketResults = search("marches");

		expect(wifiResults.some((result) => result.type === "heading" && result.to === "/organisatorisches#wifi")).toBe(true);
		expect(marketResults.some((result) => result.type === "heading" && result.to === "/entdecken#markets")).toBe(true);
	});

	it("finds the In Memoriam section and named entries", () => {
		const sectionResults = search("gedenken");
		const nameResults = search("anna meier");

		expect(sectionResults.some((result) => result.type === "page" && result.to === "/memoriam")).toBe(true);
		expect(nameResults.some((result) => result.type === "heading" && result.to === "/memoriam#memoriam-anna")).toBe(true);
	});

	it("preserves existing section hashes instead of appending duplicate anchors", () => {
		expect(buildSearchTarget("/travel#mit-dem-auto", "anreise-mit-dem-auto")).toBe("/travel#mit-dem-auto");
		expect(buildSearchTarget("/entdecken", "marches-hebdomadaires")).toBe("/entdecken#marches-hebdomadaires");
	});

	it("matches document file names when document access is enabled", () => {
		const results = search("hausordnung");

		expect(results[0]?.type).toBe("document");
		expect(results[0]?.label).toContain("Hausordnung");
	});

	it("excludes document matches when document access is disabled", () => {
		const results = search("budget", false);

		expect(results.some((result) => result.type === "document")).toBe(false);
	});

	it("finds saved links by German title, French title, and description", () => {
		const german = search("notfallnummern", false);
		const french = search("numeros d'urgence", false);
		const description = search("feuerwehr", false);

		expect(german[0]).toMatchObject({
			type: "link",
			label: "Notfallnummern",
			to: "https://example.com/notfall",
			icon: "i-lucide-arrow-up-right",
		});
		expect(french.some((result) => result.type === "link" && result.label === "Notfallnummern")).toBe(true);
		expect(description.some((result) => result.type === "link" && result.to === "https://example.com/notfall")).toBe(true);
	});

	it("keeps saved links available without document permission", () => {
		const results = search("notruf", false);

		expect(results.some((result) => result.type === "link" && result.to === "tel:+33494000000")).toBe(true);
		expect(results.some((result) => result.type === "document")).toBe(false);
	});

	it("describes how a saved link opens", () => {
		expect(isExternalSearchTarget("https://example.com/notfall")).toBe(true);
		expect(isExternalSearchTarget("/entdecken#links")).toBe(false);
		expect(searchLinkTarget("https://example.com/notfall")).toBe("_blank");
		expect(searchLinkTarget("tel:+33494000000")).toBeUndefined();
		expect(searchResultAriaKey("https://example.com/notfall")).toBe("search.openExternal");
		expect(searchResultAriaKey("mailto:info@example.com")).toBe("search.openLink");
		expect(searchResultAriaKey("/entdecken")).toBeNull();
		expect(savedLinkIcon("tel:+33494")).toBe("i-lucide-phone");
		expect(savedLinkIcon("mailto:info@example.com")).toBe("i-lucide-mail");
		expect(savedLinkIcon("/entdecken#links")).toBe("i-lucide-link");
	});

	it("keeps heading matches available beyond the first 24 mixed results", () => {
		const crowdedPages: SearchPage[] = Array.from({ length: 40 }, (_, index) => ({
			id: `page-${index}`,
			label: `Guide ${index}`,
			context: "Anreise und Check-in Informationen",
			to: `/guide-${index}`,
			icon: "i-lucide-file-text",
			usageKey: `page:/guide-${index}`,
			keywords: ["anreise"],
		}));

		const results = searchCollections({
			pages: crowdedPages,
			headings: [
				{
					id: "arrival-heading",
					text: "Anreise im Detail",
					context: "Alle Schritte für die Ankunft",
					page: "Organisatorisches",
					pagePath: "/organisatorisches",
				},
			],
			features: [],
			timeline: [],
			documents: [],
			query: "anreise",
			locale: "de",
			canAccessDocuments: false,
			getUsageCount: () => 0,
		});

		expect(results.length).toBeGreaterThan(24);
		expect(results.some((result) => result.type === "heading" && result.id === "arrival-heading")).toBe(true);
	});
});
