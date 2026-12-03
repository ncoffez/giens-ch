<script lang="ts" setup>
import { sortAdminUsers, toggleSortDirection, type AdminUserSortKey, type SortDirection } from "../../app/utils/adminUserSort";
import AdminUserSortHeader from "../../app/components/admin/UserSortHeader.vue";

const props = defineProps<{
	users: Array<{
		uid: string;
		displayName?: string | null;
		email?: string | null;
		disabled?: boolean;
		photoURL?: string | null;
		customClaims?: Record<string, boolean> | null;
	}>;
}>();

const sortKey = ref<AdminUserSortKey>("name");
const sortDirection = ref<SortDirection>("asc");
const sortedUsers = computed(() => sortAdminUsers(props.users || [], sortKey.value, sortDirection.value));

function setUserSort(key: AdminUserSortKey) {
	if (sortKey.value === key) {
		sortDirection.value = toggleSortDirection(sortDirection.value);
		return;
	}
	sortKey.value = key;
	sortDirection.value = "asc";
}

const columns = [
	{ id: "user", header: "Name" },
	{ id: "roles", header: "Rollen" },
	{ accessorKey: "disabled", id: "status", header: "Status" },
	{ id: "actions", header: "" },
];
</script>

<template>
	<div>
		<div data-testid="order">{{ sortedUsers.map((user) => user.email).join(",") }}</div>
		<UTable :data="sortedUsers" :columns="columns" :ui="{ td: 'py-3 px-4', th: 'py-3 px-4 text-sm font-bold uppercase tracking-wider text-stone-500' }">
			<template #user-header>
				<AdminUserSortHeader
					label="Name"
					sort-key="name"
					:active-key="sortKey"
					:direction="sortDirection"
					@sort="setUserSort"
				/>
			</template>
			<template #roles-header>
				<AdminUserSortHeader
					label="Rollen"
					sort-key="role"
					:active-key="sortKey"
					:direction="sortDirection"
					@sort="setUserSort"
				/>
			</template>
			<template #status-header>
				<AdminUserSortHeader
					label="Status"
					sort-key="status"
					:active-key="sortKey"
					:direction="sortDirection"
					@sort="setUserSort"
				/>
			</template>
			<template #user-cell="{ row }">
				<span data-testid="name-cell">{{ row.original.displayName || "Kein Name" }}</span>
			</template>
			<template #roles-cell="{ row }">
				<span data-testid="role-cell">{{ row.original.customClaims?.admin ? "Admin" : "andere" }}</span>
			</template>
			<template #status-cell="{ row }">
				<span data-testid="status-cell">{{ row.original.disabled ? "Deaktiviert" : "Aktiv" }}</span>
			</template>
			<template #actions-cell>
				<span data-testid="actions-cell">…</span>
			</template>
		</UTable>
	</div>
</template>
