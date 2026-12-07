export type AiProviderId =
  | 'chatgpt'
  | 'perplexity'
  | 'claude'
  | 'gemini'
  | 'share'
  | 'copy';

export interface AiProviderOption {
  id: AiProviderId;
  label: string;
  badge: string;
  description: string;
  supportsPrefillUrl: boolean;
  buildUrl?: (prompt: string) => string;
}

export const AI_PROVIDER_STORAGE_KEY = 'suivi-calories-ai-provider';

export const AI_PROVIDERS: AiProviderOption[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    badge: 'Pré-rempli',
    description: 'Ouvre ChatGPT avec le prompt déjà saisi (reste à appuyer sur Envoyer).',
    supportsPrefillUrl: true,
    buildUrl: (prompt) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`,
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    badge: 'Recherche auto',
    description: 'Lance automatiquement la recherche IA avec le prompt.',
    supportsPrefillUrl: true,
    buildUrl: (prompt) =>
      `https://www.perplexity.ai/search?q=${encodeURIComponent(prompt)}`,
  },
  {
    id: 'claude',
    label: 'Claude',
    badge: 'Pré-rempli',
    description: 'Ouvre Claude avec le prompt déjà saisi dans le champ.',
    supportsPrefillUrl: true,
    buildUrl: (prompt) => `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    badge: 'Copier + ouvrir',
    description: 'Copie le prompt et ouvre Gemini (il suffit de coller et envoyer).',
    supportsPrefillUrl: false,
    buildUrl: () => 'https://gemini.google.com/app',
  },
  {
    id: 'share',
    label: 'Appli du téléphone',
    badge: 'Menu Partager',
    description:
      'Ouvre le menu de partage Android / iOS pour choisir ton appli IA installée.',
    supportsPrefillUrl: false,
  },
  {
    id: 'copy',
    label: 'Copier uniquement',
    badge: 'Presse-papier',
    description: 'Copie simplement le prompt pour le coller où tu veux.',
    supportsPrefillUrl: false,
  },
];

const VALID_PROVIDER_IDS = new Set<AiProviderId>(AI_PROVIDERS.map((p) => p.id));

export function getSavedAiProvider(): AiProviderId {
  try {
    const saved = localStorage.getItem(AI_PROVIDER_STORAGE_KEY) as AiProviderId | null;
    if (saved && VALID_PROVIDER_IDS.has(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'chatgpt';
}

export function saveAiProvider(provider: AiProviderId): void {
  try {
    localStorage.setItem(AI_PROVIDER_STORAGE_KEY, provider);
  } catch {
    // Ignore storage errors
  }
}

export function getAiProviderMeta(id: AiProviderId): AiProviderOption {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
}

export function buildMealEstimationPrompt(mealQuery: string): string {
  const cleanQuery = mealQuery.trim();
  return [
    `Estime les valeurs nutritionnelles totales (pour les portions réelles, pas aux 100 g) de ce repas : "${cleanQuery}".`,
    `Si c'est un plat de restaurant, d'une enseigne ou une recette précise, vérifie les valeurs moyennes réalistes (cuisson, sauce, huile et alcool inclus).`,
    `Explique brièvement tes hypothèses en 2-3 points, puis termine OBLIGATOIREMENT par un bloc JSON exactement à ce format (nombres uniquement, al = grammes d'alcool pur, 0 si aucun) :`,
    '```json',
    '{"reasoning":"- Hypothèses portions/sauces...","items":[{"name":"Aliment","g":250,"k":520,"p":32,"c":45,"f":22,"al":0}]}',
    '```',
  ].join('\n');
}

export interface ParsedMealDraftItem {
  name: string;
  g: number;
  k: number;
  p: number;
  c: number;
  f: number;
  al: number;
}

export interface ParsedAiMealResult {
  reasoning: string;
  items: ParsedMealDraftItem[];
}

function sanitizePositiveNumber(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return 0;
    return Math.round(value * 10) / 10;
  }
  if (typeof value !== 'string') return 0;
  const cleaned = value
    .replace(/\u00A0/g, ' ')
    .replace(/,/g, '.')
    .replace(/[~≈<>]/g, '')
    .trim();
  const match = /-?\d+(?:\.\d+)?/.exec(cleaned);
  if (!match) return 0;
  const num = Number(match[0]);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 10) / 10;
}

function pickField(rec: Record<string, unknown>, keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(rec)) {
    lowerMap.set(k.toLowerCase().trim(), v);
  }
  for (const key of keys) {
    if (lowerMap.has(key)) return lowerMap.get(key);
  }
  return undefined;
}

function normalizeJsonItem(raw: unknown): ParsedMealDraftItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const rawName = pickField(rec, [
    'name',
    'n',
    'aliment',
    'nom',
    'item',
    'plat',
    'food',
  ]);
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || /^(?:sous[- ]?)?total$/i.test(name)) return null;

  const g = sanitizePositiveNumber(
    pickField(rec, ['g', 'grammes', 'grams', 'poids', 'weight', 'ml', 'qte'])
  );
  const p = sanitizePositiveNumber(
    pickField(rec, ['p', 'prot', 'proteines', 'protéines', 'protein', 'proteins'])
  );
  const c = sanitizePositiveNumber(
    pickField(rec, [
      'c',
      'gluc',
      'glucides',
      'carbs',
      'carbohydrates',
      'carbohydrate',
    ])
  );
  const f = sanitizePositiveNumber(
    pickField(rec, ['f', 'lip', 'lipides', 'fat', 'fats', 'gras'])
  );
  const al = sanitizePositiveNumber(
    pickField(rec, ['al', 'alcool', 'alcohol'])
  );
  const rawK = sanitizePositiveNumber(
    pickField(rec, ['k', 'kcal', 'calories', 'cal', 'energie', 'énergie'])
  );

  const k =
    rawK > 0
      ? Math.round(rawK)
      : Math.round(p * 4 + c * 4 + f * 9 + al * 7);

  if (k === 0 && p === 0 && c === 0 && f === 0 && al === 0) return null;

  return { name, g, k, p, c, f, al };
}

function cleanJsonCandidate(raw: string): string {
  return raw
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
}

function extractBalancedJsonBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    const open = ch;
    const close = ch === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (c === '\\') {
          escape = true;
        } else if (c === '"') {
          inString = false;
        }
        continue;
      }
      if (c === '"') {
        inString = true;
      } else if (c === open) {
        depth++;
      } else if (c === close) {
        depth--;
        if (depth === 0) {
          blocks.push(text.slice(i, j + 1));
          i = j;
          break;
        }
      }
    }
  }
  return blocks;
}

function extractProseOutsideJson(fullText: string, jsonSlice: string): string {
  const withoutJson = fullText
    .replace(jsonSlice, '')
    .replace(/```(?:json)?[\s\S]*?```/gi, '')
    .replace(/```/g, '')
    .trim();
  if (!withoutJson) return '';
  const lines = withoutJson
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^#{1,4}\s*$/.test(l));
  return lines.slice(0, 6).join('\n').slice(0, 650);
}

function parseJsonResponse(rawText: string): ParsedAiMealResult | null {
  const candidates: Array<{ raw: string; sourceSlice: string }> = [];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(rawText)) !== null) {
    if (match[1]) {
      candidates.push({ raw: match[1].trim(), sourceSlice: match[0] });
    }
  }

  for (const block of extractBalancedJsonBlocks(rawText)) {
    candidates.push({ raw: block, sourceSlice: block });
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(cleanJsonCandidate(candidate.raw)) as unknown;
      let rawItems: unknown[] = [];
      let reasoning = '';

      if (Array.isArray(parsed)) {
        rawItems = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const candidateArr =
          pickField(obj, ['items', 'aliments', 'foods', 'elements', 'éléments']) ??
          (Array.isArray(obj) ? obj : null);
        if (Array.isArray(candidateArr)) {
          rawItems = candidateArr;
        } else {
          const single = normalizeJsonItem(obj);
          if (single) rawItems = [obj];
        }

        const rawReason = pickField(obj, [
          'reasoning',
          'raisonnement',
          'hypotheses',
          'hypothèses',
          'assumptions',
          'explication',
        ]);
        if (Array.isArray(rawReason)) {
          reasoning = rawReason
            .map((s) => (typeof s === 'string' ? s.trim() : ''))
            .filter(Boolean)
            .join('\n');
        } else if (typeof rawReason === 'string') {
          reasoning = rawReason.trim();
        }
      }

      const items = rawItems
        .map(normalizeJsonItem)
        .filter((it): it is ParsedMealDraftItem => it !== null);

      if (items.length > 0) {
        if (!reasoning) {
          reasoning = extractProseOutsideJson(rawText, candidate.sourceSlice);
        }
        return { reasoning, items };
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function parseMarkdownTable(rawText: string): ParsedAiMealResult | null {
  const lines = rawText.split(/\r?\n/);
  const tableRows: string[][] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.includes('|')) continue;
    const cells = trimmed
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    if (cells.length >= 3) {
      tableRows.push(cells);
    }
  }

  if (tableRows.length < 2) return null;

  let headerIdx = -1;
  let colMap = { name: 0, g: -1, k: -1, p: -1, c: -1, f: -1, al: -1 };

  for (let i = 0; i < tableRows.length; i++) {
    const lower = tableRows[i].map((c) =>
      c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    );
    const hasCal = lower.some((c) => /kcal|\bcal/.test(c));
    const hasProt = lower.some((c) => /prot/.test(c));
    if (hasCal || hasProt) {
      headerIdx = i;
      lower.forEach((cell, idx) => {
        if (/aliment|nom|plat|item/.test(cell)) colMap.name = idx;
        else if (/poids|gram|quant|\bg\b|\bml\b/.test(cell)) colMap.g = idx;
        else if (/kcal|\bcal|energ/.test(cell)) colMap.k = idx;
        else if (/prot/.test(cell)) colMap.p = idx;
        else if (/gluc|carb/.test(cell)) colMap.c = idx;
        else if (/lip|fat|gras/.test(cell)) colMap.f = idx;
        else if (/alco/.test(cell)) colMap.al = idx;
      });
      break;
    }
  }

  if (headerIdx === -1 || colMap.k === -1) return null;

  const items: ParsedMealDraftItem[] = [];
  for (let i = headerIdx + 1; i < tableRows.length; i++) {
    const row = tableRows[i];
    if (row.every((c) => /^[:\-\s]+$/.test(c))) continue;
    const name = (row[colMap.name] ?? '').replace(/\*\*/g, '').trim();
    if (!name || /^(?:sous[- ]?)?total\b/i.test(name)) continue;

    const g = colMap.g >= 0 ? sanitizePositiveNumber(row[colMap.g]) : 0;
    const p = colMap.p >= 0 ? sanitizePositiveNumber(row[colMap.p]) : 0;
    const c = colMap.c >= 0 ? sanitizePositiveNumber(row[colMap.c]) : 0;
    const f = colMap.f >= 0 ? sanitizePositiveNumber(row[colMap.f]) : 0;
    const al = colMap.al >= 0 ? sanitizePositiveNumber(row[colMap.al]) : 0;
    const rawK = sanitizePositiveNumber(row[colMap.k]);
    const k =
      rawK > 0
        ? Math.round(rawK)
        : Math.round(p * 4 + c * 4 + f * 9 + al * 7);

    if (k === 0 && p === 0 && c === 0 && f === 0 && al === 0) continue;
    items.push({ name, g, k, p, c, f, al });
  }

  if (items.length === 0) return null;
  return { reasoning: '', items };
}

function parseBulletLines(rawText: string): ParsedAiMealResult | null {
  const lines = rawText.split(/\r?\n/);
  const items: ParsedMealDraftItem[] = [];

  for (const line of lines) {
    const trimmed = line.replace(/^[\s\-*•\d.)]+/, '').trim();
    if (!trimmed || /^(?:sous[- ]?)?total\b/i.test(trimmed)) continue;

    const kcalMatch = /(\d+(?:[.,]\d+)?)\s*kcal\b/i.exec(trimmed);
    if (!kcalMatch) continue;

    const namePart = trimmed.split(/[:(–—|]/)[0]?.replace(/\*\*/g, '').trim();
    if (!namePart || namePart.length < 2 || /^(?:sous[- ]?)?total\b/i.test(namePart)) {
      continue;
    }

    const gMatch = /(\d+(?:[.,]\d+)?)\s*(?:g|ml)\b(?!\s*(?:prot|gluc|lip|alc))/i.exec(trimmed);
    const pMatch = /(?:prot(?:éines?|eines?)?|\bp)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(trimmed);
    const cMatch = /(?:gluc(?:ides?)?|\bg|\bc)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(trimmed);
    const fMatch = /(?:lip(?:ides?)?|\bl|\bf)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(trimmed);
    const alMatch = /(?:alc(?:ool)?|\bal)\s*[:=]?\s*(\d+(?:[.,]\d+)?)/i.exec(trimmed);

    const k = Math.round(sanitizePositiveNumber(kcalMatch[1]));
    const g = gMatch ? sanitizePositiveNumber(gMatch[1]) : 0;
    const p = pMatch ? sanitizePositiveNumber(pMatch[1]) : 0;
    const c = cMatch ? sanitizePositiveNumber(cMatch[1]) : 0;
    const f = fMatch ? sanitizePositiveNumber(fMatch[1]) : 0;
    const al = alMatch ? sanitizePositiveNumber(alMatch[1]) : 0;

    if (k > 0) {
      items.push({ name: namePart, g, k, p, c, f, al });
    }
  }

  if (items.length === 0) return null;
  return { reasoning: '', items };
}

export function parseAiMealResponse(rawText: string): ParsedAiMealResult | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  return (
    parseJsonResponse(trimmed) ??
    parseMarkdownTable(trimmed) ??
    parseBulletLines(trimmed)
  );
}
