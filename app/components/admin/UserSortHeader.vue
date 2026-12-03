<script lang="ts" setup>
import type { AdminUserSortKey, SortDirection } from "~/utils/adminUserSort";

const props = defineProps<{
	label: string;
	sortKey: AdminUserSortKey;
	activeKey: AdminUserSortKey;
	direction: SortDirection;
}>();

const emit = defineEmits<{
	sort: [key: AdminUserSortKey];
}>();

const isActive = computed(() => props.activeKey === props.sortKey);

const ariaSort = computed(() => {
	if (!isActive.value) return "none";
	return props.direction === "asc" ? "ascending" : "descending";
});

const icon = computed(() => {
	if (!isActive.value) return "i-lucide-arrow-up-down";
	return props.direction === "asc" ? "i-lucide-arrow-up" : "i-lucide-arrow-down";
});

const ariaLabel = computed(() => {
	if (!isActive.value) {
		return `${props.label}, nicht sortiert, klicken zum Sortieren`;
	}
	return props.direction === "asc"
		? `${props.label}, aufsteigend sortiert`
		: `${props.label}, absteigend sortiert`;
});

const buttonRef = ref<HTMLButtonElement | null>(null);

function syncAriaSort() {
	const th = buttonRef.value?.closest("th");
	if (th) {
		th.setAttribute("aria-sort", ariaSort.value);
	}
}

onMounted(syncAriaSort);
watch(ariaSort, async () => {
	await nextTick();
	syncAriaSort();
}, { immediate: true });
</script>

<template>
	<button
		ref="buttonRef"
		type="button"
		class="inline-flex cursor-pointer items-center gap-1 rounded-sm uppercase tracking-wider transition-colors hover:text-[var(--app-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-text)]/40 focus-visible:ring-offset-2"
		:aria-label="ariaLabel"
		@click="emit('sort', sortKey)"
	>
		{{ label }}
		<UIcon
			:name="icon"
			class="h-3.5 w-3.5 shrink-0"
			:class="isActive ? 'text-[var(--app-text)]' : 'opacity-40'"
		/>
	</button>
</template>
