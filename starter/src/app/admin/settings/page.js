"use client";

import { useState, useEffect } from "react";
import { account, databases } from "@/lib/appwrite";
import { Query, ID } from "appwrite";
import { notify, getErrorMessage } from "@/lib/notify";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const COMMUNITY_SETTINGS_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITY_SETTINGS_COLLECTION_ID || "community_settings";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";

const BOT_PROFILE_ID = "icebreaker-bot";
const BOT_DISPLAY_NAME = "AlumniConnect AI";
const BOT_BIO = "I am your friendly community icebreaker.";
const BOT_AVATAR_URL = null;

/**
 * Render the bot settings page and manage provider credentials,
 * moderation controls, audit settings, and model selection.
 */
export default function BotSettingsPage() {
    const [community, setCommunity] = useState(null);
    const [communityLoading, setCommunityLoading] = useState(true);

    const [existingSettingsId, setExistingSettingsId] = useState(null);
    const [enabled, setEnabled] = useState(false);
    const [provider, setProvider] = useState("deepseek");
    const [apiKey, setApiKey] = useState("");
    const [hasExistingApiKey, setHasExistingApiKey] = useState(false);
    const [apiKeyMarkedForDeletion, setApiKeyMarkedForDeletion] = useState(false);

    const [customInstructions, setCustomInstructions] = useState("");
    const [blockedKeywords, setBlockedKeywords] = useState("");
    const [enableModeration, setEnableModeration] = useState(false);
    const [moderationKey, setModerationKey] = useState("");
    const [showModerationKey, setShowModerationKey] = useState(false);
    const [failPolicy, setFailPolicy] = useState("open");

    const [enableAudit, setEnableAudit] = useState(false);
    const [auditGuidelines, setAuditGuidelines] = useState("");
    const [useChatKeyForAudit, setUseChatKeyForAudit] = useState(true);
    const [auditApiKey, setAuditApiKey] = useState("");
    const [showAuditApiKey, setShowAuditApiKey] = useState(false);
    const [auditFailPolicy, setAuditFailPolicy] = useState("open");

    const [chatModel, setChatModel] = useState("deepseek-chat");
    const [auditModel, setAuditModel] = useState("deepseek-chat");
    const [availableChatModels, setAvailableChatModels] = useState([]);
    const [availableAuditModels, setAvailableAuditModels] = useState([]);
    const [loadingChatModels, setLoadingChatModels] = useState(false);
    const [loadingAuditModels, setLoadingAuditModels] = useState(false);

    const [saving, setSaving] = useState(false);
    const [showApiKey, setShowApiKey] = useState(false);
    const hasUsableApiKey = !!apiKey.trim() || (hasExistingApiKey && !apiKeyMarkedForDeletion);

    useEffect(() => {
        /**
         * Load the admin's community and hydrate any previously saved bot settings.
         */
        async function init() {
            try {
                const user = await account.get();

                const response = await databases.listDocuments(
                    DATABASE_ID,
                    COMMUNITIES_COLLECTION_ID,
                    [Query.equal("adminUserId", user.$id)]
                );

                if (response.documents.length > 0) {
                    const comm = response.documents[0];
                    setCommunity(comm);

                    await fetchExistingSettings(comm.$id);
                } else {
                    notify.warning("No community found", {
                        description: "Please create a community first.",
                    });
                }
            } catch (err) {
                console.error("Failed to initialize:", err);
                notify.error("Failed to load data.");
            } finally {
                setCommunityLoading(false);
            }
        }
        init();
    }, []);

    /**
     * Load the current saved bot settings for the selected community.
     */
    const fetchExistingSettings = async (communityId) => {
        try {
            const response = await databases.listDocuments(
                DATABASE_ID,
                COMMUNITY_SETTINGS_COLLECTION_ID,
                [Query.equal("communityId", communityId)]
            );

            if (response.documents.length > 0) {
                const settings = response.documents[0];
                setExistingSettingsId(settings.$id);
                setEnabled(settings.icebreakerEnabled || false);
                setProvider(settings.aiProvider || "deepseek");

                setHasExistingApiKey(!!settings.aiApiKey);
                setApiKey("");
                setApiKeyMarkedForDeletion(false);

                setCustomInstructions(settings.systemPrompt || "");
                if (settings.blockedKeywords && Array.isArray(settings.blockedKeywords)) {
                    setBlockedKeywords(settings.blockedKeywords.join(", "));
                }
                setEnableModeration(settings.enableModerationApi || false);
                if (settings.openaiApiKey) {
                    setModerationKey(settings.openaiApiKey);
                }
                setFailPolicy(settings.moderationFailPolicy || "open");

                setEnableAudit(settings.enableAudit || false);
                setAuditGuidelines(settings.auditGuidelines || "");
                setUseChatKeyForAudit(settings.useChatKeyForAudit ?? true);
                setAuditApiKey(settings.auditApiKey || "");
                setAuditFailPolicy(settings.auditFailPolicy || "open");

                setChatModel(settings.chatModel || "deepseek-chat");
                setAuditModel(settings.auditModel || "deepseek-chat");
            }
        } catch (err) {
            console.error("Failed to fetch existing settings:", err);
        }
    };

    /**
     * Ensure the bot profile document exists before the bot is used.
     */
    const ensureBotProfileExists = async () => {
        try {
            await databases.getDocument(
                DATABASE_ID,
                PROFILES_COLLECTION_ID,
                BOT_PROFILE_ID
            );
        } catch (err) {
            if (err.code === 404) {
                try {
                    await databases.createDocument(
                        DATABASE_ID,
                        PROFILES_COLLECTION_ID,
                        BOT_PROFILE_ID,
                        {
                            displayName: BOT_DISPLAY_NAME,
                            avatarUrl: BOT_AVATAR_URL,
                            bio: BOT_BIO,
                            status: "online",
                        }
                    );
                    console.log("Bot profile created successfully");
                } catch (createErr) {
                    console.error("Failed to create bot profile:", createErr);
                }
            } else {
                console.error("Failed to check bot profile:", err);
            }
        }
    };

    /**
     * Fetch the provider's available models through the server-side proxy route.
     */
    const fetchModels = async (providerName, key) => {
        if (!key) return [];

        try {
            const res = await fetch('/api/models', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider: providerName, apiKey: key })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            return data.models || [];
        } catch (err) {
            console.error("Failed to fetch models:", err);
            notify.error("Failed to fetch models", {
                description: getErrorMessage(err),
            });
            return [];
        }
    };

    /**
     * Load candidate chat models using the current provider and main API key.
     */
    const loadChatModels = async () => {
        if (!apiKey.trim()) {
            notify.warning(
                hasExistingApiKey && !apiKeyMarkedForDeletion
                    ? "Existing API key is hidden. Delete and add a new key to load models."
                    : "Please enter an API key first."
            );
            return;
        }
        setLoadingChatModels(true);
        const models = await fetchModels(provider, apiKey.trim());
        setAvailableChatModels(models);
        setLoadingChatModels(false);
    };

    /**
     * Load candidate audit models using the selected audit credential source.
     */
    const loadAuditModels = async () => {
        const keyToUse = useChatKeyForAudit ? apiKey.trim() : auditApiKey.trim();
        if (!keyToUse) {
            notify.warning(
                useChatKeyForAudit && hasExistingApiKey && !apiKeyMarkedForDeletion
                    ? "Main API key is hidden. Delete and add a new key to use it for audit models."
                    : "Please enter an API key first."
            );
            return;
        }
        setLoadingAuditModels(true);
        const models = await fetchModels(provider, keyToUse);
        setAvailableAuditModels(models);
        setLoadingAuditModels(false);
    };

    /**
     * Save the current bot settings, secrets, moderation options, and models.
     */
    const handleSave = async () => {
        if (!community) {
            notify.error("No community found.");
            return;
        }

        if (enabled && !hasUsableApiKey) {
            notify.warning("API Key is required when the bot is enabled.");
            return;
        }

        setSaving(true);
        const savePromise = (async () => {
            const trimmedApiKey = apiKey.trim();
            const shouldDeleteApiKey = apiKeyMarkedForDeletion && !trimmedApiKey;
            const shouldReplaceApiKey = !!trimmedApiKey;

            const blockedKeywordsArray = blockedKeywords
                .split(",")
                .map(kw => kw.trim())
                .filter(kw => kw.length > 0);

            const payload = {
                communityId: community.$id,
                icebreakerEnabled: enabled,
                aiProvider: provider,
                icebreakerBotId: BOT_PROFILE_ID,
                systemPrompt: customInstructions.trim(),
                blockedKeywords: blockedKeywordsArray,
                enableModerationApi: enableModeration,
                openaiApiKey: moderationKey.trim(),
                moderationFailPolicy: failPolicy,
                enableAudit: enableAudit,
                auditGuidelines: auditGuidelines.trim(),
                useChatKeyForAudit: useChatKeyForAudit,
                auditApiKey: auditApiKey.trim(),
                auditFailPolicy: auditFailPolicy,
                chatModel: chatModel,
                auditModel: auditModel,
            };

            if (!existingSettingsId || shouldReplaceApiKey) {
                payload.aiApiKey = trimmedApiKey;
            } else if (shouldDeleteApiKey) {
                payload.aiApiKey = "";
            }

            if (existingSettingsId) {
                await databases.updateDocument(
                    DATABASE_ID,
                    COMMUNITY_SETTINGS_COLLECTION_ID,
                    existingSettingsId,
                    payload
                );
            } else {
                const newDoc = await databases.createDocument(
                    DATABASE_ID,
                    COMMUNITY_SETTINGS_COLLECTION_ID,
                    ID.unique(),
                    payload
                );
                setExistingSettingsId(newDoc.$id);
            }

            await ensureBotProfileExists();

            if (shouldReplaceApiKey) {
                setHasExistingApiKey(true);
                setApiKey("");
                setShowApiKey(false);
                setApiKeyMarkedForDeletion(false);
            } else if (shouldDeleteApiKey) {
                setHasExistingApiKey(false);
                setApiKey("");
                setShowApiKey(false);
                setApiKeyMarkedForDeletion(false);
            }
        })();

        notify.promise(savePromise, {
            loading: "Saving settings...",
            success: "Settings saved successfully!",
            error: (err) => `Failed to save settings: ${getErrorMessage(err)}`,
        });

        try {
            await savePromise;
        } catch (err) {
            console.error("Failed to save settings:", err);
        } finally {
            setSaving(false);
        }
    };

    if (communityLoading) {
        return (
            <main className="min-h-screen bg-[#000814] text-slate-200 flex items-center justify-center">
                <p className="text-slate-400">Loading settings...</p>
            </main>
        );
    }

    if (!community) {
        return (
            <main className="min-h-screen bg-[#000814] text-slate-200 flex items-center justify-center">
                <div className="text-center">
                    <p className="text-red-400 mb-2">No community found.</p>
                    <p className="text-slate-400 text-sm">Please create a community from the Dashboard first.</p>
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen bg-[#000814] text-slate-200 overflow-x-hidden">
            <div className="bg-[#050C19] border-b border-white/10 px-4 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <h1 className="text-2xl font-bold text-white">Bot Settings</h1>
                        <p className="text-slate-400 text-sm mt-1 truncate">
                            Configure the AI Icebreaker bot for your community
                        </p>
                    </div>
                    <div className="flex w-full flex-wrap items-center justify-end gap-3 sm:w-auto sm:flex-nowrap">
                        <button
                            onClick={handleSave}
                            disabled={saving}
                            className="bg-[#5eb3f8] hover:bg-[#4a9fe4] text-white px-5 py-2 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 w-[176px] shrink-0 whitespace-nowrap"
                        >
                            {saving ? (
                                <>
                                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                    </svg>
                                    Save Settings
                                </>
                            )}
                        </button>
                    </div>
                </div>
            </div>

            <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6">
                <div className="bg-[#050C19] border border-white/10 rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="w-10 h-10 rounded-lg bg-[#01294D] flex items-center justify-center">
                            <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                        </div>
                        <div>
                            <h2 className="text-white font-semibold">General</h2>
                            <p className="text-slate-400 text-sm">Configure bot behavior and provider</p>
                        </div>
                    </div>

                    <div className="mb-6">
                        <div className="flex flex-wrap items-start justify-between gap-3 p-4 bg-[#0a1628] rounded-lg border border-white/5">
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#5eb3f8] to-[#3b82f6] flex items-center justify-center">
                                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                    </svg>
                                </div>
                                <div className="min-w-0">
                                    <p className="text-white font-medium">Enable Icebreaker Bot</p>
                                    <p className="text-slate-400 text-sm">Bot will automatically send welcome messages to new shuffle groups</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setEnabled(!enabled)}
                                className={`relative h-7 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#5eb3f8]/50 ${enabled ? "bg-[#5eb3f8]" : "bg-slate-600"
                                    }`}
                            >
                                <span
                                    className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${enabled ? "translate-x-7" : "translate-x-0"
                                        }`}
                                />
                            </button>
                        </div>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-slate-300 mb-2">
                            AI Provider
                        </label>
                        <div className="relative">
                            <select
                                value={provider}
                                onChange={(e) => setProvider(e.target.value)}
                                className="w-full px-4 py-3 bg-[#0a1628] border border-white/10 rounded-lg text-white focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 cursor-pointer appearance-none transition-all"
                            >
                                <option value="deepseek">DeepSeek</option>
                                <option value="openai">OpenAI</option>
                            </select>
                            <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </div>
                        <p className="text-slate-500 text-xs mt-2">
                            Select the AI provider for generating icebreaker messages
                        </p>
                    </div>
                </div>

                <div className="bg-[#050C19] border border-white/10 rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="w-10 h-10 rounded-lg bg-[#01294D] flex items-center justify-center">
                            <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                            </svg>
                        </div>
                        <div>
                            <h2 className="text-white font-semibold">Credentials</h2>
                            <p className="text-slate-400 text-sm">Securely store your API credentials</p>
                        </div>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-slate-300 mb-2">
                            API Key
                            {hasExistingApiKey && !apiKeyMarkedForDeletion && (
                                <span className="ml-2 text-green-400 text-xs">(Saved and hidden)</span>
                            )}
                        </label>
                        {hasExistingApiKey && !apiKeyMarkedForDeletion ? (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0a1628] px-4 py-3">
                                    <p className="text-sm text-slate-300">API key is stored as a secret and cannot be viewed.</p>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setApiKeyMarkedForDeletion(true);
                                            setApiKey("");
                                            setShowApiKey(false);
                                        }}
                                        className="shrink-0 rounded-md bg-red-500/20 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/30 transition-colors"
                                    >
                                        Delete Key
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <div className="relative">
                                    <input
                                        type={showApiKey ? "text" : "password"}
                                        value={apiKey}
                                        onChange={(e) => setApiKey(e.target.value)}
                                        placeholder={hasExistingApiKey ? "Enter a new API key" : "Enter your API key"}
                                        className="w-full px-4 py-3 pr-12 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all font-mono"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowApiKey(!showApiKey)}
                                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-300 transition-colors"
                                    >
                                        {showApiKey ? (
                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                                            </svg>
                                        ) : (
                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                                {hasExistingApiKey && apiKeyMarkedForDeletion && (
                                    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                                        <p className="text-xs text-amber-300">
                                            Existing key will be removed when you save. Add a new key now, or leave blank to delete.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setApiKeyMarkedForDeletion(false);
                                                setApiKey("");
                                                setShowApiKey(false);
                                            }}
                                            className="shrink-0 rounded-md border border-white/15 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/5 transition-colors"
                                        >
                                            Keep Existing
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                        <p className="text-slate-500 text-xs mt-2 flex items-center gap-1">
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                            </svg>
                            Once saved, this key is hidden and can only be changed by deleting it and adding a new key.
                        </p>
                    </div>

                    <div className="mt-4 p-4 bg-[#0a1628]/50 border border-dashed border-white/10 rounded-lg">
                        <p className="text-slate-400 text-sm">
                            {provider === "deepseek" ? (
                                <>
                                    💡 <strong>DeepSeek API:</strong> Get your API key from{" "}
                                    <a
                                        href="https://platform.deepseek.com/api_keys"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#5eb3f8] hover:underline"
                                    >
                                        platform.deepseek.com
                                    </a>
                                </>
                            ) : (
                                <>
                                    💡 <strong>OpenAI API:</strong> Get your API key from{" "}
                                    <a
                                        href="https://platform.openai.com/api-keys"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#5eb3f8] hover:underline"
                                    >
                                        platform.openai.com
                                    </a>
                                </>
                            )}
                        </p>
                    </div>

                    <div className="mt-6">
                        <label className="block text-sm font-medium text-slate-300 mb-2">
                            Chat Model
                        </label>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={loadChatModels}
                                disabled={!apiKey.trim() || loadingChatModels}
                                className="px-4 py-2 bg-[#01294D] text-[#5eb3f8] rounded-lg text-sm font-medium hover:bg-[#01294D]/80 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2"
                            >
                                {loadingChatModels ? (
                                    <>
                                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                        </svg>
                                        Loading...
                                    </>
                                ) : (
                                    <>
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                        </svg>
                                        Load Models
                                    </>
                                )}
                            </button>
                            {availableChatModels.length > 0 ? (
                                <select
                                    value={chatModel}
                                    onChange={(e) => setChatModel(e.target.value)}
                                    className="flex-1 px-4 py-2 bg-[#0a1628] border border-white/10 rounded-lg text-white focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 cursor-pointer appearance-none transition-all"
                                >
                                    {availableChatModels.map(m => (
                                        <option key={m} value={m}>{m}</option>
                                    ))}
                                </select>
                            ) : (
                                <input
                                    type="text"
                                    value={chatModel}
                                    onChange={(e) => setChatModel(e.target.value)}
                                    placeholder="deepseek-chat or gpt-3.5-turbo"
                                    className="flex-1 px-4 py-2 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all"
                                />
                            )}
                        </div>
                        <p className="text-slate-500 text-xs mt-2">
                            Click &quot;Load Models&quot; to fetch available models, or type a model ID manually.
                        </p>
                    </div>
                </div>

                <div className="bg-[#050C19] border border-white/10 rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-6">
                        <div className="w-10 h-10 rounded-lg bg-[#01294D] flex items-center justify-center">
                            <svg className="w-5 h-5 text-[#5eb3f8]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                            </svg>
                        </div>
                        <div>
                            <h2 className="text-white font-semibold">Safety & Safeguards</h2>
                            <p className="text-slate-400 text-sm">Configure input filtering and moderation</p>
                        </div>
                    </div>

                    <div className="mb-6">
                        <label className="block text-sm font-medium text-slate-300 mb-2">
                            Custom Bot Instructions
                        </label>
                        <textarea
                            value={customInstructions}
                            onChange={(e) => setCustomInstructions(e.target.value)}
                            placeholder="e.g., Do not mention pricing. Always recommend contacting support for complex questions."
                            rows={3}
                            className="w-full px-4 py-3 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all resize-none"
                        />
                        <p className="text-slate-500 text-xs mt-2">
                            Additional instructions to guide the bot&apos;s behavior
                        </p>
                    </div>

                    <div className="mb-6">
                        <label className="block text-sm font-medium text-slate-300 mb-2">
                            Blocked Keywords
                        </label>
                        <textarea
                            value={blockedKeywords}
                            onChange={(e) => setBlockedKeywords(e.target.value)}
                            placeholder="spam, inappropriate, competitor-name"
                            rows={2}
                            className="w-full px-4 py-3 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all resize-none"
                        />
                        <p className="text-slate-500 text-xs mt-2">
                            Comma-separated list. Messages containing these keywords will be ignored.
                        </p>
                    </div>

                    <div className="mb-6">
                        <div className="flex flex-wrap items-start justify-between gap-3 p-4 bg-[#0a1628] rounded-lg border border-white/5">
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-orange-500 to-red-500 flex items-center justify-center">
                                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                    </svg>
                                </div>
                                <div className="min-w-0">
                                    <p className="text-white font-medium">Enable OpenAI Moderation</p>
                                    <p className="text-slate-400 text-sm">Screen messages for harmful content using OpenAI&apos;s moderation API</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setEnableModeration(!enableModeration)}
                                className={`relative h-7 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#5eb3f8]/50 ${enableModeration ? "bg-orange-500" : "bg-slate-600"
                                    }`}
                            >
                                <span
                                    className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${enableModeration ? "translate-x-7" : "translate-x-0"
                                        }`}
                                />
                            </button>
                        </div>
                    </div>

                    {enableModeration && (
                        <div>
                            <label className="block text-sm font-medium text-slate-300 mb-2">
                                OpenAI API Key (for Moderation)
                            </label>
                            <div className="relative">
                                <input
                                    type={showModerationKey ? "text" : "password"}
                                    value={moderationKey}
                                    onChange={(e) => setModerationKey(e.target.value)}
                                    placeholder="sk-..."
                                    className="w-full px-4 py-3 pr-12 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 transition-all font-mono"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowModerationKey(!showModerationKey)}
                                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-300 transition-colors"
                                >
                                    {showModerationKey ? (
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                                        </svg>
                                    ) : (
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                        </svg>
                                    )}
                                </button>
                            </div>
                            <p className="text-slate-500 text-xs mt-2 flex items-center gap-1">
                                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                                Required for content moderation. Get your key from{" "}
                                <a
                                    href="https://platform.openai.com/api-keys"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#5eb3f8] hover:underline"
                                >
                                    platform.openai.com
                                </a>
                            </p>

                            <div className="mt-6">
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                    Moderation API Failure Policy
                                </label>
                                <p className="text-slate-500 text-xs mb-3">
                                    What should happen if the Moderation API times out or fails?
                                </p>
                                <div className="space-y-2">
                                    <label className="flex items-center gap-3 p-3 bg-[#0a1628] rounded-lg border border-white/5 cursor-pointer hover:border-white/10 transition-colors">
                                        <input
                                            type="radio"
                                            name="failPolicy"
                                            value="open"
                                            checked={failPolicy === "open"}
                                            onChange={(e) => setFailPolicy(e.target.value)}
                                            className="w-4 h-4 text-[#5eb3f8] bg-[#0a1628] border-white/20 focus:ring-[#5eb3f8]/50"
                                        />
                                        <div>
                                            <p className="text-white font-medium text-sm">Fail Open</p>
                                            <p className="text-slate-400 text-xs">Allow message to proceed (Riskier)</p>
                                        </div>
                                    </label>
                                    <label className="flex items-center gap-3 p-3 bg-[#0a1628] rounded-lg border border-white/5 cursor-pointer hover:border-white/10 transition-colors">
                                        <input
                                            type="radio"
                                            name="failPolicy"
                                            value="closed"
                                            checked={failPolicy === "closed"}
                                            onChange={(e) => setFailPolicy(e.target.value)}
                                            className="w-4 h-4 text-[#5eb3f8] bg-[#0a1628] border-white/20 focus:ring-[#5eb3f8]/50"
                                        />
                                        <div>
                                            <p className="text-white font-medium text-sm">Fail Closed</p>
                                            <p className="text-slate-400 text-xs">Block message (Safer)</p>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="border-t border-white/10 my-6" />

                    <div className="mb-6">


                        <div className="flex flex-wrap items-start justify-between gap-3 p-4 bg-[#0a1628] rounded-lg border border-white/5 mb-4">
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
                                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                                    </svg>
                                </div>
                                <div className="min-w-0">
                                    <p className="text-white font-medium">Enable Post-Hoc Audit</p>
                                    <p className="text-slate-400 text-sm">AI reviews its own response before sending</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setEnableAudit(!enableAudit)}
                                className={`relative h-7 w-14 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-purple-500/50 ${enableAudit ? "bg-purple-500" : "bg-slate-600"
                                    }`}
                            >
                                <span
                                    className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${enableAudit ? "translate-x-7" : "translate-x-0"
                                        }`}
                                />
                            </button>
                        </div>

                        {enableAudit && (
                            <div>
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                    Audit Guidelines
                                </label>
                                <textarea
                                    value={auditGuidelines}
                                    onChange={(e) => setAuditGuidelines(e.target.value)}
                                    placeholder="e.g., Strictly forbid mentioning competitors. Do not provide medical advice."
                                    rows={3}
                                    className="w-full px-4 py-3 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all resize-none"
                                />
                                <p className="text-slate-500 text-xs mt-2">
                                    Add specific rules on top of standard safety protocols (hate speech, violence, PII, etc.)
                                </p>

                                <div className="mt-6">
                                    <label className="flex items-center gap-3 p-3 bg-[#0a1628] rounded-lg border border-white/5 cursor-pointer hover:border-white/10 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={useChatKeyForAudit}
                                            onChange={(e) => setUseChatKeyForAudit(e.target.checked)}
                                            className="w-4 h-4 text-purple-500 bg-[#0a1628] border-white/20 rounded focus:ring-purple-500/50"
                                        />
                                        <div>
                                            <p className="text-white font-medium text-sm">Use same API Key as Chat Bot</p>
                                            <p className="text-slate-400 text-xs">Reuse the main bot&apos;s API key for auditing</p>
                                        </div>
                                    </label>
                                </div>

                                {!useChatKeyForAudit && (
                                    <div className="mt-4">
                                        <label className="block text-sm font-medium text-slate-300 mb-2">
                                            Audit API Key
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={showAuditApiKey ? "text" : "password"}
                                                value={auditApiKey}
                                                onChange={(e) => setAuditApiKey(e.target.value)}
                                                placeholder="Enter a dedicated DeepSeek/OpenAI key for the auditor"
                                                className="w-full px-4 py-3 pr-12 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all font-mono"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowAuditApiKey(!showAuditApiKey)}
                                                className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-300 transition-colors"
                                            >
                                                {showAuditApiKey ? (
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                                                    </svg>
                                                ) : (
                                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                                    </svg>
                                                )}
                                            </button>
                                        </div>
                                        <p className="text-slate-500 text-xs mt-2 flex items-center gap-1">
                                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                                            </svg>
                                            Enter a dedicated DeepSeek/OpenAI key for the auditor.
                                        </p>
                                    </div>
                                )}

                                <div className="mt-6">
                                    <label className="block text-sm font-medium text-slate-300 mb-2">
                                        Audit Failure Policy
                                    </label>
                                    <p className="text-slate-500 text-xs mb-3">
                                        What should happen if the Auditor API times out or fails?
                                    </p>
                                    <div className="space-y-2">
                                        <label className="flex items-center gap-3 p-3 bg-[#0a1628] rounded-lg border border-white/5 cursor-pointer hover:border-white/10 transition-colors">
                                            <input
                                                type="radio"
                                                name="auditFailPolicy"
                                                value="open"
                                                checked={auditFailPolicy === "open"}
                                                onChange={(e) => setAuditFailPolicy(e.target.value)}
                                                className="w-4 h-4 text-purple-500 bg-[#0a1628] border-white/20 focus:ring-purple-500/50"
                                            />
                                            <div>
                                                <p className="text-white font-medium text-sm">Fail Open</p>
                                                <p className="text-slate-400 text-xs">Allow message if Auditor fails/hangs (Riskier)</p>
                                            </div>
                                        </label>
                                        <label className="flex items-center gap-3 p-3 bg-[#0a1628] rounded-lg border border-white/5 cursor-pointer hover:border-white/10 transition-colors">
                                            <input
                                                type="radio"
                                                name="auditFailPolicy"
                                                value="closed"
                                                checked={auditFailPolicy === "closed"}
                                                onChange={(e) => setAuditFailPolicy(e.target.value)}
                                                className="w-4 h-4 text-purple-500 bg-[#0a1628] border-white/20 focus:ring-purple-500/50"
                                            />
                                            <div>
                                                <p className="text-white font-medium text-sm">Fail Closed</p>
                                                <p className="text-slate-400 text-xs">Block message if Auditor fails/hangs (Safer)</p>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                <div className="mt-6">
                                    <label className="block text-sm font-medium text-slate-300 mb-2">
                                        Audit Model
                                    </label>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={loadAuditModels}
                                            disabled={!(useChatKeyForAudit ? apiKey.trim() : auditApiKey.trim()) || loadingAuditModels}
                                            className="px-4 py-2 bg-purple-500/20 text-purple-400 rounded-lg text-sm font-medium hover:bg-purple-500/30 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2"
                                        >
                                            {loadingAuditModels ? (
                                                <>
                                                    <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                                    </svg>
                                                    Loading...
                                                </>
                                            ) : (
                                                <>
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                                                    </svg>
                                                    Load Models
                                                </>
                                            )}
                                        </button>
                                        {availableAuditModels.length > 0 ? (
                                            <select
                                                value={auditModel}
                                                onChange={(e) => setAuditModel(e.target.value)}
                                                className="flex-1 px-4 py-2 bg-[#0a1628] border border-white/10 rounded-lg text-white focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 cursor-pointer appearance-none transition-all"
                                            >
                                                {availableAuditModels.map(m => (
                                                    <option key={m} value={m}>{m}</option>
                                                ))}
                                            </select>
                                        ) : (
                                            <input
                                                type="text"
                                                value={auditModel}
                                                onChange={(e) => setAuditModel(e.target.value)}
                                                placeholder="deepseek-chat or gpt-3.5-turbo"
                                                className="flex-1 px-4 py-2 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 transition-all"
                                            />
                                        )}
                                    </div>
                                    <p className="text-slate-500 text-xs mt-2">
                                        Model used for auditing AI responses. Can be different from chat model.
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                <div className="bg-[#0a1628]/50 border border-dashed border-white/10 rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#5eb3f8] to-[#3b82f6] flex items-center justify-center">
                            <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                        </div>
                        <div>
                            <p className="text-white font-medium">AlumniConnect AI</p>
                            <p className="text-slate-400 text-sm">Bot profile will be created automatically when settings are saved</p>
                        </div>
                    </div>
                </div>

                <div className={`p-4 rounded-xl border ${enabled
                    ? "bg-green-500/10 border-green-500/30"
                    : "bg-slate-500/10 border-slate-500/30"
                    }`}>
                    <div className="flex items-center gap-3">
                        <div className={`w-3 h-3 rounded-full ${enabled ? "bg-green-500 animate-pulse" : "bg-slate-500"
                            }`} />
                        <p className={`text-sm font-medium ${enabled ? "text-green-400" : "text-slate-400"
                            }`}>
                            {enabled
                                ? "Icebreaker Bot is enabled and will send messages to new shuffle groups"
                                : "Icebreaker Bot is currently disabled"
                            }
                        </p>
                    </div>
                </div>
            </div>
        </main>
    );
}
