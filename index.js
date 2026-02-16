import { getContext, renderExtensionTemplateAsync, extension_settings } from '../../../extensions.js';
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

// Stored context from last curator fetch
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

// Called when generation is about to start — inject stored context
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

// Called after a message is sent/received — fetch new context for next generation
async function onMessageReceived() {
    await fetchCuratorContext();
}

async function onMessageSent() {
    await fetchCuratorContext();
}

// Init
jQuery(async function() {
    loadSettings();

    const settingsHtml = await renderExtensionTemplateAsync(extensionName, 'settings');
    $('#extensions_settings2').append(settingsHtml);

    // Set initial values
    const s = getSettings();
    $('#mc_enabled').prop('checked', s.enabled);
    $('#mc_server_url').val(s.serverUrl);
    $('#mc_api_key').val(s.apiKey);
    $('#mc_msg_depth').val(s.messageDepth);
    $('#mc_inject_depth').val(s.injectionDepth);

    // Bind change handlers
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

    // Hook events
    // Fetch context when messages come in
    eventSource.on(event_types.MESSAGE_RECEIVED, onMessageReceived);
    eventSource.on(event_types.MESSAGE_SENT, onMessageSent);
    // Inject context when generation is about to start
    eventSource.on(event_types.GENERATION_STARTED, onGenerationStarted);

    console.log('[Memory Curator] Extension loaded successfully');
});
