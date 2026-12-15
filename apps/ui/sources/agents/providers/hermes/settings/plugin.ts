import * as React from 'react';

import { createNoopProviderSettingsPlugin } from '@/agents/providers/shared/createNoopProviderSettingsPlugin';

// Loaded on demand: the section reaches sync, and the settings registry that imports this plugin is itself imported by sync.
const LazyHermesGatewayServiceSection = React.lazy(async () => {
    const module = await import('../HermesGatewayServiceSection');
    return { default: module.HermesGatewayServiceSection };
});

const HermesGatewayServiceSections = React.memo(function HermesGatewayServiceSections(props: Readonly<{
    machineId?: string | null;
    serverId?: string | null;
}>) {
    return React.createElement(
        React.Suspense,
        { fallback: null },
        React.createElement(LazyHermesGatewayServiceSection, { providerId: 'hermes', ...props }),
    );
});

export const HERMES_PROVIDER_SETTINGS_PLUGIN = createNoopProviderSettingsPlugin({
    providerId: 'hermes',
    title: { key: 'settingsProviders.plugins.hermes.title' },
    icon: { ionName: 'flash-outline', color: { kind: 'theme', token: 'blue' } },
    ExtraSectionsComponent: HermesGatewayServiceSections,
});
