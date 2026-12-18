import { describe, expect, it } from "vitest";
import { nextTick, ref, readonly } from "vue";
import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import MobileMenuSheet from "../../app/components/ui/MobileMenuSheet.vue";
import { useMobileMenu } from "../../app/composables/useMobileMenu";

const searchResults = ref<Array<Record<string, string>>>([]);
const isSearching = ref(false);

mockNuxtImport("useSearchData", () => {
	return () => ({
		loadDocuments: async () => {},
		startSearch: (query: string) => {
			isSearching.value = Boolean(query.trim());
		},
		searchAll: async (query: string) => {
			isSearching.value = false;
			searchResults.value = query.trim().toLowerCase().includes("notfall")
				? [
					{
						id: "link-travel-links-0",
						label: "Notfallnummern",
						context: "Nützliche Links · Polizei und Feuerwehr",
						to: "https://example.com/notfall",
						icon: "i-lucide-arrow-up-right",
						type: "link",
						usageKey: "link:travel-links:https://example.com/notfall",
					},
					{
						id: "link-travel-links-1",
						label: "Notruf",
						context: "Nützliche Links · Direkt anrufen",
						to: "tel:+33494000000",
						icon: "i-lucide-phone",
						type: "link",
						usageKey: "link:travel-links:tel:+33494000000",
					},
				]
				: [];
		},
		searchResults: readonly(searchResults),
		isLoading: readonly(ref(false)),
		isSearching: readonly(isSearching),
		canAccessDocuments: readonly(ref(false)),
		recordSelection: () => {},
	});
});

describe("saved links in the mobile search menu", () => {
	it("lists saved links and opens web links in a new tab", async () => {
		const menu = useMobileMenu();
		menu.openMenu();
		const component = await mountSuspended(MobileMenuSheet, {
			global: {
				stubs: {
					UDrawer: { template: "<div><slot name=\"content\" /></div>" },
				},
			},
		});

		await component.get("input").setValue("notfall");
		await new Promise((resolve) => setTimeout(resolve, 250));
		await nextTick();

		expect(component.text()).toContain("Links");
		expect(component.text()).toContain("Notfallnummern");
		expect(component.text()).toContain("Nützliche Links · Polizei und Feuerwehr");

		const links = component.findAll("a");
		const emergency = links.find((link) => link.text().includes("Notfallnummern"));
		const phone = links.find((link) => link.text().includes("Notruf"));

		expect(emergency?.attributes("href")).toBe("https://example.com/notfall");
		expect(emergency?.attributes("target")).toBe("_blank");
		expect(emergency?.attributes("rel")).toContain("noopener");
		expect(emergency?.attributes("aria-label")).toBe("Notfallnummern in einem neuen Tab öffnen");
		expect(phone?.attributes("href")).toBe("tel:+33494000000");
		expect(phone?.attributes("target")).toBeUndefined();
		expect(phone?.attributes("aria-label")).toBe("Notruf öffnen");
	});
});
