import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { collectNodeText, renderScreen } from '@/dev/testkit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', async () => {
    const { createReactNativeWebMock } = await import('@/dev/testkit/mocks/reactNative');
    return createReactNativeWebMock({
        useWindowDimensions: () => ({ width: 800, height: 900 }),
        Dimensions: { get: () => ({ width: 800, height: 900, scale: 1, fontScale: 1 }) },
    });
});

vi.mock('@/text', async () => {
    const { createTextModuleMock } = await import('@/dev/testkit/mocks/text');
    return createTextModuleMock({ translate: (key: string) => key });
});

vi.mock('react-native-unistyles', async () => {
    const { createUnistylesMock } = await import('@/dev/testkit/mocks/unistyles');
    return createUnistylesMock();
});

const modelOptions = [
    { value: 'default', label: 'Default', description: 'd' },
    { value: 'static-a', label: 'Static A', description: 'a' },
];

async function renderDetail(modelProbe: Parameters<typeof import('./AgentInputEngineDetail').AgentInputEngineDetail>[0]['modelProbe'], onSelectModel = vi.fn()) {
    const { AgentInputEngineDetail } = await import('./AgentInputEngineDetail');
    const screen = await renderScreen(<AgentInputEngineDetail modelOptions={modelOptions} selectedModelId="default"
        modelProbe={modelProbe} onSelectModel={onSelectModel} />);
    return { screen, text: screen.findAll((node) => String(node.type) === 'Text').flatMap((node) => collectNodeText(node)).join('\n'), onSelectModel };
}

describe('AgentInputEngineDetail model list failure note', () => {
    it('tells the user to sign in when the agent reports it is not signed in, and keeps the static list selectable', async () => {
        const { screen, text, onSelectModel } = await renderDetail({ phase: 'idle', error: true, errorReason: 'not_signed_in' });
        expect(text).toContain('errors.modelListSignInRequired');
        expect(text).not.toContain('errors.unknownError');
        await screen.pressByTestIdAsync('model-picker-overlay-option:static-a');
        expect(onSelectModel).toHaveBeenCalledWith('static-a');
    });

    it('keeps the generic failure text when no reason is carried', async () => {
        const { text } = await renderDetail({ phase: 'idle', error: true });
        expect(text).toContain('errors.unknownError');
        expect(text).not.toContain('errors.modelListSignInRequired');
    });
});
