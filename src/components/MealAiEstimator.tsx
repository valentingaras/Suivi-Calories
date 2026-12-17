import { type ClipboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useModalBackHandler } from '../hooks/useModalBackHandler';
import type { Food } from '../types/nutrition';
import {
  buildMealEstimationPrompt,
  getAiProviderMeta,
  getSavedAiProvider,
  parseAiMealResponse,
  type AiProviderId,
} from '../utils/mealPromptParser';
import {
  capitalizeFoodName,
  formatDecimalFr,
  parseNum,
  round1,
} from '../utils/nutrition';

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

interface MealAiEstimatorProps {
  mealLabel: string;
  onConfirmAdd: (items: EstimatedMealDraftInput[]) => void;
  onSaveFoodToList?: (food: Omit<Food, 'id'>) => 'added' | 'updated';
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

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function MealAiEstimator({
  mealLabel,
  onConfirmAdd,
  onSaveFoodToList,
}: MealAiEstimatorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState<AiProviderId>(() => getSavedAiProvider());
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [launchNotice, setLaunchNotice] = useState('');

  const [pastedResponse, setPastedResponse] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [showReasoning, setShowReasoning] = useState(true);
  const [draftItems, setDraftItems] = useState<EditableItem[] | null>(null);
  const [showAlcoholCol, setShowAlcoholCol] = useState(false);
  const [savedItemKeys, setSavedItemKeys] = useState<Record<string, 'added' | 'updated'>>({});
  const [saveMealOpen, setSaveMealOpen] = useState(false);
  const [saveMealName, setSaveMealName] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  const handleClose = () => {
    setOpen(false);
  };

  useModalBackHandler(open, handleClose);

  useEffect(() => {
    if (open) {
      setProvider(getSavedAiProvider());
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const trimmedQuery = query.trim();
  const promptText = useMemo(
    () => (trimmedQuery.length >= 2 ? buildMealEstimationPrompt(trimmedQuery) : ''),
    [trimmedQuery]
  );
  const providerMeta = useMemo(() => getAiProviderMeta(provider), [provider]);
  const launchUrl = useMemo(() => {
    if (!promptText || !providerMeta.buildUrl) return undefined;
    return providerMeta.buildUrl(promptText);
  }, [promptText, providerMeta]);

  const triggerCopyFeedback = () => {
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  const ensureValidQuery = (): boolean => {
    if (trimmedQuery.length < 2) {
      setErrorMsg(
        'Décris d’abord ton repas (ex : Entrecôte 250 g, frites, 1 verre de vin).'
      );
      inputRef.current?.focus();
      return false;
    }
    setErrorMsg('');
    return true;
  };

  const handleCopyOnly = async () => {
    if (!ensureValidQuery() || !promptText) return;
    const ok = await copyTextToClipboard(promptText);
    if (ok) {
      triggerCopyFeedback();
      setLaunchNotice(
        'Prompt copié ! Colle-le dans ton appli IA puis reviens coller sa réponse ci-dessous.'
      );
    } else {
      setShowPromptPreview(true);
      setLaunchNotice(
        'Copie automatique bloquée : sélectionne et copie le prompt ci-dessous.'
      );
    }
  };

  const handleShareToApp = async () => {
    if (!ensureValidQuery() || !promptText) return;
    await copyTextToClipboard(promptText);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Estimation repas',
          text: promptText,
        });
        setLaunchNotice(
          'Prompt partagé (et copié). Reviens coller la réponse JSON de l’IA ci-dessous.'
        );
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }
    triggerCopyFeedback();
    setLaunchNotice(
      'Partage système indisponible ici : prompt copié dans le presse-papier.'
    );
  };

  const parseResponseText = (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      setErrorMsg('Colle d’abord la réponse obtenue depuis ton assistant IA.');
      pasteRef.current?.focus();
      return;
    }

    const parsed = parseAiMealResponse(clean);
    if (!parsed || parsed.items.length === 0) {
      setErrorMsg(
        'Format non reconnu. Colle de préférence le bloc JSON renvoyé par l’IA (ou un tableau / liste avec kcal et macros).'
      );
      return;
    }

    setErrorMsg('');
    const editables = parsed.items.map((item, idx) => toEditable(item, idx));
    setDraftItems(editables);
    setReasoning(parsed.reasoning);
    setShowReasoning(Boolean(parsed.reasoning));
    setShowAlcoholCol(parsed.items.some((item) => item.al > 0));
    setSavedItemKeys({});
    setSaveMealOpen(false);
    setSaveNotice('');
  };

  const handlePasteFromClipboard = async () => {
    setErrorMsg('');
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const text = await navigator.clipboard.readText();
        if (text && text.trim()) {
          setPastedResponse(text);
          parseResponseText(text);
          return;
        }
      }
      setErrorMsg('Presse-papier vide ou accès bloqué : colle manuellement dans la zone.');
      pasteRef.current?.focus();
    } catch {
      setErrorMsg('Appuie longuement dans la zone ci-dessous pour coller la réponse.');
      pasteRef.current?.focus();
    }
  };

  const handleResponsePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && pasted.trim()) {
      setTimeout(() => {
        parseResponseText(pasted);
      }, 0);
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
    setPastedResponse('');
    setQuery('');
    setLaunchNotice('');
    setSavedItemKeys({});
    setSaveMealOpen(false);
    setSaveMealName('');
    setSaveNotice('');
    setErrorMsg('');
    setOpen(false);
  };

  const handleResetAndClose = () => {
    setDraftItems(null);
    setReasoning('');
    setPastedResponse('');
    setLaunchNotice('');
    setSavedItemKeys({});
    setSaveMealOpen(false);
    setSaveMealName('');
    setSaveNotice('');
    setErrorMsg('');
    setOpen(false);
  };

  const buildFoodPer100g = (
    name: string,
    g: number,
    k: number,
    p: number,
    c: number,
    f: number,
    al: number
  ): Omit<Food, 'id'> => {
    const hasWeight = g > 0;
    const ratio = hasWeight ? 100 / g : 1;
    return {
      n: capitalizeFoodName(name) || name.trim(),
      k: Math.round(k * ratio),
      p: round1(p * ratio),
      c: round1(c * ratio),
      f: round1(f * ratio),
      ...(al > 0 ? { a: round1(al * ratio) } : {}),
      ...(hasWeight ? { u: round1(g) } : {}),
    };
  };

  const handleSaveSingleItemToFoods = (item: EditableItem) => {
    if (!onSaveFoodToList) return;
    const name = item.name.trim();
    const k = parseFieldZero(item.k);
    const p = parseFieldZero(item.p);
    const c = parseFieldZero(item.c);
    const f = parseFieldZero(item.f);
    const al = parseFieldZero(item.al);
    const g = parseFieldZero(item.g);
    if (!name || (k === 0 && p === 0 && c === 0 && f === 0 && al === 0)) {
      setErrorMsg('Renseigne un nom et des valeurs > 0 pour enregistrer cet aliment.');
      return;
    }
    setErrorMsg('');
    const foodData = buildFoodPer100g(name, g, k, p, c, f, al);
    const status = onSaveFoodToList(foodData);
    setSavedItemKeys((prev) => ({ ...prev, [item.key]: status }));
    setSaveNotice(
      status === 'updated'
        ? `« ${foodData.n} » mis à jour dans Aliments${foodData.u ? ` (1 portion = ${formatDecimalFr(foodData.u)} g)` : ''}.`
        : `« ${foodData.n} » ajouté à la liste des aliments${foodData.u ? ` (1 portion = ${formatDecimalFr(foodData.u)} g)` : ''}.`
    );
  };

  const handleOpenSaveWholeMeal = () => {
    if (!draftItems || draftItems.length === 0) return;
    const defaultName =
      trimmedQuery.length >= 2 && trimmedQuery.length <= 55
        ? capitalizeFoodName(trimmedQuery)
        : draftItems
            .map((it) => it.name.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(' + ');
    setSaveMealName(defaultName);
    setSaveMealOpen((prev) => !prev);
  };

  const handleSaveWholeMealToFoods = () => {
    if (!onSaveFoodToList || !draftItems || draftItems.length === 0) return;
    const cleanName = capitalizeFoodName(saveMealName);
    if (!cleanName) {
      setErrorMsg('Donne un nom au repas pour l’enregistrer dans Aliments.');
      return;
    }
    const sums = draftItems.reduce(
      (acc, item) => ({
        g: acc.g + parseFieldZero(item.g),
        k: acc.k + parseFieldZero(item.k),
        p: acc.p + parseFieldZero(item.p),
        c: acc.c + parseFieldZero(item.c),
        f: acc.f + parseFieldZero(item.f),
        al: acc.al + parseFieldZero(item.al),
      }),
      { g: 0, k: 0, p: 0, c: 0, f: 0, al: 0 }
    );
    if (sums.k === 0 && sums.p === 0 && sums.c === 0 && sums.f === 0 && sums.al === 0) {
      setErrorMsg('Le repas doit contenir des calories ou macros > 0.');
      return;
    }
    setErrorMsg('');
    const foodData = buildFoodPer100g(
      cleanName,
      sums.g,
      sums.k,
      sums.p,
      sums.c,
      sums.f,
      sums.al
    );
    const status = onSaveFoodToList(foodData);
    setSaveMealOpen(false);
    setSaveNotice(
      status === 'updated'
        ? `Repas « ${foodData.n} » mis à jour dans Aliments${foodData.u ? ` (1 portion = ${formatDecimalFr(foodData.u)} g)` : ''}.`
        : `Repas « ${foodData.n} » ajouté à la liste des aliments${foodData.u ? ` (1 portion = ${formatDecimalFr(foodData.u)} g)` : ''}.`
    );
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
          <span>Estimer un repas via prompt IA (restaurant, dehors…)</span>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3.5 backdrop-blur-xs sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Estimation par prompt IA pour ${mealLabel}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClose();
          }}
        >
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2EAE5] bg-white shadow-xl dark:border-[#25332B] dark:bg-[#16211B]">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#EDF2EE] px-4 py-3.5 sm:px-5 dark:border-[#233229]">
              <div className="flex min-w-0 items-center gap-2">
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
                onClick={handleClose}
                aria-label="Fermer"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5B6E64] transition-colors hover:bg-[#EDF3EF] dark:text-[#98ABA0] dark:hover:bg-[#1F2E25] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {/* Step 1: Describe meal & launch/copy prompt */}
              <div className="space-y-2.5">
                <label
                  htmlFor="meal-ai-modal-input"
                  className="block truncate text-xs font-semibold text-[#14231C] dark:text-[#EAF2ED]"
                >
                  1. Décris ton repas
                </label>

                <textarea
                  id="meal-ai-modal-input"
                  ref={inputRef}
                  rows={2}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ex : Entrecôte 250 g sauce poivre, frites, 1 verre de vin rouge…"
                  className="w-full resize-none rounded-xl border border-[#D4DFD8] bg-[#FAFDFB] px-3.5 py-2.5 text-sm text-[#14231C] placeholder:text-[#8A9B91] focus:border-[#0D9464] focus:bg-white focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED] dark:placeholder:text-[#6B7E73] dark:focus:border-[#34D399]"
                />

                {provider === 'copy' ? (
                  <button
                    type="button"
                    onClick={() => void handleCopyOnly()}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#BFE6D4] bg-[#ECF8F1] px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#0B7B54] transition-colors hover:bg-[#DCF3E7] dark:border-[#264D3B] dark:bg-[#153125] dark:text-[#34D399] dark:hover:bg-[#1B3E2E] cursor-pointer"
                  >
                    {copyFeedback ? (
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {copyFeedback ? 'Prompt copié !' : 'Copier le prompt'}
                    </span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {provider === 'share' ? (
                      <button
                        type="button"
                        onClick={() => void handleShareToApp()}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#BFE6D4] bg-[#ECF8F1] px-2.5 py-2 text-xs font-semibold text-[#0B7B54] transition-colors hover:bg-[#DCF3E7] dark:border-[#264D3B] dark:bg-[#153125] dark:text-[#34D399] dark:hover:bg-[#1B3E2E] whitespace-nowrap cursor-pointer"
                      >
                        <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Ouvrir une appli</span>
                      </button>
                    ) : (
                      <a
                        href={launchUrl || '#'}
                        target={launchUrl ? '_blank' : undefined}
                        rel={launchUrl ? 'noopener noreferrer' : undefined}
                        onClick={(e) => {
                          if (!ensureValidQuery() || !promptText) {
                            e.preventDefault();
                            return;
                          }
                          void copyTextToClipboard(promptText);
                          triggerCopyFeedback();
                          setLaunchNotice(
                            providerMeta.supportsPrefillUrl
                              ? `Prompt pré-rempli et copié ! Envoie-le dans ${providerMeta.label}, puis colle sa réponse ci-dessous.`
                              : `Prompt copié ! Colle-le dans ${providerMeta.label}, puis reviens coller sa réponse ci-dessous.`
                          );
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#BFE6D4] bg-[#ECF8F1] px-2.5 py-2 text-xs font-semibold text-[#0B7B54] transition-colors hover:bg-[#DCF3E7] dark:border-[#264D3B] dark:bg-[#153125] dark:text-[#34D399] dark:hover:bg-[#1B3E2E] whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Ouvrir {providerMeta.label}</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCopyOnly()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5DF] bg-[#FAFDFB] px-2.5 py-2 text-xs font-semibold text-[#3F5247] transition-colors hover:bg-[#EDF3EF] dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#BDD0C4] dark:hover:bg-[#1D2B23] whitespace-nowrap cursor-pointer"
                    >
                      {copyFeedback ? (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[#0D9464] dark:text-[#34D399]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {copyFeedback ? 'Prompt copié !' : 'Copier le prompt'}
                      </span>
                    </button>
                  </div>
                )}

                {launchNotice && (
                  <p className="text-[11px] leading-snug font-medium text-[#0B7B54] dark:text-[#34D399]">
                    {launchNotice}
                  </p>
                )}

                {promptText && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowPromptPreview((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B6E64] hover:text-[#14231C] dark:text-[#98ABA0] dark:hover:text-[#EAF2ED] cursor-pointer"
                    >
                      {showPromptPreview ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {showPromptPreview
                          ? 'Masquer le prompt généré'
                          : 'Voir le prompt généré'}
                      </span>
                    </button>
                    {showPromptPreview && (
                      <pre className="mt-1.5 max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[#DCE5DF] bg-[#FAFDFB] p-2.5 text-[11px] leading-relaxed text-[#3F5247] dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#BDD0C4]">
                        {promptText}
                      </pre>
                    )}
                  </div>
                )}
              </div>

              {/* Step 2: Paste AI response */}
              <div className="space-y-2 border-t border-[#EDF2EE] pt-3.5 dark:border-[#233229]">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="meal-ai-paste-input"
                    className="text-xs font-semibold text-[#14231C] dark:text-[#EAF2ED]"
                  >
                    2. Colle la réponse de l’IA
                  </label>
                  <button
                    type="button"
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#DCE5DF] bg-[#FAFDFB] px-2.5 py-1 text-[11px] font-semibold text-[#0B7B54] transition-colors hover:bg-[#ECF8F1] dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#34D399] dark:hover:bg-[#193326] cursor-pointer"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                    Coller
                  </button>
                </div>

                <textarea
                  id="meal-ai-paste-input"
                  ref={pasteRef}
                  rows={3}
                  value={pastedResponse}
                  onChange={(e) => setPastedResponse(e.target.value)}
                  onPaste={handleResponsePaste}
                  placeholder='Colle ici la réponse de l’IA (le bloc JSON ou le détail avec calories et macros)…'
                  className="w-full resize-y rounded-xl border border-[#D4DFD8] bg-[#FAFDFB] px-3.5 py-2 text-xs text-[#14231C] placeholder:text-[#8A9B91] focus:border-[#0D9464] focus:bg-white focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED] dark:placeholder:text-[#6B7E73] dark:focus:border-[#34D399]"
                />

                <button
                  type="button"
                  onClick={() => parseResponseText(pastedResponse)}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#DCE5DF] bg-[#F7FAF8] px-3.5 py-2 text-xs font-semibold text-[#14231C] transition-colors hover:bg-[#EDF3EF] dark:border-[#2C3C32] dark:bg-[#1B2821] dark:text-[#EAF2ED] dark:hover:bg-[#223229] cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5 text-[#0D9464] dark:text-[#34D399]" aria-hidden="true" />
                  <span>Analyser le résultat collé</span>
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

              {/* Step 3: Editable Preview */}
              {draftItems && (
                <div className="rounded-xl border border-[#CFE4D8] bg-[#F7FBF9] p-3 dark:border-[#294034] dark:bg-[#111C16]">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#14231C] dark:text-[#EAF2ED]">
                      3. Aperçu modifiable
                    </h3>
                    <span className="text-[11px] font-medium text-[#0B7B54] dark:text-[#34D399]">
                      {draftItems.length} élément{draftItems.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  {reasoning && (
                    <div className="mb-3 rounded-lg border border-[#DCE6DF] bg-white px-2.5 py-2 dark:border-[#25362C] dark:bg-[#16211B]">
                      <button
                        type="button"
                        onClick={() => setShowReasoning((prev) => !prev)}
                        className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-semibold text-[#0B7B54] dark:text-[#34D399] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Brain className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Hypothèses retenues</span>
                        </span>
                        {showReasoning ? (
                          <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                      {showReasoning && (
                        <div className="mt-1.5 space-y-1 border-t border-[#EDF2EE] pt-1.5 text-[11px] leading-relaxed text-[#3F5247] dark:border-[#233229] dark:text-[#BDD0C4]">
                          {reasoning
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
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              updateItemField(item.key, 'name', e.target.value)
                            }
                            aria-label="Nom de l’aliment"
                            className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-2.5 py-1 text-xs font-semibold text-[#14231C] focus:border-[#0D9464] focus:bg-white focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED] dark:focus:border-[#34D399]"
                          />
                          {onSaveFoodToList && (
                            <button
                              type="button"
                              onClick={() => handleSaveSingleItemToFoods(item)}
                              title="Enregistrer cet élément dans Aliments"
                              aria-label={`Enregistrer ${item.name} dans la liste des aliments`}
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                                savedItemKeys[item.key]
                                  ? 'bg-[#ECF8F1] text-[#0B7B54] dark:bg-[#18382A] dark:text-[#34D399]'
                                  : 'text-[#5B6E64] hover:bg-[#ECF8F1] hover:text-[#0B7B54] dark:text-[#98ABA0] dark:hover:bg-[#18382A] dark:hover:text-[#34D399]'
                              }`}
                            >
                              {savedItemKeys[item.key] ? (
                                <Check className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          )}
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

                  {onSaveFoodToList && (
                    <div className="mt-2.5 border-t border-[#DCE6DF] pt-2.5 dark:border-[#233229]">
                      <button
                        type="button"
                        onClick={handleOpenSaveWholeMeal}
                        className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#CBE4D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#0B7B54] transition-colors hover:bg-[#ECF8F1] dark:border-[#264D3B] dark:bg-[#16211B] dark:text-[#34D399] dark:hover:bg-[#18382A] cursor-pointer"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {draftItems.length > 1
                            ? 'Enregistrer tout le repas dans Aliments'
                            : 'Enregistrer cet aliment dans Aliments'}
                        </span>
                      </button>

                      {saveMealOpen && (
                        <div className="mt-2 space-y-2 rounded-lg border border-[#DCE6DF] bg-white p-2.5 dark:border-[#25362C] dark:bg-[#16211B]">
                          <label
                            htmlFor="save-whole-meal-name"
                            className="block text-[11px] font-medium text-[#52655B] dark:text-[#98ABA0]"
                          >
                            Nom dans la liste des aliments (ramené pour 100 g + 1 portion)
                          </label>
                          <div className="flex gap-1.5">
                            <input
                              id="save-whole-meal-name"
                              type="text"
                              value={saveMealName}
                              onChange={(e) => setSaveMealName(e.target.value)}
                              placeholder="Ex : Menu Burger King"
                              className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-[#D4DFD8] bg-[#FAFDFB] px-2.5 text-xs font-medium text-[#14231C] focus:border-[#0D9464] focus:outline-none dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#EAF2ED]"
                            />
                            <button
                              type="button"
                              onClick={handleSaveWholeMealToFoods}
                              className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-lg bg-[#0D9464] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0A7A52] dark:bg-[#10B981] dark:text-[#072216] cursor-pointer"
                            >
                              Sauver
                            </button>
                          </div>
                        </div>
                      )}

                      {saveNotice && (
                        <p
                          role="status"
                          className="mt-2 text-[11px] font-semibold text-[#0B7B54] dark:text-[#34D399]"
                        >
                          {saveNotice}
                        </p>
                      )}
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
