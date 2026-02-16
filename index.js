import { getContext, extension_settings } from '../../../extensions.js';
import { eventSource, event_types, saveSettingsDebounced, extension_prompt_types, setExtensionPrompt } from '../../../../script.js';

const extensionName = 'memory-curator';
const INJECT_KEY = 'memory-curator-context';

const DEFAULT_SETTINGS = {
    enabled: true,
    serverUrl: '',
    apiKey: '',
    messageDepth: 12,
    injectionDepth: 1,
};

let currentContext = '';

function loadSettings() {
    extension_settings[extensionName] = extension_settings[extensionName] || {};
    for (const key in DEFAULT_SETTINGS) {
        if (extension_settings[extensionName][key] === undefined) {
            extension_settings[extensionName][key] = DEFAULT_SETTINGS[key];
        }
    }
}

function getSettings() {
    return extension_settings[extensionName];
}

function getRecentMessages(depth) {
    const context = getContext();
    const chat = context.chat || [];
    const recent = chat.slice(-depth);
    return recent.map(function(msg) {
        return {
            name: msg.name || (msg.is_user ? 'Lei' : 'Caleb'),
            role: msg.is_user ? 'user' : 'assistant',
            mes: msg.mes || '',
        };
    });
}

async function fetchCuratorContext() {
    const settings = getSettings();
    if (!settings.enabled || !settings.serverUrl) {
        currentContext = '';
        return;
    }
    try {
        const messages = getRecentMessages(settings.messageDepth);
        const url = settings.serverUrl.replace(/\/+$/, '');
        const response = await fetch(url + '/', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + settings.apiKey,
            },
            body: JSON.stringify({ messages: messages }),
        });
        if (!response.ok) {
            console.warn('[Memory Curator] Server returned ' + response.status);
            currentContext = '';
            return;
        }
        const data = await response.json();
        if (data && data.context && data.context.length > 0) {
            currentContext = data.context;
            console.log('[Memory Curator] Fetched context from ' + data.matched + ' entries: ' + (data.entries || []).join(', '));
        } else {
            currentContext = '';
            console.log('[Memory Curator] No relevant memories found');
        }
    } catch (err) {
        console.error('[Memory Curator] Fetch error:', err);
        currentContext = '';
    }
}

function onGenerationStarted() {
    const settings = getSettings();
    if (!settings.enabled) {
        setExtensionPrompt(INJECT_KEY, '', extension_prompt_types.IN_CHAT, 0);
        return;
    }
    if (currentContext && currentContext.length > 0) {
        setExtensionPrompt(
            INJECT_KEY,
            '<context>\n' + currentContext + '\n</context>',
            extension_prompt_types.IN_CHAT,
            settings.injectionDepth
        );
        console.log('[Memory Curator] Injected context at depth ' + settings.injectionDepth);
    } else {
        setExtensionPrompt(INJECT_KEY, '', extension_prompt_types.IN_CHAT, 0);
    }
}

async function onMessageReceived() {
    await fetchCuratorContext();
}

async function onMessageSent() {
    await fetchCuratorContext();
}

jQuery(async function() {
    loadSettings();

    const s = getSettings();
    const html = '<div class="memory-curator-settings">' +
        '<div class="inline-drawer">' +
        '<div class="inline-drawer-toggle inline-drawer-header">' +
        '<b>Memory Curator</b>' +
        '<div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>' +
        '</div>' +
        '<div class="inline-drawer-content">' +
        '<label class="checkbox_label">' +
        '<input type="checkbox" id="mc_enabled" ' + (s.enabled ? 'checked' : '') + '>' +
        '<span>Enable Memory Curator</span>' +
        '</label>' +
        '<hr>' +
        '<label for="mc_server_url">Server URL</label>' +
        '<input type="text" id="mc_server_url" class="text_pole" value="' + (s.serverUrl || '') + '" placeholder="https://your-worker.workers.dev">' +
        '<label for="mc_api_key">API Key</label>' +
        '<input type="password" id="mc_api_key" class="text_pole" value="' + (s.apiKey || '') + '" placeholder="Your curator API key">' +
        '<hr>' +
        '<label for="mc_msg_depth">Message Depth</label>' +
        '<input type="number" id="mc_msg_depth" class="text_pole" value="' + s.messageDepth + '" min="3" max="30">' +
        '<label for="mc_inject_depth">Injection Depth</label>' +
        '<input type="number" id="mc_inject_depth" class="text_pole" value="' + s.injectionDepth + '" min="0" max="10">' +
        '<hr>' +
        '<small>Memory Curator v1.0.0</small>' +
        '</div></div></div>';

    $('#extensions_settings2').append(html);

    $('#mc_enabled').on('change', function() {
        getSettings().enabled = !!this.checked;
        saveSettingsDebounced();
    });
    $('#mc_server_url').on('input', function() {
        getSettings().serverUrl = String(this.value).replace(/\/+$/, '');
        saveSettingsDebounced();
    });
    $('#mc_api_key').on('input', function() {
        getSettings().apiKey = String(this.value);
        saveSettingsDebounced();
    });
    $('#mc_msg_depth').on('input', function() {
        getSettings().messageDepth = parseInt(this.value) || 12;
        saveSettingsDebounced();
    });
    $('#mc_inject_depth').on('input', function() {
        getSettings().injectionDepth = parseInt(this.value) || 0;
        saveSettingsDebounced();
    });

    eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
    eventSource.on(event_types.MESSAGE_SENT, onMessageSent);
    eventSource.on(event_types.GENERATION_STARTED, onGenerationStarted);

    console.log('[Memory Curator] Extension loaded successfully');
});
