import { describe, expect, it } from "vitest";
import { mountSuspended, mockNuxtImport, registerEndpoint } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import AdminUsers from "../../app/components/admin/users.vue";
import AdminUserSortHeader from "../../app/components/admin/UserSortHeader.vue";
import Harness from "../fixtures/AdminUserSortTable.vue";

mockNuxtImport("useAdminAuth", () => {
	return () => ({
		checkAdminAccess: async () => true,
		getAuthHeaders: async () => ({ Authorization: "Bearer test" }),
		isCheckingAuth: ref(false),
		authError: ref(null),
	});
});

const users = [
	{ uid: "1", displayName: "Zoe Keller", email: "zoe@example.com", disabled: false, photoURL: "", customClaims: {} },
	{ uid: "2", displayName: "Anna Becker", email: "anna@example.com", disabled: false, photoURL: "", customClaims: {} },
	{ uid: "3", displayName: "Ben Meier", email: "ben@example.com", disabled: true, photoURL: "", customClaims: { admin: true } },
	{ uid: "4", displayName: "", email: "aaron@example.com", disabled: false, photoURL: "", customClaims: {} },
];

function iconName(button: { find: (sel: string) => { classes: () => string[] } }) {
	const classes = button.find("span, svg, [class*='iconify'], [class*='i-lucide']").classes().join(" ");
	return classes;
}

describe("AdminUserSortHeader", () => {
	it("shows a neutral icon when inactive and sets aria-sort on the parent th", async () => {
		const wrapper = await mountSuspended({
			components: { AdminUserSortHeader },
			template: `
				<table>
					<thead>
						<tr>
							<th>
								<AdminUserSortHeader
									label="Rollen"
									sort-key="role"
									active-key="name"
									direction="asc"
								/>
							</th>
						</tr>
					</thead>
				</table>
			`,
		});

		const button = wrapper.get("button");
		expect(button.text()).toContain("Rollen");
		expect(button.attributes("aria-label")).toBe("Rollen, nicht sortiert, klicken zum Sortieren");
		expect(iconName(button)).toMatch(/arrow-up-down/);
		expect(wrapper.get("th").attributes("aria-sort")).toBe("none");
	});

	it("shows the direction icon and aria-sort when active", async () => {
		const wrapper = await mountSuspended({
			components: { AdminUserSortHeader },
			setup() {
				const direction = ref<"asc" | "desc">("asc");
				return { direction };
			},
			template: `
				<table>
					<thead>
						<tr>
							<th>
								<AdminUserSortHeader
									label="Name"
									sort-key="name"
									active-key="name"
									:direction="direction"
								/>
							</th>
						</tr>
					</thead>
				</table>
			`,
		});

		const button = wrapper.get("button");
		expect(button.attributes("aria-label")).toBe("Name, aufsteigend sortiert");
		expect(iconName(button)).toMatch(/arrow-up/);
		expect(iconName(button)).not.toMatch(/arrow-up-down/);
		expect(wrapper.get("th").attributes("aria-sort")).toBe("ascending");
	});
});

describe("admin users table header slots", () => {
	it("renders clickable sort headers, starts by name asc, and two Name clicks restore the original order", async () => {
		const component = await mountSuspended(Harness, { props: { users } });

		expect(component.find("table").exists()).toBe(true);
		const nameButton = component.findAll("button").find((button) => button.text().includes("Name"));
		const rolesButton = component.findAll("button").find((button) => button.text().includes("Rollen"));
		const statusButton = component.findAll("button").find((button) => button.text().includes("Status"));
		expect(nameButton).toBeTruthy();
		expect(rolesButton).toBeTruthy();
		expect(statusButton).toBeTruthy();

		const headers = component.findAll("th");
		expect(headers[0]?.attributes("aria-sort")).toBe("ascending");
		expect(headers[1]?.attributes("aria-sort")).toBe("none");
		expect(headers[2]?.attributes("aria-sort")).toBe("none");
		expect(iconName(nameButton!)).toMatch(/arrow-up/);
		expect(iconName(nameButton!)).not.toMatch(/arrow-up-down/);
		expect(iconName(rolesButton!)).toMatch(/arrow-up-down/);
		expect(iconName(statusButton!)).toMatch(/arrow-up-down/);

		const initial = ["aaron@example.com", "anna@example.com", "ben@example.com", "zoe@example.com"];
		expect(component.find("[data-testid='order']").text()).toBe(initial.join(","));
		expect(component.findAll("[data-testid='name-cell']").map((node) => node.text())).toEqual([
			"Kein Name",
			"Anna Becker",
			"Ben Meier",
			"Zoe Keller",
		]);

		await nameButton!.trigger("click");
		await nextTick();
		expect(component.find("[data-testid='order']").text()).toBe([...initial].reverse().join(","));
		expect(headers[0]?.attributes("aria-sort")).toBe("descending");
		expect(iconName(nameButton!)).toMatch(/arrow-down/);

		await nameButton!.trigger("click");
		await nextTick();
		expect(component.find("[data-testid='order']").text()).toBe(initial.join(","));
		expect(headers[0]?.attributes("aria-sort")).toBe("ascending");
	});
});

describe("AdminUsers page table", () => {
	it("renders the Name/Rollen/Status sort headers on the real users table", async () => {
		registerEndpoint("/api/users", {
			method: "GET",
			handler: () => users,
		});

		const component = await mountSuspended(AdminUsers);
		for (let attempt = 0; attempt < 40; attempt += 1) {
			if (component.text().includes("Anna Becker")) break;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}

		expect(component.find("table").exists()).toBe(true);
		const nameButton = component.findAll("button").find((button) => button.text().includes("Name"));
		expect(nameButton).toBeTruthy();
		expect(nameButton!.attributes("aria-label")).toContain("aufsteigend");
		expect(component.text()).toContain("Anna Becker");
		expect(component.text()).toContain("Kein Name");

		const firstNames = component.findAll("a").map((node) => node.text()).filter((text) => (
			text === "Kein Name" || text === "Anna Becker" || text === "Ben Meier" || text === "Zoe Keller"
		));
		expect(firstNames).toEqual(["Kein Name", "Anna Becker", "Ben Meier", "Zoe Keller"]);

		await nameButton!.trigger("click");
		await nextTick();
		const after = component.findAll("a").map((node) => node.text()).filter((text) => (
			text === "Kein Name" || text === "Anna Becker" || text === "Ben Meier" || text === "Zoe Keller"
		));
		expect(after).toEqual(["Zoe Keller", "Ben Meier", "Anna Becker", "Kein Name"]);
		expect(nameButton!.attributes("aria-label")).toContain("absteigend");
	});
});
