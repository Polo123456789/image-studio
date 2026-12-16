import { trackStudioGeneration } from '../utils/studio-regenerations'
import type {
	StudioConcept,
	StudioDiscardBadConceptsResponse,
	StudioCreativeStylePauseResponse,
	StudioConceptFormat,
	StudioConceptListMutationResponse,
	StudioConceptMutationResponse,
	StudioConceptResponse,
	StudioProjectResponse,
	StudioVariant,
	StudioFinalizationStrategy,
} from "../../shared/types/studio";

import type { StudioReviewEntry } from "../utils/studio-review";

import { usesStudioPreview } from "#shared/utils/studio-generation";
import { activeStudioExportImages, selectStudioExportImages, type StudioExportScope } from "#shared/studio-export";

interface ConceptMutationOptions {
	persist?: boolean;
}

export async function useStudioConceptEditor() {
	const route = useRoute();
	const router = useRouter();
	const { notify, requestPermission } = useNotifications();
	const { regenerationTasks, runRegeneration } = useStudioRegenerations();
	const handledRetries = new Set<string>();
	const {
		dotState,
		projectSlug,
		brief,
		concepts,
		pausedCreativeStyles,
		hasGeneratedConcepts,
		confirmedReviewRatings,
		isGeneratingConcepts,
		generationMessage,
		setProject,
	} = useStudioSession();

	const usesPreview = computed(() => usesStudioPreview(brief.value.resolution));
	const finalizationStrategies = ref<Record<string, StudioFinalizationStrategy>>({});
	const finalizingKeys = ref<Record<string, boolean>>({});
	const generationErrors = ref<Record<string, string>>({});
	const pending = ref(isGeneratingConcepts.value && !concepts.value.length);
	const initialLoadError = ref("");
	const sessionError = ref("");
	const variantLoadingKeys = ref<Record<string, boolean>>({});
	const pendingFormatsLoading = ref<Record<string, boolean>>({});
	const conceptMutationQueue = ref<Record<string, Promise<void>>>({});
	const promptDrafts = ref<Record<string, string>>({});
	const promptModalConceptId = ref<string | null>(null);
	const modalPromptDraft = ref("");
	const moreConceptCount = ref(1);
	const loadingMoreConcepts = ref(false);
	const moreConceptError = ref("");
	const loadingExport = ref(false);
	const discardingBadConcepts = ref(false);
	const discardBadError = ref("");
	const stylePauseSaving = ref(false);
	const extraConceptCounts = [1, 2, 3, 4];
	const focusedConceptId = ref<string | null>(null);
	const routeParamSlug = computed(() =>
		typeof route.params.slug === "string" ? route.params.slug : "",
	);
	const routeProjectSlug = computed(
		() => routeParamSlug.value || projectSlug.value,
	);

	if (!routeProjectSlug.value) {
		await router.replace("/studio");
	}

	if (routeParamSlug.value) {
		try {
			const response = await $fetch<StudioProjectResponse>(
				`/api/studio/projects/${routeProjectSlug.value}`,
			);
			setProject(response.project);
		} catch (error) {
			initialLoadError.value = getRequestErrorMessage(error, "No se pudo cargar el proyecto.");
			pending.value = false;
			isGeneratingConcepts.value = false;
			generationMessage.value = "";
		}
	}

	if (concepts.value.length) {
		isGeneratingConcepts.value = false;
		generationMessage.value = "";
	}

	const review = useStudioReview(concepts, routeProjectSlug, regenerateReviewEntry, entry => dotState.value !== "running" && !isConceptGenerating(entry.conceptId), confirmedReviewRatings);

	void ensureInitialConcepts();
	syncPromptDrafts(concepts.value);

	watch(
		concepts,
		(nextConcepts) => {
			syncPromptDrafts(nextConcepts);
		},
		{ deep: true },
	);

	watch(
		() => [route.query.concept, route.query.ratio, route.query.variant, route.query.taskFocus],
		async () => {
			await applyLibraryFocusFromRoute();
			const retryId = typeof route.query.retryRegeneration === "string" ? route.query.retryRegeneration : "";
			if (!dotState.value && retryId && !handledRetries.has(retryId)) {
				handledRetries.add(retryId);
				// Consume the click intent so Back/Forward cannot resend a paid generation.
				void router.replace({ query: { ...route.query, retryRegeneration: undefined } });
				void retryRegenerationTask(retryId);
			}
		},
		{ immediate: true },
	);

	const exportHasReviews = computed(() => activeStudioExportImages(concepts.value).some(image => image.variant.reviewRating));
	const exportCounts = computed(() => ({
		good: selectStudioExportImages(concepts.value, 'good').length,
		mixed: selectStudioExportImages(concepts.value, 'mixed').length,
		all: selectStudioExportImages(concepts.value, 'all').length,
	}));
	const hasExportableConcepts = computed(() => exportCounts.value.all > 0);

	const promptModalConcept = computed(() => {
		return (
			concepts.value.find(
				(concept) => concept.id === promptModalConceptId.value,
			) || null
		);
	});

	const canEditPromptInModal = computed(() => {
		if (!promptModalConcept.value) {
			return false;
		}

		return Boolean(selectedFormat(promptModalConcept.value));
	});

	const promptModalDescription = computed(() => {
		if (!promptModalConcept.value) {
			return "";
		}

		const format = selectedFormat(promptModalConcept.value);

		if (!format) {
			return "";
		}

		return format.variants.length
			? "Edita el prompt del formato. Se usara en la siguiente regeneracion."
			: "Edita el prompt antes de generar este formato.";
	});

	async function ensureInitialConcepts() {
    if (dotState.value) { pending.value = false; isGeneratingConcepts.value = false; generationMessage.value = ""; return; }
		if (
			initialLoadError.value ||
			concepts.value.length ||
			hasGeneratedConcepts.value ||
			!brief.value.projectName ||
			!routeProjectSlug.value
		) {
			return;
		}

		pending.value = true;
		initialLoadError.value = "";
		isGeneratingConcepts.value = true;
		generationMessage.value =
			"Gemini esta redactando conceptos base para este brief.";

		try {
			generationMessage.value =
				"Generando conceptos y el primer arte de cada propuesta...";
			const response = await $fetch<StudioConceptResponse>(
				"/api/studio/concepts",
				{
					method: "POST",
					body: {
						projectSlug: routeProjectSlug.value,
						brief: brief.value,
					},
				},
			);

			review.recordReviewBatch(response.concepts);
			concepts.value = response.concepts;
			hasGeneratedConcepts.value = true;
			notifyGeneratedBatch(response.concepts);
			generationMessage.value = "";
			isGeneratingConcepts.value = false;
		} catch (error) {
			initialLoadError.value = getRequestErrorMessage(
				error,
				"No pudimos generar los conceptos iniciales. Intenta nuevamente.",
			);
			generationMessage.value = "";
			isGeneratingConcepts.value = false;
		} finally {
			pending.value = false;
		}
	}

	function notifyGeneratedBatch(generatedConcepts: StudioConcept[]) {
		const count = generatedConcepts.filter(concept =>
			concept.formats.some(format => format.variants.some(variant => Boolean(variant.imageUrl))),
		).length;
		const failed = generatedConcepts.length - count;
		void notify(
			`${brief.value.projectName || "Proyecto"}: tanda terminada. ${count} ${count === 1 ? "imagen generada" : "imágenes generadas"}.${failed ? ` ${failed} ${failed === 1 ? "imagen no se pudo generar" : "imágenes no se pudieron generar"}.` : ""}`,
			`/studio/${routeProjectSlug.value}/concepts`,
		);
	}

	function syncPromptDrafts(nextConcepts: StudioConcept[]) {
		const drafts = { ...promptDrafts.value };

		nextConcepts.forEach((concept) => {
			const format = selectedFormat(concept);

			if (!drafts[concept.id]) {
				drafts[concept.id] = format?.promptDraft || "";
			}
		});

		promptDrafts.value = drafts;
	}

	async function applyLibraryFocusFromRoute() {
		const conceptId =
			typeof route.query.concept === "string" ? route.query.concept : "";
		const ratio =
			typeof route.query.ratio === "string" ? route.query.ratio : "";
		const variantId =
			typeof route.query.variant === "string" ? route.query.variant : "";

		if (!conceptId) {
			focusedConceptId.value = null;
			return;
		}

		const concept = concepts.value.find((item) => item.id === conceptId);

		if (!concept) {
			return;
		}

		focusedConceptId.value = conceptId;

		if (ratio && concept.formats.some((format) => format.ratio === ratio)) {
			selectRatio(conceptId, ratio);
		}

		if (ratio && variantId) {
			const format = concept.formats.find((item) => item.ratio === ratio);

			if (format?.variants.some((variant) => variant.id === variantId)) {
				selectVariant(conceptId, ratio, variantId, { persist: false });
			}
		}

		await nextTick();
		document
			.getElementById(`concept-${conceptId}`)
			?.scrollIntoView({ behavior: "smooth", block: "start" });
	}

	function selectedFormat(
		concept: StudioConcept,
	): StudioConceptFormat | undefined {
		return concept.formats.find(
			(format) => format.ratio === concept.selectedRatio,
		);
	}

	function activeVariant(concept: StudioConcept): StudioVariant | undefined {
		const format = selectedFormat(concept);

		return format?.variants.find(
			(variant) => variant.id === format.activeVariantId,
		);
	}

	function activeVariantForFormat(
		format: StudioConceptFormat,
	): StudioVariant | undefined {
		return format.variants.find(
			(variant) => variant.id === format.activeVariantId,
		);
	}

	function activeVariantsByRatio(concept: StudioConcept) {
		return Object.fromEntries(
			concept.formats.map((format) => [
				format.ratio,
				activeVariantForFormat(format),
			]),
		);
	}

	function createFormatKey(conceptId: string, ratio: string) {
		return `${conceptId}:${ratio}`;
	}

	function setLoadingKey(
		target: typeof variantLoadingKeys,
		key: string,
		value: boolean,
	) {
		target.value = value
			? { ...target.value, [key]: true }
			: Object.fromEntries(
					Object.entries(target.value).filter(([entryKey]) => entryKey !== key),
				);
	}

	function updateConcept(
		conceptId: string,
		updater: (concept: StudioConcept) => StudioConcept,
	) {
		concepts.value = concepts.value.map((concept) =>
			concept.id === conceptId ? updater(concept) : concept,
		);
	}

	function replaceConcept(nextConcept: StudioConcept) {
		review.recordReviewBatch([nextConcept]);
		updateConcept(nextConcept.id, (currentConcept) => {
			const selectedRatio = nextConcept.formats.some(
				(format) => format.ratio === currentConcept.selectedRatio,
			)
				? currentConcept.selectedRatio
				: nextConcept.selectedRatio;

			return {
				...review.mergeReviewConcept(nextConcept),
				selectedRatio,
			};
		});
	}

	function enqueueConceptMutation(
		conceptId: string,
		task: () => Promise<void>,
	) {
		const currentTask =
			conceptMutationQueue.value[conceptId] || Promise.resolve();
		const nextTask = currentTask.catch(() => undefined).then(task);

		conceptMutationQueue.value = {
			...conceptMutationQueue.value,
			[conceptId]: nextTask,
		};

		return nextTask.finally(() => {
			if (conceptMutationQueue.value[conceptId] !== nextTask) {
				return;
			}

			conceptMutationQueue.value = Object.fromEntries(
				Object.entries(conceptMutationQueue.value).filter(
					([key]) => key !== conceptId,
				),
			);
		});
	}

	function enqueueBackgroundMutation(conceptId: string, task: () => Promise<void>) {
		sessionError.value = "";
		void enqueueConceptMutation(conceptId, task).catch((error) => {
			sessionError.value = getRequestErrorMessage(error, "No se pudo guardar el cambio.");
		});
	}

	function isVariantLoading(conceptId: string, ratio: string) {
		return Boolean(variantLoadingKeys.value[createFormatKey(conceptId, ratio)]) || regenerationTasks.value.some(task => task.status === "running" && task.request.projectSlug === routeProjectSlug.value && task.request.conceptId === conceptId && task.request.ratio === ratio);
	}

	function isPendingFormatsLoading(conceptId: string) {
		return Boolean(pendingFormatsLoading.value[conceptId]);
	}

	function selectRatio(conceptId: string, ratio: string) {
		updateConcept(conceptId, (concept) => {
			const format = concept.formats.find((item) => item.ratio === ratio);

			promptDrafts.value[concept.id] = format?.promptDraft || "";

			return {
				...concept,
				selectedRatio: ratio,
			};
		});
	}

	function cycleRatio(conceptId: string) {
		const concept = concepts.value.find((item) => item.id === conceptId);

		if (!concept) {
			return;
		}

		const currentIndex = concept.formats.findIndex(
			(format) => format.ratio === concept.selectedRatio,
		);
		const nextIndex =
			currentIndex === concept.formats.length - 1 ? 0 : currentIndex + 1;

		selectRatio(
			conceptId,
			concept.formats[nextIndex]?.ratio || concept.selectedRatio,
		);
	}

	function resetPrompt(conceptId: string) {
		const concept = concepts.value.find((item) => item.id === conceptId);
		const format = concept ? selectedFormat(concept) : null;

		if (!concept || !format) {
			return;
		}

		promptDrafts.value[conceptId] = format.promptDraft;

		if (promptModalConceptId.value === conceptId) {
			modalPromptDraft.value = format.promptDraft;
		}
	}

	function selectVariant(
		conceptId: string,
		ratio: string,
		variantId: string,
		options: ConceptMutationOptions = {},
	) {
		updateConcept(conceptId, (concept) => ({
			...concept,
			selectedRatio: ratio,
			formats: concept.formats.map((format) => {
				if (format.ratio !== ratio) {
					return format;
				}

				const variant = format.variants.find((item) => item.id === variantId);
				promptDrafts.value[concept.id] = variant?.prompt || format.promptDraft;

				return {
					...format,
					activeVariantId: variantId,
				};
			}),
		}));

		if (options.persist !== false) {
			enqueueBackgroundMutation(conceptId, () =>
				persistSelectedVariant(conceptId, ratio, variantId),
			);
		}
	}

	function finalizationStrategy(conceptId: string, ratio: string) {
		return finalizationStrategies.value[createFormatKey(conceptId, ratio)] || 'reference';
	}

	function setFinalizationStrategy(conceptId: string, ratio: string, strategy: StudioFinalizationStrategy) {
		finalizationStrategies.value[createFormatKey(conceptId, ratio)] = strategy;
	}

	function isFinalizing(conceptId: string, ratio: string) {
		return Boolean(finalizingKeys.value[createFormatKey(conceptId, ratio)]);
	}

	function generationError(conceptId: string, ratio: string) {
		return generationErrors.value[createFormatKey(conceptId, ratio)] || '';
	}

	function isConceptGenerating(conceptId: string) {
		return isPendingFormatsLoading(conceptId) || concepts.value.find(item => item.id === conceptId)?.formats.some(format => isVariantLoading(conceptId, format.ratio)) || false;
	}

	async function finalizeVariant(conceptId: string) {
    if (dotState.value === "running") return;
		const generationSlug = routeProjectSlug.value;
		const concept = concepts.value.find(item => item.id === conceptId);
		const format = concept ? selectedFormat(concept) : undefined;
		const preview = format ? activeVariantForFormat(format) : undefined;
		if (!format || preview?.mode !== 'preview' || promptDrafts.value[conceptId] !== preview.prompt || isConceptGenerating(conceptId)) return;

		void requestPermission();
		const ratio = format.ratio;
		const loadingKey = createFormatKey(conceptId, ratio);
		const strategy = finalizationStrategy(conceptId, ratio);
		generationErrors.value[loadingKey] = '';
		setLoadingKey(variantLoadingKeys, loadingKey, true);
		setLoadingKey(finalizingKeys, loadingKey, true);
		try {
			await enqueueConceptMutation(conceptId, async () => {
				const response = await trackStudioGeneration(regenerationTasks, { projectSlug: generationSlug, conceptId, ratio, prompt: preview.prompt }, brief.value.projectName, concept!.title, 'final', () => $fetch<StudioConceptMutationResponse>('/api/studio/finalize-variant', {
					method: 'POST',
					body: { projectSlug: generationSlug, conceptId, ratio, previewVariantId: preview.id, strategy }
				}), response => {
 const items = [response.concept];
 const formats = items.flatMap(item => item.formats).filter(item => item.ratio === ratio);
 const errors = formats.filter(item => item.generationError);
 const previousIds = new Set(concept!.formats.flatMap(item => item.variants.map(variant => variant.id)));
 const variant = formats.flatMap(item => item.variants).find(item => item.imageUrl && !previousIds.has(item.id));
 const resultConcept = items.find(item => item.formats.some(format => format.variants.some(item => item.id === variant?.id))) || items[0];
 const resultFormat = resultConcept?.formats.find(format => format.variants.some(item => item.id === variant?.id));
 return { request: { projectSlug: generationSlug, conceptId: resultConcept?.id || '', ratio: resultFormat?.ratio || '', prompt: '' }, summary: `${formats.filter(format => format.variants.some(item => item.imageUrl)).length} formatos con imagen · ${errors.length} errores`, error: errors.map(item => item.generationError).join(' · ') || undefined, variantId: variant?.id, thumbnailUrl: variant?.thumbnailUrl || variant?.imageUrl };
});
				if (routeProjectSlug.value === generationSlug) replaceConcept(response.concept);
				const resultFormat = response.concept.formats.find(item => item.ratio === ratio);
				if (resultFormat?.variants.some(item => item.mode === 'final' && item.imageUrl && !format.variants.some(previous => previous.id === item.id))) {
					void notify(`Arte final 4K listo: ${response.concept.title} (${ratio}).`, `/studio/${generationSlug}/concepts?concept=${conceptId}&ratio=${encodeURIComponent(ratio)}`);
				}
			});
		} catch (error) {
			generationErrors.value[loadingKey] = getRequestErrorMessage(error, "No se pudo completar la generacion. Intenta nuevamente.");
		} finally {
			setLoadingKey(variantLoadingKeys, loadingKey, false);
			setLoadingKey(finalizingKeys, loadingKey, false);
		}
	}


	async function retryRegenerationTask(taskId: string) {
    if (dotState.value === "running") return;
		const task = regenerationTasks.value.find(item => item.id === taskId);
		if (!task || task.status !== 'error' || task.request.projectSlug !== routeProjectSlug.value || isConceptGenerating(task.request.conceptId)) {
			handledRetries.delete(taskId);
			if (task && isConceptGenerating(task.request.conceptId)) sessionError.value = 'Espera a que termine la generación de este concepto antes de reintentar.';
			return;
		}
		sessionError.value = "";
		const slug = task.request.projectSlug;
		const key = createFormatKey(task.request.conceptId, task.request.ratio);
		generationErrors.value[key] = "";
		if (task.request.sourceVariantId) review.clearRegenerationError(task.request.conceptId, task.request.ratio, task.request.sourceVariantId);
		setLoadingKey(variantLoadingKeys, key, true);
		try {
			await enqueueConceptMutation(task.request.conceptId, async () => {
				if (task.request.fromReview) {
					if (!task.request.sourceVariantId || !await review.reviewMarkRegenerationSourceBad(task.request.conceptId, task.request.ratio, task.request.sourceVariantId)) {
						throw new Error(review.reviewError.value || 'No se pudo guardar la evaluación antes de reintentar.');
					}
					if (routeProjectSlug.value !== slug) return;
				}
				const response = await runRegeneration(task.request, task.projectName, task.conceptTitle, task.id);
				if (routeProjectSlug.value === slug) replaceConcept(response.concept);
			});
		} catch (error) {
			generationErrors.value[key] = getRequestErrorMessage(error, 'No se pudo regenerar la imagen.');
		} finally {
			setLoadingKey(variantLoadingKeys, key, false);
			handledRetries.delete(taskId);
		}
	}

	async function regenerateReviewEntry(entry: StudioReviewEntry) {
    if (dotState.value === "running") return;
		const slug = routeProjectSlug.value;
		if (!slug || isConceptGenerating(entry.conceptId)) throw new Error("Este concepto ya se está regenerando.");
		const existingIds = new Set(concepts.value.find(concept => concept.id === entry.conceptId)?.formats.find(format => format.ratio === entry.ratio)?.variants.map(variant => variant.id));
		const key = createFormatKey(entry.conceptId, entry.ratio);
		setLoadingKey(variantLoadingKeys, key, true);
		void requestPermission();
		try {
			await enqueueConceptMutation(entry.conceptId, async () => {
				const response = await runRegeneration(
					{ projectSlug: slug, conceptId: entry.conceptId, ratio: entry.ratio, sourceVariantId: entry.variant.id, prompt: entry.variant.prompt, fromReview: true },
					brief.value.projectName, entry.conceptTitle
				);
				if (routeProjectSlug.value !== slug) return;
				replaceConcept(response.concept);
				const format = response.concept.formats.find(item => item.ratio === entry.ratio);
				if (!format?.variants.some(variant => variant.imageUrl && !existingIds.has(variant.id))) {
					throw new Error(format?.generationError || "No se pudo regenerar. La imagen conserva la evaluación mala.");
				}
				void notify(`Imagen regenerada: ${entry.conceptTitle} (${entry.ratio}).`, `/studio/${slug}/concepts`);
			});
		} finally {
			setLoadingKey(variantLoadingKeys, key, false);
		}
	}

	async function regenerateVariant(conceptId: string, targetSize?: '1K' | '2K' | '4K') {
    if (dotState.value === "running") return;
		const concept = concepts.value.find((item) => item.id === conceptId);
		const format = concept ? selectedFormat(concept) : null;

		if (!concept || !format || isConceptGenerating(conceptId)) {
			return;
		}

		void requestPermission();
		const loadingKey = createFormatKey(conceptId, concept.selectedRatio);

		generationErrors.value[loadingKey] = "";
		setLoadingKey(variantLoadingKeys, loadingKey, true);

		const slug = routeProjectSlug.value;
		const sourceVariantId = activeVariantForFormat(format)?.id;
		const prompt = promptDrafts.value[conceptId] || format.promptDraft;
		const ratio = concept.selectedRatio;
		try {
			await enqueueConceptMutation(conceptId, async () => {
				const response = await runRegeneration(
					{ projectSlug: slug, conceptId, ratio, prompt, targetSize, sourceVariantId },
					brief.value.projectName, concept.title
				);
				if (routeProjectSlug.value !== slug) return;

				replaceConcept(response.concept);
				const generatedFormat = response.concept.formats.find(item => item.ratio === ratio);
				const newVariant = generatedFormat?.variants.find(item =>
					item.imageUrl && !format.variants.some(previous => previous.id === item.id),
				);
				if (newVariant) {
					void notify(`Imagen regenerada: ${concept.title} (${ratio}).`, `/studio/${routeProjectSlug.value}/concepts?concept=${conceptId}&ratio=${encodeURIComponent(ratio)}`);
				}
			});
		} catch (error) {
			generationErrors.value[loadingKey] = getRequestErrorMessage(error, "No se pudo completar la generacion. Intenta nuevamente.");
		} finally {
			setLoadingKey(variantLoadingKeys, loadingKey, false);
		}
	}

	async function generatePendingFormats(conceptId: string) {
    if (dotState.value === "running") return;
		const generationSlug = routeProjectSlug.value;
		const concept = concepts.value.find((item) => item.id === conceptId);

		if (!concept || isConceptGenerating(conceptId)) {
			return;
		}

		const pendingRatios = new Set(concept.formats.filter(format => {
            const active = format.variants.find(item => item.id === format.activeVariantId);
            return usesPreview.value ? !active : active?.mode !== 'final';
        }).map(format => format.ratio));
		void requestPermission();
		pendingFormatsLoading.value = {
			...pendingFormatsLoading.value,
			[conceptId]: true,
		};

		const loadingKey = createFormatKey(conceptId, concept.selectedRatio);
		generationErrors.value[loadingKey] = '';
		try {
			await enqueueConceptMutation(conceptId, async () => {
				const response = await trackStudioGeneration(regenerationTasks, { projectSlug: generationSlug, conceptId, ratio: concept.selectedRatio, prompt: "" }, brief.value.projectName, concept.title, 'formats', () => $fetch<StudioConceptMutationResponse>(
					"/api/studio/generate-pending-formats",
					{
						method: "POST",
						body: {
							projectSlug: generationSlug,
							conceptId,
						},
					},
				), response => {
 const items = [response.concept];
 const formats = items.flatMap(item => item.formats).filter(item => pendingRatios.has(item.ratio));
 const errors = formats.filter(item => item.generationError);
 const previousIds = new Set(concept!.formats.flatMap(item => item.variants.map(variant => variant.id)));
 const variant = formats.flatMap(item => item.variants).find(item => item.imageUrl && !previousIds.has(item.id));
 const resultConcept = items.find(item => item.formats.some(format => format.variants.some(item => item.id === variant?.id))) || items[0];
 const resultFormat = resultConcept?.formats.find(format => format.variants.some(item => item.id === variant?.id));
 return { request: { projectSlug: generationSlug, conceptId: resultConcept?.id || '', ratio: resultFormat?.ratio || '', prompt: '' }, summary: `${formats.filter(format => format.variants.some(item => item.imageUrl)).length} formatos con imagen · ${errors.length} errores`, error: errors.map(item => item.generationError).join(' · ') || undefined, variantId: variant?.id, thumbnailUrl: variant?.thumbnailUrl || variant?.imageUrl };
});

				if (routeProjectSlug.value === generationSlug) replaceConcept(response.concept);
				const generatedCount = response.concept.formats.filter(format => format.variants.some(variant =>
					variant.imageUrl && !concept.formats.find(previous => previous.ratio === format.ratio)?.variants.some(previous => previous.id === variant.id),
				)).length;
				const failedCount = response.concept.formats.filter(format => Boolean(format.generationError)).length;
				if (generatedCount || failedCount) {
					void notify(`Formatos de ${concept.title}: ${generatedCount} ${generatedCount === 1 ? 'formato generado' : 'formatos generados'}.${failedCount ? ` ${failedCount} con errores.` : ''}`, `/studio/${generationSlug}/concepts?concept=${conceptId}`);
				}
			});
		} catch (error) {
			generationErrors.value[loadingKey] = getRequestErrorMessage(error, "No se pudo completar la generacion. Intenta nuevamente.");
		} finally {
			pendingFormatsLoading.value = Object.fromEntries(
				Object.entries(pendingFormatsLoading.value).filter(
					([key]) => key !== conceptId,
				),
			);
		}
	}

	function formatTimestamp(value: string) {
		return new Intl.DateTimeFormat("es-ES", {
			day: "2-digit",
			month: "short",
			hour: "2-digit",
			minute: "2-digit",
		}).format(new Date(value));
	}

	function discardConcept(conceptId: string) {
    if (dotState.value === "running") return;
		concepts.value = concepts.value.filter(
			(concept) => concept.id !== conceptId,
		);

		if (promptModalConceptId.value === conceptId) {
			closePromptModal();
		}

		delete promptDrafts.value[conceptId];

		enqueueBackgroundMutation(conceptId, () =>
			persistDiscardedConcept(conceptId),
		);
	}

	async function discardBadConcepts(conceptIds: string[], pauseStyleIds: number[] = []) {
    if (dotState.value === "running") return;
		if (discardingBadConcepts.value || stylePauseSaving.value || review.reviewSaving.value || !routeProjectSlug.value) return false;
		const slug = routeProjectSlug.value;
		discardingBadConcepts.value = true;
		discardBadError.value = "";
		try {
			await Promise.all(conceptIds.map(id => conceptMutationQueue.value[id] || Promise.resolve()));
			if (conceptIds.some(isConceptGenerating)) throw new Error("Espera a que termine la generación de estos conceptos.");
			const response = await $fetch<StudioDiscardBadConceptsResponse>(`/api/studio/projects/${encodeURIComponent(slug)}/concepts/discard-bad`, {
				method: "PUT", body: { conceptIds, pauseStyleIds },
			});
			if (routeProjectSlug.value !== slug) return false;
			pausedCreativeStyles.value = response.pausedCreativeStyles;
			brief.value = response.brief;
			const discarded = new Set(response.discardedConceptIds);
			concepts.value = concepts.value.filter(concept => !discarded.has(concept.id));
			if (promptModalConceptId.value && discarded.has(promptModalConceptId.value)) closePromptModal();
			for (const id of discarded) delete promptDrafts.value[id];
			return true;
		} catch (error) {
			discardBadError.value = getRequestErrorMessage(error, "No se pudieron eliminar los conceptos. Intenta nuevamente.");
			return false;
		} finally {
			discardingBadConcepts.value = false;
		}
	}

	async function generateMoreConcepts() {
    if (dotState.value === "running") return;
		const generationSlug = routeProjectSlug.value;
		if (!routeProjectSlug.value || stylePauseSaving.value || discardingBadConcepts.value || loadingMoreConcepts.value) {
			return;
		}

		void requestPermission();
		loadingMoreConcepts.value = true;
		moreConceptError.value = "";

		try {
			const response = await trackStudioGeneration(regenerationTasks, { projectSlug: generationSlug, conceptId: "", ratio: "", prompt: "" }, brief.value.projectName, `${moreConceptCount.value} conceptos nuevos`, 'concepts', () => $fetch<StudioConceptResponse>(
				`/api/studio/projects/${generationSlug}/concepts/append`,
				{
					method: "POST",
					body: {
						count: moreConceptCount.value,
					},
				},
			), response => {
 const items = response.concepts;
 const formats = items.flatMap(item => item.formats);
 const errors = formats.filter(item => item.generationError);
 const variant = formats.flatMap(item => item.variants).find(item => item.imageUrl);
 const resultConcept = items.find(item => item.formats.some(format => format.variants.some(item => item.id === variant?.id))) || items[0];
 const resultFormat = resultConcept?.formats.find(format => format.variants.some(item => item.id === variant?.id));
 return { request: { projectSlug: generationSlug, conceptId: resultConcept?.id || '', ratio: resultFormat?.ratio || '', prompt: '' }, summary: `${formats.filter(format => format.variants.some(item => item.imageUrl)).length} formatos con imagen · ${errors.length} errores`, error: errors.map(item => item.generationError).join(' · ') || undefined, variantId: variant?.id, thumbnailUrl: variant?.thumbnailUrl || variant?.imageUrl };
});

			if (routeProjectSlug.value !== generationSlug) return;
			review.recordReviewBatch(response.concepts);
			concepts.value = [...concepts.value, ...response.concepts];
			hasGeneratedConcepts.value = true;
			notifyGeneratedBatch(response.concepts);
		} catch (error) {
			moreConceptError.value = getRequestErrorMessage(
				error,
				"Could not generate more concepts.",
			);
		} finally {
			loadingMoreConcepts.value = false;
		}
	}

	async function useConceptStyleForNextGenerations(conceptId: string) {
    if (dotState.value === "running") return;
		if (!routeProjectSlug.value || stylePauseSaving.value || discardingBadConcepts.value) {
			return;
		}

		const concept = concepts.value.find((item) => item.id === conceptId);

		if (!concept || !concept.creativeStyleId || pausedCreativeStyles.value.some(style => style.id === concept.creativeStyleId)) {
			return;
		}

		const nextBrief = {
			...brief.value,
			styleGuideId: null,
			creativeStyleId: concept.creativeStyleId,
		};

		const slug = routeProjectSlug.value;
		stylePauseSaving.value = true;
		sessionError.value = "";
		try {
			const response = await $fetch<StudioProjectResponse>(
				`/api/studio/projects/${encodeURIComponent(slug)}/brief`,
				{
					method: "PUT",
					body: {
						brief: nextBrief,
					},
				},
			);

			if (routeProjectSlug.value !== slug) return;
			brief.value = response.project.brief;
			pausedCreativeStyles.value = response.project.pausedCreativeStyles;
		} catch (error) {
			sessionError.value = getRequestErrorMessage(error, "No se pudo guardar el estilo para las siguientes generaciones.");
		} finally {
			stylePauseSaving.value = false;
		}
	}

	async function setCreativeStylePaused(creativeStyleId: number, paused: boolean) {
    if (dotState.value === "running") return;
		if (!routeProjectSlug.value || stylePauseSaving.value || discardingBadConcepts.value || loadingMoreConcepts.value) return;
		const slug = routeProjectSlug.value;
		stylePauseSaving.value = true;
		sessionError.value = "";
		try {
			const response = await $fetch<StudioCreativeStylePauseResponse>(`/api/studio/projects/${encodeURIComponent(slug)}/creative-styles`, {
				method: "PUT", body: { creativeStyleId, paused },
			});
			if (routeProjectSlug.value !== slug) return;
			pausedCreativeStyles.value = response.pausedCreativeStyles;
			brief.value = response.brief;
		} catch (error) {
			sessionError.value = getRequestErrorMessage(error, "No se pudo cambiar la pausa del estilo. Intenta nuevamente.");
		} finally {
			stylePauseSaving.value = false;
		}
	}

	async function exportConcepts(scope: StudioExportScope = 'good') {
		if (
			!routeProjectSlug.value ||
			loadingExport.value ||
			!exportCounts.value[scope]
		) {
			return;
		}

		sessionError.value = "";
		loadingExport.value = true;

		try {
			const response = await $fetch.raw(
				`/api/studio/projects/${routeProjectSlug.value}/export`,
				{
					method: "GET",
					query: { scope },
					responseType: "blob",
				},
			);
			const blob = response._data;

			if (!(blob instanceof Blob)) {
				throw new Error("No se pudo preparar el ZIP de exportacion.");
			}

			const objectUrl = URL.createObjectURL(blob);
			const contentDisposition =
				response.headers.get("content-disposition") || "";
			const fileNameMatch = contentDisposition.match(/filename="([^"]+)"/i);
			const fileName = fileNameMatch?.[1] || "conceptos.zip";
			const link = document.createElement("a");

			link.href = objectUrl;
			link.download = fileName;
			document.body.appendChild(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(objectUrl);
		} catch (error) {
			sessionError.value = await getDownloadErrorMessage(error, "No pudimos exportar las imagenes activas del studio.");
		} finally {
			loadingExport.value = false;
		}
	}

	function openPromptModal(conceptId: string) {
    if (dotState.value === "running") return;
		promptModalConceptId.value = conceptId;
		modalPromptDraft.value = promptDrafts.value[conceptId] || "";
	}

	function closePromptModal() {
		promptModalConceptId.value = null;
		modalPromptDraft.value = "";
	}

	function savePromptModal() {
		if (!promptModalConceptId.value || !canEditPromptInModal.value) {
			return;
		}

		const conceptId = promptModalConceptId.value;
		const promptDraft = modalPromptDraft.value;
		const concept = concepts.value.find((item) => item.id === conceptId);
		const ratio = concept?.selectedRatio;

		promptDrafts.value[conceptId] = promptDraft;

		updateConcept(conceptId, (concept) => ({
			...concept,
			formats: concept.formats.map((format) => {
				if (format.ratio !== concept.selectedRatio) {
					return format;
				}

				return {
					...format,
					promptDraft,
				};
			}),
		}));

		closePromptModal();

		if (ratio) {
			enqueueBackgroundMutation(conceptId, () =>
				persistPromptDraft(conceptId, ratio, promptDraft),
			);
		}
	}

	function promptPreview(conceptId: string) {
		const value = promptDrafts.value[conceptId] || "";

		if (!value) {
			return "Sin prompt disponible.";
		}

		return value.length > 240 ? `${value.slice(0, 240)}...` : value;
	}

	async function persistSelectedVariant(
		conceptId: string,
		ratio: string,
		activeVariantId: string,
	) {
		if (!routeProjectSlug.value) {
			return;
		}

		await $fetch<{ ok: true }>(
			`/api/studio/projects/${routeProjectSlug.value}/concepts/select-variant`,
			{
				method: "PUT",
				body: {
					conceptId,
					ratio,
					activeVariantId,
				},
			},
		);
	}

	async function persistPromptDraft(
		conceptId: string,
		ratio: string,
		promptDraft: string,
	) {
		if (!routeProjectSlug.value) {
			return;
		}

		const response = await $fetch<StudioConceptMutationResponse>(
			`/api/studio/projects/${routeProjectSlug.value}/concepts/prompt`,
			{
				method: "PUT",
				body: {
					conceptId,
					ratio,
					promptDraft,
				},
			},
		);

		replaceConcept(response.concept);
	}

	async function persistDiscardedConcept(conceptId: string) {
		if (!routeProjectSlug.value) {
			return;
		}

		await $fetch<StudioConceptListMutationResponse>(
			`/api/studio/projects/${routeProjectSlug.value}/concepts/discard`,
			{
				method: "PUT",
				body: {
					conceptId,
				},
			},
		);

		// The concept was removed optimistically. Do not replace other concepts
		// with a response that may predate their generation or review updates.
	}

	function formatStatusLabel(
		_concept: StudioConcept,
		format: StudioConceptFormat,
	) {
		if (format.generationError) {
			return "Error";
		}

		const variant = activeVariantForFormat(format);

		if (variant?.mode === "final") {
			return "Generado";
		}

		if (variant?.mode === "preview") {
			return usesPreview.value ? "Preview 1K" : "Preview";
		}

		return "Pendiente";
	}

	return {
    dotState,
		...review,
		pausedCreativeStyles,
		stylePauseSaving,
		setCreativeStylePaused,
		discardBadConcepts,
		discardingBadConcepts,
		discardBadError,
		brief,
		usesPreview,
		finalizationStrategy,
		setFinalizationStrategy,
		isFinalizing,
		generationError,
		isConceptGenerating,
		finalizeVariant,
		concepts,
		generationMessage,
		pending,
		initialLoadError,
		sessionError,
		isVariantLoading,
		isPendingFormatsLoading,
		promptDrafts,
		promptModalConceptId,
		modalPromptDraft,
		moreConceptCount,
		loadingMoreConcepts,
		moreConceptError,
		loadingExport,
		exportCounts,
		exportHasReviews,
		extraConceptCounts,
		routeProjectSlug,
		focusedConceptId,
		hasExportableConcepts,
		promptModalConcept,
		canEditPromptInModal,
		promptModalDescription,
		selectedFormat,
		activeVariant,
		activeVariantForFormat,
		activeVariantsByRatio,
		selectRatio,
		cycleRatio,
		resetPrompt,
		selectVariant,
		regenerateVariant,
		generatePendingFormats,
		formatTimestamp,
		discardConcept,
		generateMoreConcepts,
		useConceptStyleForNextGenerations,
		exportConcepts,
		openPromptModal,
		closePromptModal,
		savePromptModal,
		promptPreview,
		formatStatusLabel,
	};
}
