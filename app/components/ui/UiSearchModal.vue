<script lang="ts" setup>
import type { CommandPaletteItem } from "@nuxt/ui";
import { isExternalSearchTarget, searchLinkTarget, searchResultAriaKey } from "../../utils/search";
import { sanitizeRedirectPath } from "../../utils/redirect";

const { open, closeSearch } = useSearchModal();
const localePath = useLocalePath();
const nuxtApp = useNuxtApp();
const { t } = useI18n();
const { canAccessHomes } = useFeatureFlags();
const { loadDocuments, startSearch, searchAll, searchResults, getRecommendations, getDocumentRecommendations, recordSelection, isLoading, isSearching, canAccessDocuments, canAccessOwnerDocuments } = useSearchData();

const searchQuery = ref("");
const hasLoaded = ref(false);
const route = useRoute();

const isOwner = computed(() => import.meta.client ? nuxtApp.$isOwner?.value ?? false : false);
const isReader = computed(() => import.meta.client ? nuxtApp.$isReader?.value ?? false : false);
const isAdmin = computed(() => import.meta.client ? nuxtApp.$isAdmin?.value ?? false : false);
const currentUser = computed(() => import.meta.client ? nuxtApp.$currentUser?.value ?? null : null);

type SearchResultItem = {
	id: string;
	label: string;
	context?: string;
	to: string;
	icon?: string;
	type: "page" | "heading" | "feature" | "timeline" | "document" | "link";
	usageKey: string;
};

type SearchPaletteItem = CommandPaletteItem & {
	searchResult?: SearchResultItem;
};

const staticPageItems = computed<SearchPaletteItem[]>(() => {
	const loginPath = {
		path: localePath("/login"),
		query: {
			redirect: sanitizeRedirectPath(route.fullPath, localePath("/")),
		},
	};

	const items: SearchPaletteItem[] = [
		{
			label: t("nav.home"),
			icon: "i-lucide-house",
			to: localePath("/"),
			searchResult: {
				id: "page-home",
				label: t("nav.home"),
				to: "/",
				icon: "i-lucide-house",
				type: "page",
				usageKey: "page:/",
			},
		},
		{
			label: t("nav.organisatorisches"),
			icon: "i-lucide-clipboard-list",
			to: localePath("/organisatorisches"),
			searchResult: {
				id: "page-organisatorisches",
				label: t("nav.organisatorisches"),
				to: "/organisatorisches",
				icon: "i-lucide-clipboard-list",
				type: "page",
				usageKey: "page:/organisatorisches",
			},
		},
		{
			label: t("nav.travel"),
			icon: "i-lucide-car",
			to: localePath("/travel"),
			searchResult: {
				id: "page-travel",
				label: t("nav.travel"),
				to: "/travel",
				icon: "i-lucide-car",
				type: "page",
				usageKey: "page:/travel",
			},
		},
		{
			label: t("nav.entdecken"),
			icon: "i-lucide-map",
			to: localePath("/entdecken"),
			searchResult: {
				id: "page-entdecken",
				label: t("nav.entdecken"),
				to: "/entdecken",
				icon: "i-lucide-map",
				type: "page",
				usageKey: "page:/entdecken",
			},
		},
	];

	if (canAccessDocuments.value) {
		items.push({
			label: t("nav.documents"),
			icon: "i-lucide-folder",
			to: localePath("/documents"),
			searchResult: {
				id: "page-documents",
				label: t("nav.documents"),
				to: "/documents",
				icon: "i-lucide-folder",
				type: "page",
				usageKey: "page:/documents",
			},
		});
	}

	if (canAccessOwnerDocuments.value) {
		items.push({
			label: t("ownerDocuments.title"),
			icon: "i-lucide-files",
			to: localePath("/owner/documents"),
			searchResult: {
				id: "page-owner-documents",
				label: t("ownerDocuments.title"),
				to: "/owner/documents",
				icon: "i-lucide-files",
				type: "page",
				usageKey: "page:/owner/documents",
			},
		});
	}

	if (isOwner.value && canAccessHomes.value) {
		items.push({
			label: t("nav.myHomes"),
			icon: "i-lucide-building-2",
			to: localePath("/my-homes"),
			searchResult: {
				id: "page-my-homes",
				label: t("nav.myHomes"),
				to: "/my-homes",
				icon: "i-lucide-building-2",
				type: "page",
				usageKey: "page:/my-homes",
			},
		});
	}

	if (isOwner.value) {
		items.push({
			label: t("memoriam.title"),
			icon: "i-lucide-flower-2",
			to: localePath("/memoriam"),
			searchResult: {
				id: "page-memoriam",
				label: t("memoriam.title"),
				to: "/memoriam",
				icon: "i-lucide-flower-2",
				type: "page",
				usageKey: "page:/memoriam",
			},
		});
	}

	if (currentUser.value) {
		items.push({
			label: t("nav.profile"),
			icon: "i-lucide-user",
			to: localePath("/profile/me"),
			searchResult: {
				id: "page-profile",
				label: t("nav.profile"),
				to: "/profile/me",
				icon: "i-lucide-user",
				type: "page",
				usageKey: "page:/profile/me",
			},
		});
	}

	if (isAdmin.value) {
		items.push({
			label: t("nav.admin"),
			icon: "i-lucide-settings",
			to: localePath("/admin"),
			searchResult: {
				id: "page-admin",
				label: t("nav.admin"),
				to: "/admin",
				icon: "i-lucide-settings",
				type: "page",
				usageKey: "page:/admin",
			},
		});
	}

	if (!currentUser.value) {
		items.push({
			label: t("nav.login"),
			icon: "i-lucide-log-in",
			to: loginPath,
			searchResult: {
				id: "page-login",
				label: t("nav.login"),
				to: "/login",
				icon: "i-lucide-log-in",
				type: "page",
				usageKey: "page:/login",
			},
		});
	}

	return items;
});

const recommendationItems = computed<SearchPaletteItem[]>(() => {
	return getRecommendations().map((result) => ({
		label: result.label,
		icon: result.icon,
		to: localePath(result.to),
		suffix: result.context,
		searchResult: result,
	}));
});

const pageItems = computed<SearchPaletteItem[]>(() => {
	return searchResults.value
		.filter((result) => result.type === "page")
		.slice(0, 6)
		.map((result) => ({
			label: result.label,
			icon: result.icon,
			to: localePath(result.to),
			suffix: result.context,
			searchResult: result,
		}));
});

const headingItems = computed<SearchPaletteItem[]>(() => {
	return searchResults.value
		.filter((result) => result.type === "heading")
		.slice(0, 5)
		.map((result) => ({
			label: result.label,
			icon: result.icon,
			to: localePath(result.to),
			suffix: result.context ? result.context + "..." : undefined,
			searchResult: result,
		}));
});

const featureItems = computed<SearchPaletteItem[]>(() => {
	return searchResults.value
		.filter((result) => result.type === "feature" || result.type === "timeline")
		.slice(0, 5)
		.map((result) => ({
			label: result.label,
			icon: result.icon,
			to: localePath(result.to),
			suffix: result.context ? result.context + "..." : undefined,
			searchResult: result,
		}));
});

const linkItems = computed<SearchPaletteItem[]>(() => {
	return searchResults.value
		.filter((result) => result.type === "link")
		.slice(0, 6)
		.map((result) => {
			const external = isExternalSearchTarget(result.to);
			const ariaKey = searchResultAriaKey(result.to);
			return {
				label: result.label,
				icon: result.icon,
				to: external ? result.to : localePath(result.to),
				target: searchLinkTarget(result.to),
				rel: external ? "noopener noreferrer" : undefined,
				external,
				suffix: result.context,
				"aria-label": ariaKey ? t(ariaKey, { label: result.label }) : undefined,
				searchResult: result,
			};
		});
});

const documentItems = computed<SearchPaletteItem[]>(() => {
	if (!canAccessDocuments.value) return [];

	return searchResults.value
		.filter((result) => result.type === "document")
		.slice(0, 5)
		.map((result) => ({
			label: result.label,
			icon: result.icon,
			to: localePath(result.to),
			suffix: result.context,
			searchResult: result,
		}));
});

const documentRecommendationItems = computed<SearchPaletteItem[]>(() => {
	if (!canAccessDocuments.value || searchQuery.value.trim()) return [];

	return getDocumentRecommendations().map((result) => ({
		label: result.label,
		icon: result.icon,
		to: localePath(result.to),
		suffix: result.context,
		searchResult: result,
	}));
});

const groups = computed(() => {
	const result = [];

	if (!searchQuery.value.trim() && recommendationItems.value.length > 0) {
		result.push({
			id: "recommendations",
			label: t("search.sections.recommendations"),
			items: recommendationItems.value,
		});
	}

	if (!searchQuery.value.trim() && staticPageItems.value.length > 0) {
		result.push({
			id: "pages",
			label: t("search.sections.pages"),
			items: staticPageItems.value,
		});
	}

	if (searchQuery.value.trim() && pageItems.value.length > 0) {
		result.push({
			id: "matched-pages",
			label: t("search.sections.pages"),
			items: pageItems.value,
			ignoreFilter: true,
		});
	}

	if (searchQuery.value.trim() && linkItems.value.length > 0) {
		result.push({
			id: "links",
			label: t("search.sections.links"),
			items: linkItems.value,
			ignoreFilter: true,
		});
	}

	if (headingItems.value.length > 0) {
		result.push({
			id: "headings",
			label: t("search.sections.headings"),
			items: headingItems.value,
			ignoreFilter: true,
		});
	}

	if (!searchQuery.value.trim() && documentRecommendationItems.value.length > 0) {
		result.push({
			id: "document-recommendations",
			label: t("search.sections.documents"),
			items: documentRecommendationItems.value,
		});
	}

	if (searchQuery.value.trim() && documentItems.value.length > 0) {
		result.push({
			id: "documents",
			label: t("search.sections.documents"),
			items: documentItems.value,
			ignoreFilter: true,
		});
	}

	if (featureItems.value.length > 0) {
		result.push({
			id: "features",
			label: t("search.sections.information"),
			items: featureItems.value,
			ignoreFilter: true,
		});
	}

	return result;
});

function onSelect(item?: SearchPaletteItem) {
	if (item?.searchResult) {
		recordSelection(item.searchResult);
	}

	closeSearch();
	searchQuery.value = "";
}

async function handleOpen(isOpen: boolean) {
	if (isOpen && !hasLoaded.value) {
		hasLoaded.value = true;
		if (canAccessDocuments.value) {
			await loadDocuments();
		}
	}
}

watch(open, handleOpen);

watch(searchQuery, (value, _, onCleanup) => {
	startSearch(value);
	const timer = window.setTimeout(async () => {
		await searchAll(value);
	}, 180);

	onCleanup(() => window.clearTimeout(timer));
});

onMounted(() => {
	const handleKeyDown = (event: KeyboardEvent) => {
		if ((event.metaKey || event.ctrlKey) && event.key === "k") {
			event.preventDefault();
			open.value = !open.value;
		}
		if (event.key === "Escape" && open.value) {
			closeSearch();
		}
	};

	window.addEventListener("keydown", handleKeyDown);
	onUnmounted(() => window.removeEventListener("keydown", handleKeyDown));
});
</script>

<template>
	<UModal
		v-model:open="open"
		:title="t('search.title')"
		:ui="{ content: 'sm:max-w-4xl rounded-[2rem] border border-[var(--app-border)] bg-[var(--app-surface-strong)] shadow-[var(--app-shadow)]' }">
		<template #content>
			<div class="space-y-4 p-3 md:p-5">
				<div class="flex items-start justify-between gap-4 px-2 pt-1">
					<div class="space-y-1">
						<p class="text-[11px] font-extrabold uppercase tracking-[0.24em] text-[var(--app-primary)]">
							{{ t("search.title") }}
						</p>
						<p class="max-w-2xl text-sm text-[var(--app-muted)]">
							{{ t("search.subtitle") }}
						</p>
					</div>
					<div class="hidden rounded-full border border-[var(--app-border)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--app-muted)] md:block">
						⌘K
					</div>
				</div>

				<UCommandPalette
					v-model:search-term="searchQuery"
					:groups="groups"
					:placeholder="t('search.placeholder')"
					class="search-palette h-[24rem] md:h-[30rem]"
					close
					:loading="isLoading || isSearching"
					@update:model-value="onSelect"
					@update:open="open = $event"
				>
					<template #empty>
						<span v-if="isSearching || isLoading">{{ t("search.searching") }}</span>
						<span v-else>{{ t("search.noResults") }}</span>
					</template>
				</UCommandPalette>
			</div>
		</template>
	</UModal>
</template>

<style scoped>
:deep(.search-palette [data-slot="command-input"]) {
	padding: 1rem 1.1rem;
	border-radius: 1.1rem;
	border: 1px solid var(--app-border);
	background: color-mix(in srgb, var(--app-surface) 88%, white 12%);
}

:deep(.search-palette [data-slot="command-list"]) {
	padding: 0.5rem;
}

:deep(.search-palette [data-slot="command-group-heading"]) {
	padding: 0.25rem 0.65rem 0.5rem;
	font-size: 0.72rem;
	font-weight: 800;
	letter-spacing: 0.16em;
	text-transform: uppercase;
	color: var(--app-muted);
}

:deep(.search-palette [data-slot="command-item"]) {
	min-height: 3.4rem;
	border-radius: 1rem;
	padding: 0.8rem 0.9rem;
}
</style>
