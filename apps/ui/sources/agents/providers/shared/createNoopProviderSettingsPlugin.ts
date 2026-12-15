import type { AgentId } from '@/agents/catalog/catalog';
import * as React from 'react';

import type {
    ProviderSettingsIconColor,
    ProviderSettingsPlugin,
    TranslatableText,
} from './providerSettingsPlugin';

export function createNoopProviderSettingsPlugin<TProviderId extends AgentId>(params: Readonly<{
    providerId: TProviderId;
    title: TranslatableText;
    icon: Readonly<{ ionName: string; color: ProviderSettingsIconColor }>;
    ExtraSectionsComponent?: React.ComponentType<Readonly<{ providerId: TProviderId; machineId?: string | null; serverId?: string | null }>>;
}>): ProviderSettingsPlugin {
    const ExtraSectionsComponent = params.ExtraSectionsComponent
        ? ((props: Readonly<{ providerId: AgentId; machineId?: string | null; serverId?: string | null }>) =>
            React.createElement(params.ExtraSectionsComponent!, { ...props, providerId: params.providerId }))
        : undefined;

    return {
        providerId: params.providerId,
        title: params.title,
        icon: params.icon,
        ExtraSectionsComponent,
        settings: {},
        uiSections: [],
        buildOutgoingMessageMetaExtras: () => ({}),
    };
}
