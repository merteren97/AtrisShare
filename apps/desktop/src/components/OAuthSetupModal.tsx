import { useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileJson,
  ShieldCheck,
  Upload,
  X
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import { openExternalUrl } from "../lib/api.ts";

interface OAuthSetupModalProps {
  dict: Dictionary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (clientJson: unknown) => Promise<void>;
  onSaveAndConnect?: (clientJson: unknown) => Promise<void>;
}

const API_CHIPS = ["YouTube Data API v3", "YouTube Analytics API"] as const;
const CLOUD_LIBRARY_URL = "https://console.cloud.google.com/apis/library";
const CLOUD_CREDENTIALS_URL = "https://console.cloud.google.com/apis/credentials";
const CLOUD_AUDIENCE_URL = "https://console.cloud.google.com/auth/audience";

type WizardStep = 1 | 2 | 3;

interface ValidationResult {
  valid: boolean;
  clientId?: string;
  error?: "invalid_json" | "missing_client_id";
  parsed?: unknown;
}

function validateDesktopOAuthJson(raw: string): ValidationResult | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      installed?: { client_id?: unknown; client_secret?: unknown };
    };
    if (!parsed || typeof parsed !== "object") {
      return { valid: false, error: "invalid_json" };
    }
    const clientId = parsed.installed?.client_id;
    if (typeof clientId !== "string" || !clientId.trim()) {
      return { valid: false, error: "missing_client_id" };
    }
    return { valid: true, clientId: clientId.trim(), parsed };
  } catch {
    return { valid: false, error: "invalid_json" };
  }
}

export function OAuthSetupModal({
  dict,
  open,
  onOpenChange,
  onSave,
  onSaveAndConnect
}: OAuthSetupModalProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [rawJson, setRawJson] = useState("");
  const [copiedApi, setCopiedApi] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateDesktopOAuthJson(rawJson), [rawJson]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setError(null);
      setDragActive(false);
    }
    onOpenChange(next);
  };

  const handleCopyApi = async (apiName: string) => {
    try {
      await navigator.clipboard.writeText(apiName);
      setCopiedApi(apiName);
      window.setTimeout(() => {
        setCopiedApi((prev) => (prev === apiName ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      setRawJson(text);
    } catch {
      setError(dict.oauth.invalidJson);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    if (!validation || !validation.valid || !validation.parsed) {
      setError(dict.oauth.invalidJson);
      return;
    }
    setSaving(true);
    try {
      if (onSaveAndConnect) {
        await onSaveAndConnect(validation.parsed);
      } else {
        await onSave(validation.parsed);
      }
      setRawJson("");
      setStep(1);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setSaving(false);
    }
  };

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: 1, label: dict.oauth.step1Pill },
    { id: 2, label: dict.oauth.step2Pill },
    { id: 3, label: dict.oauth.step3Pill }
  ];

  const truncatedClientId =
    validation?.clientId && validation.clientId.length > 34
      ? `${validation.clientId.slice(0, 18)}…${validation.clientId.slice(-12)}`
      : validation?.clientId;

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content className="modal-animate studio-island fixed left-1/2 top-1/2 z-50 w-[min(94vw,600px)] -translate-x-1/2 -translate-y-1/2 p-5 shadow-2xl">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <Dialog.Title className="text-[16px] font-semibold text-[var(--text-primary)]">
                  {dict.oauth.title}
                </Dialog.Title>
                <Dialog.Description className="text-[12px] text-[var(--text-secondary)]">
                  {dict.oauth.description}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                aria-label={dict.oauth.cancel}
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* 3-Step Visual Step Pills */}
          <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1">
            {steps.map((s) => {
              const active = step === s.id;
              const completed = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(s.id);
                  }}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-all ${
                    active
                      ? "bg-[var(--accent)] text-white shadow-sm"
                      : completed
                        ? "bg-emerald-500/12 text-emerald-600 hover:bg-emerald-500/18 dark:text-emerald-400"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {completed && <Check className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </div>

          {/* Step Body */}
          <div className="mt-4 min-h-[250px]">
            {step === 1 && (
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {dict.oauth.step1Heading}
                  </h3>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {dict.oauth.step1Hint}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void openExternalUrl(CLOUD_LIBRARY_URL)}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                >
                  <span>{dict.oauth.openCloudLibrary}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>

                <div className="space-y-2 pt-1">
                  <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    {dict.oauth.enableApisLabel}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {API_CHIPS.map((api) => {
                      const isCopied = copiedApi === api;
                      return (
                        <button
                          key={api}
                          type="button"
                          onClick={() => void handleCopyApi(api)}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12.5px] font-medium transition-all ${
                            isCopied
                              ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]"
                          }`}
                        >
                          <span className="font-mono text-[12px]">{api}</span>
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          )}
                          <span className="text-[10.5px] font-semibold opacity-80">
                            {isCopied ? dict.oauth.copiedApi : dict.oauth.copyApi}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-4">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {dict.oauth.step2Heading}
                  </h3>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {dict.oauth.step2Hint}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(CLOUD_CREDENTIALS_URL)}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <span>{dict.oauth.openCloudCredentials}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(CLOUD_AUDIENCE_URL)}
                    className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-[12.5px] font-semibold text-amber-600 transition-colors hover:border-amber-500 hover:bg-amber-500/20 dark:text-amber-300"
                  >
                    <span>Audience / Test Kullanıcıları</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-amber-700 dark:text-amber-200">
                  <strong>Önemli:</strong> <code>Use this client for an AI-powered agent</code> kutusunu <strong>işaretlemeyin</strong>. Ayrıca <strong>Error 403</strong> almamak için <strong>Audience → Test users</strong> kısmına YouTube kanalınızın Gmail adresini ekleyin.
                </div>

                <ol className="space-y-2.5 pt-1 text-[12.5px] text-[var(--text-secondary)]">
                  {[dict.oauth.step2Bullet1, dict.oauth.step2Bullet2, dict.oauth.step2Bullet3].map(
                    (bullet, index) => (
                      <li
                        key={index}
                        className="flex items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent)]">
                          {index + 1}
                        </span>
                        <span className="leading-snug text-[var(--text-primary)]">{bullet}</span>
                      </li>
                    )
                  )}
                </ol>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3">
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => void handleFileChange(e.target.files?.[0])}
                />

                {/* Drag & Drop JSON Zone */}
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    void handleFileChange(e.dataTransfer.files?.[0]);
                  }}
                  className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-all ${
                    dragActive
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : validation?.valid
                        ? "border-emerald-500/45 bg-emerald-500/8"
                        : "border-[var(--border-strong)] bg-[var(--bg-elevated)]/45 hover:border-[var(--accent)]/60"
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                      validation?.valid
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-[var(--bg-surface)] text-[var(--accent)]"
                    }`}
                  >
                    {validation?.valid ? (
                      <CheckCircle2 className="h-5 w-5" />
                    ) : (
                      <Upload className="h-4.5 w-4.5" />
                    )}
                  </div>
                  <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.oauth.dropJsonTitle}
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {dict.oauth.dropJsonHint}
                  </div>
                </button>

                {/* Live Validation Badge */}
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)]">
                    <FileJson className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>{dict.oauth.pasteLabel}</span>
                  </label>
                  {validation && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        validation.valid
                          ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                          : "border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400"
                      }`}
                    >
                      {validation.valid ? (
                        <>
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          <span>{dict.oauth.jsonValidBadge}</span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="h-3 w-3 shrink-0" />
                          <span>
                            {validation.error === "missing_client_id"
                              ? dict.oauth.jsonMissingClientId
                              : dict.oauth.jsonInvalidBadge}
                          </span>
                        </>
                      )}
                    </span>
                  )}
                </div>

                {validation?.valid && truncatedClientId && (
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-3 py-1.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    installed.client_id: {truncatedClientId}
                  </div>
                )}

                <textarea
                  value={rawJson}
                  onChange={(e) => {
                    setError(null);
                    setRawJson(e.target.value);
                  }}
                  placeholder={dict.oauth.pastePlaceholder}
                  rows={5}
                  spellCheck={false}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />

                {error && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[12px] text-red-500 dark:text-red-400">
                    {error}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Footer Navigation */}
          <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep((prev) => (prev - 1) as WizardStep);
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{dict.oauth.backButton}</span>
                </button>
              ) : (
                <Dialog.Close asChild>
                  <button
                    type="button"
                    className="rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    {dict.oauth.cancel}
                  </button>
                </Dialog.Close>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={() => setStep((prev) => (prev + 1) as WizardStep)}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                >
                  <span>{dict.oauth.nextButton}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving || !validation?.valid}
                  onClick={() => void handleSubmit()}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? dict.oauth.saving : dict.oauth.saveAndConnectButton}
                </button>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
