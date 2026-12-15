/**
 * Hermes `model.options` result (`tui_gateway/contracts/config_free_tier_control.py::ModelOptionsResult`)
 * projected onto Happier model ids. The single reader for both the live session inventory and the
 * pre-session picker probe, so both name a (provider, model) pair identically.
 */
import { qualifyHermesModelId } from './eventMapping';

export type HermesModelChoice = Readonly<{ id: string; name: string; description: string }>;

export type HermesModelCatalog = Readonly<{
  models: readonly HermesModelChoice[];
  /** Happier model id -> the pair `session.mutate` needs. */
  index: ReadonlyMap<string, Readonly<{ provider: string; model: string }>>;
}>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Throws when the result is not a `model.options` payload; an empty inventory is a valid catalog. */
export function readHermesModelCatalog(result: unknown): HermesModelCatalog {
  const record = asRecord(result);
  if (!record || !Array.isArray(record.providers)) {
    throw new Error('Hermes returned an unrecognized model.options result. Update Hermes or Happier.');
  }
  const models: HermesModelChoice[] = [];
  const index = new Map<string, Readonly<{ provider: string; model: string }>>();
  for (const row of record.providers) {
    const provider = asRecord(row);
    const slug = nonEmpty(provider?.slug);
    if (!provider || !slug || provider.authenticated === false || !Array.isArray(provider.models)) continue;
    for (const model of provider.models) {
      if (typeof model !== 'string' || !model) continue;
      const id = qualifyHermesModelId(slug, model);
      if (!id || index.has(id)) continue;
      index.set(id, { provider: slug, model });
      models.push({ id, name: model, description: nonEmpty(provider.name) ?? slug });
    }
  }
  return { models, index };
}
