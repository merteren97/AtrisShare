import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, RefreshCw, Search, Sparkles } from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import type { AiProviderId, AiProviderInfo, AiProvidersResponse } from "../lib/types.ts";

interface AiSelectorPopoverProps {
  dict: Dictionary;
  providersData: AiProvidersResponse | null;
  activeProvider: string;
  activeModel: string | null;
  loading?: boolean;
  onRefresh: (refresh?: boolean) => void;
  onSelect: (provider: AiProviderId, model: string | null) => void;
}

const FALLBACK_PROVIDERS: AiProviderInfo[] = [
  { id: "auto", label: "Auto", available: true, defaultModel: null, models: [] },
  { id: "local", label: "Local", available: true, defaultModel: null, models: [] },
  { id: "agy", label: "Antigravity (agy)", available: false, defaultModel: null, models: [] },
  { id: "codex", label: "Codex", available: false, defaultModel: null, models: [] },
  { id: "opencode", label: "OpenCode", available: false, defaultModel: null, models: [] }
];

function getProviderDisplayLabel(provider: AiProviderInfo, dict: Dictionary): string {
  if (provider.id === "auto") return dict.aiSelector.autoLabel;
  if (provider.id === "local") return dict.aiSelector.localLabel;
  return provider.label;
}

function shortenModelName(model: string): string {
  const parts = model.split("/");
  const base = parts[parts.length - 1] ?? model;
  return base.length > 22 ? `${base.slice(0, 20)}…` : base;
}

export function AiSelectorPopover({
  dict,
  providersData,
  activeProvider,
  activeModel,
  loading = false,
  onRefresh,
  onSelect
}: AiSelectorPopoverProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [customModelId, setCustomModelId] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const providers = useMemo(
    () => (providersData?.providers?.length ? providersData.providers : FALLBACK_PROVIDERS),
    [providersData]
  );

  const currentProviderId = (activeProvider || providersData?.activeProvider || "auto") as AiProviderId;
  const currentProvider =
    providers.find((p) => p.id === currentProviderId) ?? providers[0] ?? FALLBACK_PROVIDERS[0]!;
  const currentModel = activeModel ?? providersData?.activeModel ?? null;

  useEffect(() => {
    setSearchQuery("");
    setCustomModelId("");
  }, [currentProvider.id, open]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return currentProvider.models;
    return currentProvider.models.filter(
      (m) => m.id.toLowerCase().includes(q) || (m.label && m.label.toLowerCase().includes(q))
    );
  }, [currentProvider.models, searchQuery]);

  const showModelSection =
    currentProvider.models.length > 0 ||
    (currentProvider.id !== "auto" && currentProvider.id !== "local");

  const handleApplyCustomModel = () => {
    const trimmed = customModelId.trim();
    if (!trimmed) return;
    onSelect(currentProvider.id, trimmed);
    setCustomModelId("");
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const pillLabel = currentModel
    ? shortenModelName(currentModel)
    : getProviderDisplayLabel(currentProvider, dict);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onRefresh();
        }}
        title={dict.aiSelector.tooltip}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex h-7.5 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold transition-all lg:px-3 ${
          open
            ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_0_16px_-6px_rgba(244,63,94,0.55)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        }`}
      >
        <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" />
        <span className="hidden lg:inline">{dict.aiSelector.buttonPrefix}</span>
        <span className="hidden opacity-50 lg:inline">·</span>
        <span className="hidden max-w-[116px] truncate lg:inline">{pillLabel}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 opacity-70 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: "easeOut" }}
            className="studio-island absolute right-0 top-[calc(100%+8px)] z-50 w-[min(92vw,310px)] overflow-hidden backdrop-blur-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span className="truncate">{dict.aiSelector.title}</span>
                </div>
                <p className="truncate text-[10.5px] text-[var(--text-muted)]">
                  {dict.aiSelector.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRefresh(true)}
                disabled={loading}
                title={dict.aiSelector.refresh}
                aria-label={dict.aiSelector.refresh}
                className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>

            {/* Providers list */}
            <div className="p-2 space-y-1">
              {providers.map((provider) => {
                const isSelected = provider.id === currentProvider.id;
                const isDisabled = !provider.available && !isSelected;
                return (
                  <button
                    key={provider.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      if (provider.id !== currentProvider.id) {
                        onSelect(provider.id, null);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-all ${
                      isSelected
                        ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]"
                        : provider.available
                          ? "border-transparent bg-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]/80"
                          : "cursor-not-allowed border-transparent bg-transparent opacity-50"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-2 w-2 shrink-0 rounded-full ${
                          isSelected
                            ? "bg-[var(--accent)] shadow-[0_0_8px_rgba(244,63,94,0.8)]"
                            : provider.available
                              ? "bg-emerald-500/80"
                              : "bg-[var(--text-muted)]/40"
                        }`}
                      />
                      <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                        {getProviderDisplayLabel(provider, dict)}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                        provider.available
                          ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                      }`}
                    >
                      {provider.available
                        ? dict.aiSelector.installed
                        : dict.aiSelector.notInstalled}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Models list & custom model ID for active provider */}
            {showModelSection && (
              <div className="border-t border-[var(--border-subtle)] p-2">
                <div className="px-1.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {dict.aiSelector.modelsLabel}
                </div>

                {currentProvider.models.length > 6 && (
                  <div className="relative mb-1.5">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={dict.aiSelector.searchPlaceholder}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pl-6.5 pr-2 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                )}

                <div className="max-h-[220px] space-y-0.5 overflow-y-auto thin-scroll pr-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(currentProvider.id, null);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                      currentModel === null
                        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="truncate">
                      {dict.aiSelector.defaultModel}
                      {currentProvider.defaultModel && (
                        <span className="ml-1 font-mono text-[10px] opacity-70">
                          ({shortenModelName(currentProvider.defaultModel)})
                        </span>
                      )}
                    </span>
                    {currentModel === null && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>

                  {filteredModels.map((m) => {
                    const selected = currentModel === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelect(currentProvider.id, m.id);
                          setOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                          selected
                            ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="truncate font-mono text-[11px]">{m.label || m.id}</span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}

                  {searchQuery.trim() && filteredModels.length === 0 && (
                    <p className="px-2.5 py-2 text-[11px] text-[var(--text-muted)]">
                      {dict.aiSelector.noSearchMatch}
                    </p>
                  )}

                  {!searchQuery.trim() && currentProvider.models.length === 0 && (
                    <p className="px-2.5 py-1.5 text-[10.5px] text-[var(--text-muted)]">
                      {dict.aiSelector.emptyModels}
                    </p>
                  )}
                </div>

                {/* Compact custom model ID input */}
                <div className="mt-2 flex items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                  <input
                    type="text"
                    value={customModelId}
                    onChange={(e) => setCustomModelId(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleApplyCustomModel();
                      }
                    }}
                    placeholder={dict.aiSelector.customModelPlaceholder}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!customModelId.trim()}
                    onClick={handleApplyCustomModel}
                    className="shrink-0 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {dict.aiSelector.applyCustomModel}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
