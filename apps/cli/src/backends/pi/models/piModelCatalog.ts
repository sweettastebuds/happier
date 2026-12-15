export type PiThinkingEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Pi folds `max` into `xhigh` (its top tier is labelled Max); oh-my-pi has a distinct `max` above `xhigh`. */
export type PiThinkingScale = 'pi' | 'omp';

export type PiModelCatalogEntry = Readonly<{
  id: string;
  name: string;
  description: string;
  modelOptions?: unknown[];
}>;

export function normalizePiThinkingEffort(raw: unknown, scale: PiThinkingScale = 'pi'): PiThinkingEffort | null {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'low' || value === 'medium' || value === 'high' || value === 'xhigh') return value;
  if (value === 'max') return scale === 'omp' ? 'max' : 'xhigh';
  return null;
}

export function qualifyPiModelId(providerRaw: unknown, modelIdRaw: unknown): string | null {
  const provider = typeof providerRaw === 'string' ? providerRaw.trim() : '';
  const modelId = typeof modelIdRaw === 'string' ? modelIdRaw.trim() : '';
  if (!provider || !modelId) return null;
  const providerPrefix = `${provider}/`;
  return modelId.startsWith(providerPrefix) ? modelId : `${providerPrefix}${modelId}`;
}

export function createPiModelCatalogEntry(params: Readonly<{
  provider: unknown;
  modelId: unknown;
  name?: unknown;
  supportsThinking?: boolean;
  thinkingEffort?: unknown;
  thinkingScale?: PiThinkingScale;
}>): PiModelCatalogEntry | null {
  const provider = typeof params.provider === 'string' ? params.provider.trim() : '';
  const id = qualifyPiModelId(provider, params.modelId);
  if (!provider || !id) return null;

  const name = typeof params.name === 'string' && params.name.trim().length > 0
    ? params.name.trim()
    : id.slice(id.indexOf('/') + 1);
  const scale = params.thinkingScale ?? 'pi';
  const thinkingEffort = normalizePiThinkingEffort(params.thinkingEffort, scale) ?? 'medium';

  return {
    id,
    name,
    description: provider,
    ...(params.supportsThinking === true ? {
      modelOptions: [{
        id: 'reasoning_effort',
        name: 'Thinking',
        type: 'select',
        currentValue: thinkingEffort,
        options: [
          { value: 'low', name: 'Low' },
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' },
          ...(scale === 'omp'
            ? [{ value: 'xhigh', name: 'XHigh' }, { value: 'max', name: 'Max' }]
            : [{ value: 'xhigh', name: 'Max' }]),
        ],
      }],
    } : {}),
  };
}

/**
 * Projects a `get_available_models` payload into catalog entries plus the provider owning each
 * (unqualified and qualified) model id. Entries without a provider or id are dropped.
 */
export function projectPiRpcModelCatalog(
  models: readonly unknown[],
  options: Readonly<{ thinkingEffort?: unknown; thinkingScale?: PiThinkingScale }> = {},
): Readonly<{ entries: PiModelCatalogEntry[]; providerById: Map<string, string> }> {
  const providerById = new Map<string, string>();
  const entries = models.flatMap((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const model = value as Record<string, unknown>;
    const id = typeof model.id === 'string' && model.id.trim().length > 0 ? model.id.trim() : null;
    const provider = typeof model.provider === 'string' && model.provider.trim().length > 0 ? model.provider.trim() : null;
    if (!id || !provider) return [];
    const entry = createPiModelCatalogEntry({
      provider, modelId: id, name: model.name,
      supportsThinking: model.reasoning === true,
      thinkingEffort: options.thinkingEffort,
      thinkingScale: options.thinkingScale,
    });
    if (!entry) return [];
    providerById.set(id, provider);
    providerById.set(entry.id, provider);
    return [entry];
  });
  return { entries, providerById };
}
