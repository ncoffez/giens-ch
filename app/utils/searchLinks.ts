import type { SearchLink } from "./search";

export interface SavedLinkFields {
	title: string;
	description: string;
	url: string;
}

export interface LocalizedSavedLink {
	url: string;
	de: { title: string; description: string };
	fr: { title: string; description: string };
}

export interface SavedLinkCopy {
	sectionLabel: string;
	keywords: string[];
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

export function sanitizeSavedLinkUrl(value: string): string {
	const url = value.trim();
	if (!url) return "";
	if (url.startsWith("/") && !url.startsWith("//")) return url;

	try {
		const parsed = new URL(url);
		if (ALLOWED_PROTOCOLS.has(parsed.protocol.toLowerCase())) return url;
	} catch {
		return "";
	}

	return "";
}

function normalizeSavedLink(item: unknown): SavedLinkFields | null {
	if (!item || typeof item !== "object") return null;

	const record = item as Record<string, unknown>;
	const title = typeof record.title === "string" ? record.title.trim() : "";
	const description = typeof record.description === "string" ? record.description.trim() : "";
	const url = sanitizeSavedLinkUrl(typeof record.url === "string" ? record.url : "");
	if (!title || !url) return null;

	return { title, description, url };
}

export function parseSavedLinkList(raw: string): SavedLinkFields[] {
	const trimmed = raw.trim();
	if (!trimmed) return [];

	const candidates = [trimmed];
	const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
	if (fenced?.[1]) candidates.push(fenced[1].trim());

	const arrayStart = trimmed.indexOf("[");
	const arrayEnd = trimmed.lastIndexOf("]");
	if (arrayStart >= 0 && arrayEnd > arrayStart) {
		candidates.push(trimmed.slice(arrayStart, arrayEnd + 1));
	}

	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(candidate);
			if (!Array.isArray(parsed)) continue;
			return parsed.flatMap((item) => {
				const link = normalizeSavedLink(item);
				return link ? [link] : [];
			});
		} catch {
			continue;
		}
	}

	return [];
}

export function readStoredContentLocale(data: unknown, locale: "de" | "fr"): string {
	if (!data || typeof data !== "object") return "";

	const record = data as {
		content?: unknown;
		translated?: { fr?: unknown };
	};
	const content = record.content;

	if (content && typeof content === "object" && !Array.isArray(content)) {
		const localized = (content as Record<string, unknown>)[locale];
		return typeof localized === "string" ? localized : "";
	}

	if (locale === "fr") {
		return typeof record.translated?.fr === "string" ? record.translated.fr : "";
	}

	return typeof content === "string" ? content : "";
}

export function mergeSavedLinkLocales(germanRaw: string, frenchRaw: string): LocalizedSavedLink[] {
	const german = parseSavedLinkList(germanRaw);
	const french = parseSavedLinkList(frenchRaw);
	const frenchByUrl = new Map<string, SavedLinkFields[]>();

	for (const item of french) {
		const bucket = frenchByUrl.get(item.url) || [];
		bucket.push(item);
		frenchByUrl.set(item.url, bucket);
	}

	const usedFrench = new Set<SavedLinkFields>();
	const merged: LocalizedSavedLink[] = german.map((item, index) => {
		const byUrl = (frenchByUrl.get(item.url) || []).find((candidate) => !usedFrench.has(candidate));
		const byIndex = french[index] && !usedFrench.has(french[index]) ? french[index] : undefined;
		const match = byUrl || byIndex;
		if (match) usedFrench.add(match);

		return {
			url: item.url,
			de: { title: item.title, description: item.description },
			fr: {
				title: match?.title || "",
				description: match?.description || "",
			},
		};
	});

	for (const item of french) {
		if (usedFrench.has(item)) continue;
		merged.push({
			url: item.url,
			de: { title: "", description: "" },
			fr: { title: item.title, description: item.description },
		});
	}

	return merged.filter((item) => item.de.title || item.fr.title);
}

function clip(text: string, max: number): string {
	const trimmed = text.trim();
	if (trimmed.length <= max) return trimmed;
	return `${trimmed.slice(0, max - 1).trim()}…`;
}

export function buildSavedLinkResults(options: {
	sourceId: string;
	germanRaw: string;
	frenchRaw: string;
	locale: string;
	copy: Record<"de" | "fr", SavedLinkCopy>;
}): SearchLink[] {
	const localeKey = options.locale === "fr" ? "fr" : "de";
	const otherKey = localeKey === "fr" ? "de" : "fr";
	const section = options.copy[localeKey];
	const sectionKeywords = [
		options.copy.de.sectionLabel,
		options.copy.fr.sectionLabel,
		...options.copy.de.keywords,
		...options.copy.fr.keywords,
	];

	return mergeSavedLinkLocales(options.germanRaw, options.frenchRaw).map((link, index) => {
		const title = link[localeKey].title || link[otherKey].title;
		const description = link[localeKey].description || link[otherKey].description;
		const keywords = [
			link[otherKey].title,
			link[otherKey].description,
			...sectionKeywords,
		].filter((value, keywordIndex, all) => {
			if (!value || value === title || value === description) return false;
			return all.indexOf(value) === keywordIndex;
		});

		return {
			id: `link-${options.sourceId}-${index}`,
			title,
			description,
			url: link.url,
			context: description ? `${section.sectionLabel} · ${clip(description, 72)}` : section.sectionLabel,
			usageKey: `link:${options.sourceId}:${link.url}`,
			keywords,
		};
	});
}
