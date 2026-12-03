<script setup lang="ts">
import type { Home, HomeFile } from "~/types";
import { canPreviewFile, getFileIcon, getFileIconColor } from "~/utils/fileTypes";
import { isSameOrder, movePhoto as moveItem } from "~/utils/photoOrder";
import { openAfterAsyncNavigation } from "~/utils/openSignedFile";
import FilePreviewModal from "~/components/documents/FilePreviewModal.vue";
import {
	UPLOAD_CONCURRENCY,
	createByteProgress,
	enqueueDocumentProcessing,
	findOversizedFiles,
	formatMegabytes,
	readFileAsDataUrl,
	runWithConcurrency,
	uploadJsonWithProgress,
} from "~/utils/uploadQueue";

const props = defineProps<{
	home: Home;
	privacy?: "shared" | "private";
}>();

const emit = defineEmits<{
	refresh: [];
}>();

const { getFreshToken } = useAuthReady();
const toast = useToast();
const { t } = useI18n();
const isPrivate = computed(() => props.privacy === "private");
const visibleFiles = computed(() => isPrivate.value ? (props.home.privateFiles || []) : (props.home.files || []));
const targetPrivacy = computed<"shared" | "private">(() => isPrivate.value ? "shared" : "private");
const dragOverZone = ref(false);
const movingFileId = ref<string | null>(null);
const draggedIndex = ref<number | null>(null);
const dragOverIndex = ref<number | null>(null);

/* -------------------------------- Ordering -------------------------------- */

// Local copy so a reorder only moves existing rows: no refetch and no scroll jump.
// The server is updated in the background; incoming props are ignored while a
// save is in flight, otherwise a parent refresh would revert the drag.
const orderedFiles = ref<HomeFile[]>([...visibleFiles.value]);
const fileIds = (files: readonly HomeFile[]) => files.map((file) => file.id);

type OrderStatus = "idle" | "saving" | "saved";
const orderStatus = ref<OrderStatus>("idle");

const SAVE_DEBOUNCE_MS = 700;
const SAVED_BADGE_MS = 2000;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let savedBadgeTimer: ReturnType<typeof setTimeout> | null = null;
let confirmedIds = fileIds(orderedFiles.value);

const hasUnsavedOrder = () => saveTimer !== null || orderStatus.value === "saving";

watch(visibleFiles, (files) => {
	if (hasUnsavedOrder()) return;

	const next = [...files];
	if (isSameOrder(fileIds(next), fileIds(orderedFiles.value))) return;

	orderedFiles.value = next;
	confirmedIds = fileIds(next);
}, { deep: true });

const flushOrder = async () => {
	saveTimer = null;
	const nextIds = fileIds(orderedFiles.value);

	if (isSameOrder(nextIds, confirmedIds)) {
		orderStatus.value = "idle";
		return;
	}

	const rollbackTo = [...orderedFiles.value];

	try {
		orderStatus.value = "saving";
		await $fetch(`/api/homes/${props.home.id}/files/reorder`, {
			method: "POST",
			headers: { Authorization: `Bearer ${await getFreshToken()}` },
			body: {
				fileIds: nextIds,
				private: isPrivate.value,
			},
		});

		confirmedIds = nextIds;
		orderStatus.value = "saved";

		if (savedBadgeTimer) clearTimeout(savedBadgeTimer);
		savedBadgeTimer = setTimeout(() => {
			if (orderStatus.value === "saved") orderStatus.value = "idle";
		}, SAVED_BADGE_MS);
	} catch (e: unknown) {
		orderedFiles.value = rollbackTo;
		orderStatus.value = "idle";
		toast.add({ title: t("homes.files.toasts.orderFailed"), description: getFetchError(e), color: "error" });
	}
};

/** Sends a pending reorder now, so uploads, moves and deletes never race with it. */
const flushPendingOrder = async () => {
	if (!saveTimer) return;

	clearTimeout(saveTimer);
	await flushOrder();
};

const applyOrder = (nextFiles: HomeFile[]) => {
	if (isSameOrder(fileIds(nextFiles), fileIds(orderedFiles.value))) return;

	orderedFiles.value = nextFiles;

	if (saveTimer) clearTimeout(saveTimer);
	saveTimer = setTimeout(() => { void flushOrder(); }, SAVE_DEBOUNCE_MS);
};

const moveFileTo = (from: number, to: number) => applyOrder(moveItem(orderedFiles.value, from, to));

onBeforeUnmount(() => {
	if (savedBadgeTimer) clearTimeout(savedBadgeTimer);
	if (!saveTimer) return;

	clearTimeout(saveTimer);
	void flushOrder();
});

const uploading = ref(false);
const uploadProgress = ref(0);
const uploadTotal = ref(0);
const uploadCurrent = ref(0);
const uploadedBytesLabel = ref("");

const formatFileSize = (bytes: number) => {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const getMoveActionLabel = (nextVisibility: "shared" | "private") => {
	return nextVisibility === "private"
		? t("homes.files.actions.moveToPrivate")
		: t("homes.files.actions.moveToShared");
};

const uploadFileList = async (fileArray: File[]) => {
	const oversizedFiles = findOversizedFiles(fileArray);
	if (oversizedFiles.length > 0) {
		toast.add({ title: t("homes.files.toasts.maxSize"), description: oversizedFiles.map((file) => file.name).join(", "), color: "error" });
		return;
	}
	if (!fileArray.length) return;

	await flushPendingOrder();

	uploading.value = true;
	uploadTotal.value = fileArray.length;
	uploadCurrent.value = 0;
	uploadProgress.value = 0;
	const progress = createByteProgress(fileArray.map((file) => file.size));
	uploadedBytesLabel.value = t("homes.files.uploadedBytes", { loaded: formatMegabytes(0), total: formatMegabytes(progress.totalBytes()) });
	const refreshProgress = () => {
		uploadProgress.value = progress.percent();
		uploadedBytesLabel.value = t("homes.files.uploadedBytes", {
			loaded: formatMegabytes(progress.loadedBytes()),
			total: formatMegabytes(progress.totalBytes()),
		});
	};
	const authToken = await getFreshToken();
	const processUrl = `/api/homes/${props.home.id}/files/process`;

	const results = await runWithConcurrency(fileArray, UPLOAD_CONCURRENCY, async (file, index) => {
		try {
			const base64 = await readFileAsDataUrl(file);
			const record = await uploadJsonWithProgress<HomeFile>(`/api/homes/${props.home.id}/files/upload`, {
				file: base64,
				name: file.name,
				type: file.type,
				size: file.size,
				lastModified: file.lastModified,
				private: isPrivate.value,
			}, {
				headers: { Authorization: `Bearer ${authToken}` },
				onProgress: (fraction) => {
					progress.update(index, fraction);
					refreshProgress();
				},
			});

			// OCR and translation run after the upload, one request at a time (#39).
			if (record?.id) {
				void enqueueDocumentProcessing(() => $fetch(processUrl, {
					method: "POST",
					headers: { Authorization: `Bearer ${authToken}` },
					body: { fileId: record.id },
				})).catch((e: unknown) => console.warn(`Processing ${file.name} failed:`, e));
			}
			return record;
		} catch (e: unknown) {
			console.error(`Failed to upload ${file.name}:`, e);
			throw e;
		} finally {
			progress.complete(index);
			uploadCurrent.value++;
			refreshProgress();
		}
	});

	const successCount = results.filter((result) => result.status === "fulfilled").length;
	const errorCount = results.length - successCount;

	uploading.value = false;

	if (successCount > 0) {
		toast.add({
			title: t("homes.files.toasts.uploaded", { count: successCount }),
			color: "success",
		});
		emit("refresh");
	}

	if (errorCount > 0) {
		const firstError = results.find((result) => result.status === "rejected") as PromiseRejectedResult | undefined;
		toast.add({
			title: t("homes.files.toasts.uploadFailed", { count: errorCount }),
			description: firstError ? getFetchError(firstError.reason) : undefined,
			color: "error",
		});
	}
};

const uploadFiles = async (event: Event) => {
	const target = event.target as HTMLInputElement;
	const files = target.files;
	if (!files || files.length === 0) return;

	await uploadFileList(Array.from(files));
	target.value = "";
};

const moveFile = async (file: HomeFile, nextVisibility: "shared" | "private") => {
	if ((file.visibility || "shared") === nextVisibility) return;

	await flushPendingOrder();

	try {
		movingFileId.value = file.id;
		await $fetch(`/api/homes/${props.home.id}/files/move`, {
			method: "POST",
			headers: { Authorization: `Bearer ${await getFreshToken()}` },
			body: {
				fileId: file.id,
				targetVisibility: nextVisibility,
			},
		});
		toast.add({
			title: t("homes.files.toasts.moved", {
				target: nextVisibility === "private"
					? t("homes.files.destinations.private")
					: t("homes.files.destinations.shared"),
			}),
			color: "success",
		});
		emit("refresh");
	} catch (e: unknown) {
		toast.add({ title: t("homes.files.toasts.moveFailed"), description: getFetchError(e), color: "error" });
	} finally {
		movingFileId.value = null;
	}
};

const handleDragStart = (event: DragEvent, file: HomeFile, index: number) => {
	draggedIndex.value = index;
	if (!event.dataTransfer) return;
	event.dataTransfer.effectAllowed = "move";
	event.dataTransfer.setData("application/x-home-file", JSON.stringify({
		fileId: file.id,
		visibility: file.visibility || (isPrivate.value ? "private" : "shared"),
	}));
};

const handleDragOver = (index: number) => {
	if (draggedIndex.value === null) return;
	dragOverIndex.value = index;
};

const handleReorderDrop = (index: number) => {
	const from = draggedIndex.value;
	draggedIndex.value = null;
	dragOverIndex.value = null;

	if (from === null || from === index) return;
	moveFileTo(from, index);
};

const handleDragEnd = () => {
	draggedIndex.value = null;
	dragOverIndex.value = null;
};

const handleDrop = async (event: DragEvent) => {
	dragOverZone.value = false;
	handleDragEnd();

	const droppedFiles = event.dataTransfer?.files;
	if (droppedFiles && droppedFiles.length > 0) {
		await uploadFileList(Array.from(droppedFiles));
		return;
	}

	const payload = event.dataTransfer?.getData("application/x-home-file");
	if (!payload) return;

	try {
		const parsed = JSON.parse(payload) as { fileId?: string; visibility?: "shared" | "private" };
		if (!parsed.fileId || !parsed.visibility || parsed.visibility === (isPrivate.value ? "private" : "shared")) {
			return;
		}

		const file = [...(props.home.files || []), ...(props.home.privateFiles || [])].find((entry) => entry.id === parsed.fileId);
		if (!file) return;

		await moveFile(file, isPrivate.value ? "private" : "shared");
	} catch {
		// Ignore malformed drag payloads.
	}
};

const deleteFile = async (file: HomeFile) => {
	if (!confirm(t("homes.files.confirmDelete", { name: file.name }))) return;

	await flushPendingOrder();

	try {
		await $fetch(`/api/homes/${props.home.id}/files/delete`, {
			method: "POST",
			headers: { Authorization: `Bearer ${await getFreshToken()}` },
			body: { fileId: file.id, private: isPrivate.value },
		});
		toast.add({ title: t("homes.files.toasts.deleted"), color: "success" });
		emit("refresh");
	} catch (e: unknown) {
		toast.add({ title: t("homes.files.toasts.deleteFailed"), description: getFetchError(e), color: "error" });
	}
};

const requestFileUrl = async (file: HomeFile) => {
	const response = await $fetch<{ url: string }>(`/api/homes/${props.home.id}/files/download`, {
		headers: { Authorization: `Bearer ${await getFreshToken()}` },
		query: { fileId: file.id, private: isPrivate.value ? "true" : "false" },
	});

	return response.url;
};

const downloadFile = async (file: HomeFile) => {
	try {
		await openAfterAsyncNavigation(() => requestFileUrl(file));
	} catch (e: unknown) {
		toast.add({ title: t("homes.files.toasts.downloadFailed"), description: getFetchError(e), color: "error" });
	}
};

/* ---------------------------------- Rename --------------------------------- */

const renameTarget = ref<HomeFile | null>(null);
const renameValue = ref("");
const isRenaming = ref(false);

const isRenameModalOpen = computed({
	get: () => renameTarget.value !== null,
	set: (open: boolean) => {
		if (!open) renameTarget.value = null;
	},
});

const canSubmitRename = computed(() => {
	const value = renameValue.value.trim();
	return value.length > 0 && value !== renameTarget.value?.name;
});

const openRename = (file: HomeFile) => {
	renameTarget.value = file;
	renameValue.value = file.name;
};

const submitRename = async () => {
	const file = renameTarget.value;
	if (!file || !canSubmitRename.value) return;

	await flushPendingOrder();

	try {
		isRenaming.value = true;
		await $fetch(`/api/homes/${props.home.id}/files/rename`, {
			method: "POST",
			headers: { Authorization: `Bearer ${await getFreshToken()}` },
			body: { fileId: file.id, name: renameValue.value.trim() },
		});
		toast.add({ title: t("homes.files.toasts.renamed"), color: "success" });
		renameTarget.value = null;
		emit("refresh");
	} catch (e: unknown) {
		toast.add({ title: t("homes.files.toasts.renameFailed"), description: getFetchError(e), color: "error" });
	} finally {
		isRenaming.value = false;
	}
};

/* --------------------------------- Preview --------------------------------- */

const previewFile = ref<HomeFile | null>(null);
const previewUrl = ref("");
const previewLoading = ref(false);

/** Types the browser can render inline; everything else offers a download instead. */
const canPreview = (file: HomeFile) => canPreviewFile(file.type);

const openPreview = async (file: HomeFile) => {
	previewFile.value = file;
	previewUrl.value = "";
	previewLoading.value = true;

	try {
		previewUrl.value = await requestFileUrl(file);
	} catch (e: unknown) {
		previewFile.value = null;
		toast.add({ title: t("homes.files.toasts.previewFailed"), description: getFetchError(e), color: "error" });
	} finally {
		previewLoading.value = false;
	}
};

const closePreview = () => {
	previewFile.value = null;
	previewUrl.value = "";
};
</script>

<template>
	<div class="space-y-6">
		<!-- Upload area -->
		<label class="block cursor-pointer">
			<div
				class="border-2 border-dashed rounded-2xl p-8 text-center transition-all"
				:class="uploading || dragOverZone
					? 'border-primary bg-primary-50 dark:bg-primary-900/20'
					: 'border-stone-200 dark:border-stone-700 hover:border-primary'"
				@dragover.prevent="dragOverZone = true"
				@dragleave.prevent="dragOverZone = false"
				@drop.prevent="handleDrop"
			>
				<div v-if="uploading" class="space-y-3">
					<div class="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
					<p class="text-stone-600 dark:text-stone-400">
						{{ t("homes.files.uploading", { current: uploadCurrent, total: uploadTotal }) }}
					</p>
					<div class="w-full max-w-xs mx-auto">
						<UProgress :model-value="uploadProgress" color="primary" size="sm" />
					</div>
					<p class="text-xs text-stone-400 tabular-nums">{{ uploadedBytesLabel }} · {{ uploadProgress }}%</p>
				</div>
				<div v-else class="space-y-3">
					<UIcon name="i-lucide-upload-cloud" class="w-10 h-10 mx-auto text-stone-400" />
					<p class="text-stone-600 dark:text-stone-400 font-medium">{{ t("homes.files.clickToUpload") }}</p>
					<p class="text-sm text-stone-400">{{ t("homes.files.supportedFormats") }}</p>
					<p class="text-xs text-stone-400">
						{{ isPrivate ? t("homes.files.privateHint") : t("homes.files.multiUpload") }}
					</p>
					<p class="text-xs text-stone-400">
						{{ t("homes.files.dragHint", { target: isPrivate ? t("homes.files.destinations.private") : t("homes.files.destinations.shared") }) }}
					</p>
				</div>
			</div>
			<input type="file" multiple class="hidden" :disabled="uploading" @change="uploadFiles" />
		</label>

		<!-- File list -->
		<div v-if="orderedFiles.length" class="space-y-3">
			<div class="flex items-center gap-2 text-sm text-stone-500">
				<UIcon name="i-lucide-move" class="w-4 h-4 shrink-0" />
				<span>{{ t("homes.files.reorderHint") }}</span>
				<span
					v-if="orderStatus !== 'idle'"
					class="inline-flex items-center gap-1.5 transition-opacity"
					:class="orderStatus === 'saved' ? 'text-emerald-600 dark:text-emerald-400' : ''"
				>
					<UIcon
						:name="orderStatus === 'saving' ? 'i-lucide-loader-circle' : 'i-lucide-check'"
						class="w-4 h-4"
						:class="orderStatus === 'saving' ? 'animate-spin' : ''"
					/>
					{{ orderStatus === "saving" ? t("homes.files.orderSaving") : t("homes.files.toasts.orderSaved") }}
				</span>
			</div>
			<div
				v-for="(file, index) in orderedFiles"
				:key="file.id"
				draggable="true"
				class="flex items-start gap-4 p-4 bg-white dark:bg-stone-800 rounded-xl border border-stone-100 dark:border-stone-700 group transition-all"
				:class="{
					'opacity-40': draggedIndex === index,
					'ring-2 ring-primary ring-offset-2 dark:ring-offset-stone-900': dragOverIndex === index && draggedIndex !== index,
				}"
				@dragstart="handleDragStart($event, file, index)"
				@dragover.prevent="handleDragOver(index)"
				@drop.prevent="handleReorderDrop(index)"
				@dragend="handleDragEnd"
			>
				<div class="flex shrink-0 flex-col gap-1">
					<UButton
						color="neutral"
						variant="ghost"
						size="xs"
						icon="i-lucide-chevron-up"
						:disabled="index === 0"
						:title="t('homes.files.moveEarlier')"
						:aria-label="t('homes.files.moveEarlier')"
						@click="moveFileTo(index, index - 1)"
					/>
					<UButton
						color="neutral"
						variant="ghost"
						size="xs"
						icon="i-lucide-chevron-down"
						:disabled="index === orderedFiles.length - 1"
						:title="t('homes.files.moveLater')"
						:aria-label="t('homes.files.moveLater')"
						@click="moveFileTo(index, index + 1)"
					/>
				</div>
				<div class="p-2 bg-stone-50 dark:bg-stone-700 rounded-lg shrink-0">
					<UIcon :name="getFileIcon(file.type)" class="w-6 h-6" :class="getFileIconColor(file.type)" />
				</div>
				<button
					v-if="canPreview(file)"
					class="flex-1 min-w-0 text-left"
					@click="openPreview(file)"
				>
					<p class="font-medium leading-snug break-words hover:text-primary transition-colors">{{ file.name }}</p>
					<p class="text-sm text-stone-500">{{ formatFileSize(file.size) }}</p>
				</button>
				<div v-else class="flex-1 min-w-0">
					<p class="font-medium leading-snug break-words">{{ file.name }}</p>
					<p class="text-sm text-stone-500">{{ formatFileSize(file.size) }}</p>
				</div>
				<!-- Always visible on touch devices, revealed on hover from md upwards. -->
				<div class="flex shrink-0 items-center gap-1 sm:gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
					<UButton
						v-if="canPreview(file)"
						variant="ghost"
						color="neutral"
						icon="i-lucide-eye"
						size="sm"
						:title="t('homes.files.actions.preview')"
						:aria-label="t('homes.files.actions.preview')"
						@click="openPreview(file)"
					/>
					<UButton
						variant="ghost"
						color="neutral"
						icon="i-lucide-pencil"
						size="sm"
						:title="t('homes.files.actions.rename')"
						:aria-label="t('homes.files.actions.rename')"
						@click="openRename(file)"
					/>
					<UButton
						variant="ghost"
						color="neutral"
						icon="i-lucide-download"
						size="sm"
						:title="t('homes.files.actions.download')"
						:aria-label="t('homes.files.actions.download')"
						@click="downloadFile(file)"
					/>
					<UButton
						variant="ghost"
						color="neutral"
						:icon="isPrivate ? 'i-lucide-lock-open' : 'i-lucide-lock'"
						size="sm"
						:loading="movingFileId === file.id"
						:title="getMoveActionLabel(targetPrivacy)"
						:aria-label="getMoveActionLabel(targetPrivacy)"
						@click="moveFile(file, targetPrivacy)"
					/>
					<UButton
						variant="ghost"
						color="error"
						icon="i-lucide-trash-2"
						size="sm"
						:title="t('documents.actions.delete')"
						:aria-label="t('documents.actions.delete')"
						@click="deleteFile(file)"
					/>
				</div>
			</div>
		</div>

		<!-- Empty state -->
		<div v-else class="text-center py-12 bg-stone-50 dark:bg-stone-800/50 rounded-2xl border border-dashed border-stone-200 dark:border-stone-700">
			<UIcon name="i-lucide-folder" class="w-10 h-10 mx-auto text-stone-300 mb-3" />
			<p class="text-stone-500">{{ t("homes.files.emptyTitle") }}</p>
			<p class="text-sm text-stone-400">
				{{ isPrivate ? t("homes.files.privateEmptyDescription") : t("homes.files.sharedEmptyDescription") }}
			</p>
		</div>

		<!-- Rename -->
		<UModal v-model:open="isRenameModalOpen" :title="t('homes.files.rename.title')">
			<template #body>
				<UFormField :label="t('homes.files.rename.label')">
					<UInput
						v-model="renameValue"
						class="w-full"
						autofocus
						:placeholder="renameTarget?.name"
						@keydown.enter.prevent="submitRename()"
					/>
				</UFormField>
			</template>
			<template #footer>
				<div class="flex w-full justify-end gap-2">
					<UButton variant="ghost" color="neutral" @click="isRenameModalOpen = false">
						{{ t("editor.cancel") }}
					</UButton>
					<UButton
						color="primary"
						:disabled="!canSubmitRename"
						:loading="isRenaming"
						@click="submitRename()"
					>
						{{ t("homes.files.rename.submit") }}
					</UButton>
				</div>
			</template>
		</UModal>

		<!-- Preview -->
		<FilePreviewModal
			:file="previewFile"
			:url="previewUrl"
			:loading="previewLoading"
			@close="closePreview()"
			@download="previewFile && downloadFile(previewFile)"
		/>
	</div>
</template>
