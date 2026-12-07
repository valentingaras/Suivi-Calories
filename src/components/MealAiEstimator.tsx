import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import { formatDecimalFr, parseNum, round1 } from '../utils/nutrition';

export interface EstimatedMealDraftInput {
  n: string;
  g: number;
  k: number;
  p: number;
  c: number;
  f: number;
  al: number;
}

interface EditableItem {
  key: string;
  name: string;
  g: string;
  k: string;
  p: string;
  c: string;
  f: string;
  al: string;
}

interface GroundingSource {
  title: string;
  uri: string;
}

interface MealAiEstimatorProps {
  mealLabel: string;
  onConfirmAdd: (items: EstimatedMealDraftInput[]) => void;
}

function toEditable(
  item: {
    name: string;
    g: number;
    k: number;
    p: number;
    c: number;
    f: number;
    al: number;
  },
  idx: number
): EditableItem {
  return {
    key: `ai_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
    name: item.name,
    g: item.g > 0 ? String(round1(item.g)) : '0',
    k: String(Math.round(item.k)),
    p: String(round1(item.p)),
    c: String(round1(item.c)),
    f: String(round1(item.f)),
    al: item.al > 0 ? String(round1(item.al)) : '0',
  };
}

function parseFieldZero(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const parsed = parseNum(trimmed);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function MealAiEstimator({
  mealLabel,
  onConfirmAdd,
}: MealAiEstimatorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [showReasoning, setShowReasoning] = useState(true);
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [draftItems, setDraftItems] = useState<EditableItem[] | null>(null);
  const [showAlcoholCol, setShowAlcoholCol] = useState(false);
  const [usedSearch, setUsedSearch] = useState(true);

  const inputRef = useRef<HTMLTextAreaElement>(null);

  const handleClose = () => {
    if (loading) return;
    setOpen(false);
  };

  useModalBackHandler(open, handleClose);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading]);

  const handleEstimate = async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setErrorMsg(
        'Décris brièvement ton repas (ex : Burger, frites, 1 verre de vin).'
      );
      inputRef.current?.focus();
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const resp = await fetch('/api/estimate-meal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed }),
      });

      const rawText = await resp.text();
      interface EstimateApiResponse {
        reasoning?: string;
        assumptions?: string;
        items?: Array<{
          name: string;
          g: number;
          k: number;
          p: number;
          c: number;
          f: number;
          al: number;
        }>;
        sources?: GroundingSource[];
        usedSearch?: boolean;
        error?: string;
      }
      let data: EstimateApiResponse | null = null;

      try {
        data = rawText ? (JSON.parse(rawText) as EstimateApiResponse) : null;
      } catch {
        data = null;
      }

      if (!resp.ok || !data || !Array.isArray(data.items) || data.items.length === 0) {
        if (data?.error) {
          setErrorMsg(data.error);
        } else if (resp.status === 404 || resp.status === 405) {
          setErrorMsg(
            `Service d’estimation IA absent sur cet hébergement (HTTP ${resp.status}). Cette fonction nécessite la version serveur (AI Studio), pas un hébergement statique comme GitHub Pages.`
          );
        } else if (resp.status >= 500) {
          setErrorMsg(
            `Le service d’estimation est temporairement indisponible (HTTP ${resp.status}). Réessaie dans quelques secondes.`
          );
        } else {
          setErrorMsg('Impossible d’estimer ce repas pour le moment.');
        }
        return;
      }

      const editables = data.items.map((item, idx) => toEditable(item, idx));
      setDraftItems(editables);
      setReasoning(data.reasoning || data.assumptions || '');
      setShowReasoning(true);
      setAssumptions(data.assumptions || '');
      setSources(Array.isArray(data.sources) ? data.sources : []);
      setUsedSearch(data.usedSearch !== false);
      setShowAlcoholCol(data.items.some((item) => item.al > 0));
    } catch {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setErrorMsg(
          'Tu es hors ligne : une connexion Internet est nécessaire pour estimer un repas.'
        );
      } else {
        setErrorMsg(
          'Impossible de joindre le serveur d’estimation. Vérifie ta connexion réseau ou rafraîchis la page.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQueryKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleEstimate();
    }
  };

  const updateItemField = (
    key: string,
    field: keyof Omit<EditableItem, 'key'>,
    value: string
  ) => {
    setDraftItems((prev) =>
      prev
        ? prev.map((item) =>
            item.key === key ? { ...item, [field]: value } : item
          )
        : null
    );
  };

  const removeItem = (key: string) => {
    setDraftItems((prev) => {
      if (!prev) return null;
      const next = prev.filter((item) => item.key !== key);
      return next.length > 0 ? next : null;
    });
  };

  const addBlankRow = () => {
    setDraftItems((prev) => [
      ...(prev ?? []),
      toEditable(
        { name: 'Complément', g: 0, k: 0, p: 0, c: 0, f: 0, al: 0 },
        prev?.length ?? 0
      ),
    ]);
  };

  const liveTotals = useMemo(() => {
    if (!draftItems) return { k: 0, p: 0, c: 0, f: 0, al: 0 };
    return draftItems.reduce(
      (acc, item) => ({
        k: acc.k + parseFieldZero(item.k),
        p: acc.p + parseFieldZero(item.p),
        c: acc.c + parseFieldZero(item.c),
        f: acc.f + parseFieldZero(item.f),
        al: acc.al + parseFieldZero(item.al),
      }),
      { k: 0, p: 0, c: 0, f: 0, al: 0 }
    );
  }, [draftItems]);

  const handleConfirm = () => {
    if (!draftItems || draftItems.length === 0) return;
    const valid: EstimatedMealDraftInput[] = [];
    for (const item of draftItems) {
      const name = item.name.trim();
      const k = parseFieldZero(item.k);
      const p = parseFieldZero(item.p);
      const c = parseFieldZero(item.c);
      const f = parseFieldZero(item.f);
      const al = parseFieldZero(item.al);
      const g = parseFieldZero(item.g);
      if (!name) continue;
      if (k === 0 && p === 0 && c === 0 && f === 0 && al === 0) continue;
      valid.push({
        n: name,
        g: round1(g),
        k: Math.round(k * 10) / 10,
        p: round1(p),
        c: round1(c),
        f: round1(f),
        al: round1(al),
      });
    }

    if (valid.length === 0) {
      setErrorMsg(
        'Renseigne au moins un aliment avec des calories ou macros > 0.'
      );
      return;
    }

    onConfirmAdd(valid);
    setDraftItems(null);
    setReasoning('');
    setAssumptions('');
    setSources([]);
    setQuery('');
    setErrorMsg('');
    setOpen(false);
  };

  const handleResetAndClose = () => {
    setDraftItems(null);
    setReasoning('');
    setAssumptions('');
    setSources([]);
    setErrorMsg('');
    setOpen(false);
  };

  return (
    <>
      <div className="mt-3.5 border-t border-[#EDF2EE] pt-3 dark:border-[#233229]">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#BFE6D4] bg-[#F2FBF6] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#0B7B54] transition-colors hover:bg-[#E2F5EB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D9464] dark:border-[#264D3B] dark:bg-[#13261D] dark:text-[#34D399] dark:hover:bg-[#193326] cursor-pointer"
        >
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Estimation rapide par IA (restaurant, dehors…)</span>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Estimation rapide pour ${mealLabel}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2EAE5] bg-white shadow-xl dark:border-[#25332B] dark:bg-[#16211B]">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#EDF2EE] px-4 py-3.5 sm:px-5 dark:border-[#233229]">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles
                  className="h-4 w-4 shrink-0 text-[#0D9464] dark:text-[#34D399]"
                  aria-hidden="true"
                />
                <h2 className="truncate text-sm sm:text-base font-bold text-[#14231C] dark:text-[#EAF2ED]">
                  Estimer un repas · {mealLabel}
                </h2>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleClose}
                aria-label="Fermer"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5B6E64] transition-colors hover:bg-[#EDF3EF] disabled:opacity-40 dark:text-[#98ABA0] dark:hover:bg-[#1F2E25] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
              <div>
                <label
                  htmlFor="meal-ai-modal-input"
                  className="mb-1.5 block text-xs font-medium text-[#52655B] dark:text-[#98ABA0]"
                >
                  Décris ce que tu as mangé (la recherche Google s’occupe des macros)
                </label>
                <textarea
                  id="meal-ai-modal-input"
                  ref={inputRef}
                  rows={2}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleQueryKeyDown}
                  disabled={loading}
                  placeholder="Ex : Entrecôte 250 g sauce poivre, frites, 1 verre de vin rouge…"
                  className="w-full resize-none rounded-xl border border-[#D4DFD8] bg-[#FAFDFB] px-3.5 py-2.5 text-sm text-[#14231C] placeholder:text-[#8A9B91] focus:border-[#0D9464] focus:bg-white focus:outline-none disabled:opacity-60 dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED] dark:placeholder:text-[#6B7E73] dark:focus:border-[#34D399]"
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleEstimate()}
                  className="mt-2.5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#BFE6D4] bg-[#ECF8F1] px-4 py-2 text-xs sm:text-sm font-semibold text-[#0B7B54] transition-colors hover:bg-[#DCF3E7] disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#264D3B] dark:bg-[#153125] dark:text-[#34D399] dark:hover:bg-[#1B3E2E] cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Recherche Google & estimation en cours…</span>
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {draftItems ? 'Recalculer avec l’IA' : 'Estimer le repas'}
                      </span>
                    </>
                  )}
                </button>
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#F5C6C3] bg-[#FEF4F3] px-3 py-2 text-xs font-medium text-[#C63B31] dark:border-[#5C2624] dark:bg-[#2A1515] dark:text-[#FCA5A5]"
                >
                  {errorMsg}
                </p>
              )}

              {draftItems && (
                <div className="rounded-xl border border-[#CFE4D8] bg-[#F7FBF9] p-3 dark:border-[#294034] dark:bg-[#111C16]">
                  <div className="mb-2.5">
                    <h3 className="text-xs font-bold text-[#14231C] dark:text-[#EAF2ED]">
                      Aperçu modifiable
                    </h3>
                    {!usedSearch && (
                      <p className="mt-0.5 text-[11px] leading-snug text-[#B45309] dark:text-[#FBBF24]">
                        Estimation IA directe (quota Recherche Google temporairement indisponible).
                      </p>
                    )}
                  </div>

                  {(reasoning || assumptions) && (
                    <div className="mb-3 rounded-lg border border-[#DCE6DF] bg-white px-2.5 py-2 dark:border-[#25362C] dark:bg-[#16211B]">
                      <button
                        type="button"
                        onClick={() => setShowReasoning((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-semibold text-[#0B7B54] dark:text-[#34D399] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Brain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Raisonnement de l’IA</span>
                        </span>
                        {showReasoning ? (
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                      {showReasoning && (
                        <div className="mt-1.5 space-y-1 border-t border-[#EDF2EE] pt-1.5 text-[11px] leading-relaxed text-[#3F5247] dark:border-[#233229] dark:text-[#BDD0C4]">
                          {(reasoning || assumptions)
                            .split(/\n|\s+(?=-\s+)/)
                            .map((line) => line.trim())
                            .filter(Boolean)
                            .map((line, i) => (
                              <p key={i}>{line}</p>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {draftItems.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-lg border border-[#DCE6DF] bg-white p-2.5 dark:border-[#25362C] dark:bg-[#16211B]"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              updateItemField(item.key, 'name', e.target.value)
                            }
                            aria-label="Nom de l’aliment"
                            className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-2.5 py-1 text-xs font-semibold text-[#14231C] focus:border-[#0D9464] focus:bg-white focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED] dark:focus:border-[#34D399]"
                          />
                          <button
                            type="button"
                            onClick={() => removeItem(item.key)}
                            aria-label={`Supprimer ${item.name}`}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#7A8C82] transition-colors hover:bg-[#FEECEC] hover:text-[#C63B31] dark:text-[#86998E] dark:hover:bg-[#3A1B1B] dark:hover:text-[#FCA5A5] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>

                        <div
                          className={`mt-2 grid gap-1.5 ${
                            showAlcoholCol
                              ? 'grid-cols-3 sm:grid-cols-6'
                              : 'grid-cols-5'
                          }`}
                        >
                          <div>
                            <span className="mb-0.5 block text-[10px] font-medium text-[#5B6E64] dark:text-[#98ABA0]">
                              g / mL
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.g}
                              onChange={(e) =>
                                updateItemField(item.key, 'g', e.target.value)
                              }
                              aria-label="Grammes"
                              className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-medium tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                          </div>
                          <div>
                            <span className="mb-0.5 block text-[10px] font-semibold text-[#0B7B54] dark:text-[#34D399]">
                              kcal
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.k}
                              onChange={(e) =>
                                updateItemField(item.key, 'k', e.target.value)
                              }
                              aria-label="Calories"
                              className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-bold tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                          </div>
                          <div>
                            <span className="mb-0.5 block text-[10px] font-medium text-[#DC2626] dark:text-[#F87171]">
                              Prot.
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.p}
                              onChange={(e) =>
                                updateItemField(item.key, 'p', e.target.value)
                              }
                              aria-label="Protéines"
                              className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-medium tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                          </div>
                          <div>
                            <span className="mb-0.5 block text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                              Gluc.
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.c}
                              onChange={(e) =>
                                updateItemField(item.key, 'c', e.target.value)
                              }
                              aria-label="Glucides"
                              className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-medium tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                          </div>
                          <div>
                            <span className="mb-0.5 block text-[10px] font-medium text-[#CA8A04] dark:text-[#EAB308]">
                              Lip.
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.f}
                              onChange={(e) =>
                                updateItemField(item.key, 'f', e.target.value)
                              }
                              aria-label="Lipides"
                              className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-medium tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                          </div>
                          {showAlcoholCol && (
                            <div>
                              <span className="mb-0.5 block text-[10px] font-medium text-[#7C3AED] dark:text-[#A78BFA]">
                                Alc. (g)
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={item.al}
                                onChange={(e) =>
                                  updateItemField(item.key, 'al', e.target.value)
                                }
                                aria-label="Alcool (g)"
                                className="min-h-[36px] w-full rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-1.5 py-1 text-xs font-medium tabular-nums text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={addBlankRow}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#0B7B54] transition-colors hover:bg-[#E2F5EB] dark:text-[#34D399] dark:hover:bg-[#193528] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Ajouter une ligne
                      </button>
                      {!showAlcoholCol && (
                        <button
                          type="button"
                          onClick={() => setShowAlcoholCol(true)}
                          className="inline-flex min-h-[32px] items-center rounded-lg px-2 py-1 text-[11px] font-medium text-[#5B6E64] transition-colors hover:bg-[#EDF3EF] dark:text-[#98ABA0] dark:hover:bg-[#1D2B23] cursor-pointer"
                        >
                          + Alcool
                        </button>
                      )}
                    </div>

                    <p className="text-xs font-medium tabular-nums text-[#52655B] dark:text-[#98ABA0]">
                      Total :{' '}
                      <strong className="text-[#14231C] dark:text-[#EAF2ED]">
                        {Math.round(liveTotals.k)} kcal
                      </strong>{' '}
                      · P {formatDecimalFr(liveTotals.p)} · G{' '}
                      {formatDecimalFr(liveTotals.c)} · L{' '}
                      {formatDecimalFr(liveTotals.f)}
                      {liveTotals.al > 0
                        ? ` · Alc ${formatDecimalFr(liveTotals.al / 10)} d`
                        : ''}
                    </p>
                  </div>

                  {sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#DFECE4] pt-2 text-[11px] text-[#5B6E64] dark:border-[#24372D] dark:text-[#98ABA0]">
                      <span>Sources Google :</span>
                      {sources.map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-[180px] items-center gap-1 truncate font-medium text-[#0B7B54] underline decoration-[#A7DEC1] underline-offset-2 hover:text-[#085D3F] dark:text-[#34D399] dark:decoration-[#245A41]"
                        >
                          <span className="truncate">{src.title}</span>
                          <ExternalLink
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            {draftItems && (
              <div className="flex gap-2 border-t border-[#EDF2EE] bg-white px-4 py-3 sm:px-5 dark:border-[#233229] dark:bg-[#16211B]">
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0D9464] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#0A7A52] dark:bg-[#10B981] dark:text-[#072216] dark:hover:bg-[#34D399] cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Ajouter à {mealLabel} ({Math.round(liveTotals.k)} kcal)
                </button>
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#DCE5DF] bg-white px-3.5 py-2 text-xs font-semibold text-[#52655B] transition-colors hover:bg-[#EDF3EF] dark:border-[#2C3C32] dark:bg-[#16211B] dark:text-[#98ABA0] dark:hover:bg-[#1D2B23] cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
