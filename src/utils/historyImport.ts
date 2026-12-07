import { unzipSync } from 'fflate';
import type { LogEntry, MealId, WeightEntry } from '../types/nutrition';
import { capitalizeFoodName, normText, round1 } from './nutrition';

export interface ParsedHistoryData {
  formatLabel: string;
  logsByDate: Record<string, LogEntry[]>;
  weights: WeightEntry[];
  minDate: string | null;
  maxDate: string | null;
  inferredYear?: number | null;
}

export interface HistoryMergePreview {
  parsed: ParsedHistoryData;
  newLogDays: Array<{ dk: string; entries: LogEntry[] }>;
  skippedLogCount: number;
  newWeights: WeightEntry[];
  skippedWeightCount: number;
}

const FRENCH_MONTHS: Array<[string, number]> = [
  ['janvier', 1],
  ['janv', 1],
  ['jan', 1],
  ['fevrier', 2],
  ['fevr', 2],
  ['fev', 2],
  ['mars', 3],
  ['mar', 3],
  ['avril', 4],
  ['avr', 4],
  ['mai', 5],
  ['juin', 6],
  ['juillet', 7],
  ['juil', 7],
  ['aout', 8],
  ['septembre', 9],
  ['sept', 9],
  ['sep', 9],
  ['octobre', 10],
  ['oct', 10],
  ['novembre', 11],
  ['nov', 11],
  ['decembre', 12],
  ['dec', 12],
];

function resolveFrenchMonth(token: string): number | null {
  const norm = normText(token).replace(/\./g, '').trim();
  for (const [prefix, num] of FRENCH_MONTHS) {
    if (norm === prefix) return num;
  }
  return null;
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function inferYearFromRows(rows: string[][], dateCol: number): number {
  const now = new Date();
  const currentYear = now.getFullYear();

  // Check if any row contains Feb 29 without year -> pick most recent leap year <= currentYear
  for (const r of rows) {
    const raw = normText(String(r[dateCol] ?? '')).replace(/\./g, '').trim();
    if (/^29[-\s/]+fev/.test(raw)) {
      for (let y = currentYear; y >= 1990; y--) {
        if (isLeapYear(y)) return y;
      }
    }
  }

  return currentYear - 1;
}

export function normalizeDateKey(raw: unknown, fallbackYear?: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO prefix YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  let y = 0;
  let m = 0;
  let d = 0;

  if (isoMatch) {
    y = Number(isoMatch[1]);
    m = Number(isoMatch[2]);
    d = Number(isoMatch[3]);
  } else {
    // European DD/MM/YYYY or DD/MM/YY (also -, .)
    const euMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s.*)?$/.exec(
      trimmed
    );
    if (euMatch) {
      d = Number(euMatch[1]);
      m = Number(euMatch[2]);
      const rawYear = Number(euMatch[3]);
      y =
        euMatch[3].length === 2
          ? rawYear >= 70
            ? 1900 + rawYear
            : 2000 + rawYear
          : rawYear;
    } else {
      // French month text: "21-févr.", "21 févr. 2024", "1er mars"
      const frMatch =
        /^(\d{1,2})(?:er)?[-\s/]+([A-Za-zÀ-ÿ.]+)(?:[-\s/]+(\d{2}|\d{4}))?$/i.exec(
          trimmed
        );
      if (!frMatch) return null;
      const monthNum = resolveFrenchMonth(frMatch[2]);
      if (!monthNum) return null;
      d = Number(frMatch[1]);
      m = monthNum;
      if (frMatch[3]) {
        const rawYear = Number(frMatch[3]);
        y =
          frMatch[3].length === 2
            ? rawYear >= 70
              ? 1900 + rawYear
              : 2000 + rawYear
            : rawYear;
      } else {
        y = fallbackYear ?? new Date().getFullYear() - 1;
      }
    }
  }

  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }

  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseFlexibleNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/\u00a0|\s+/g, '')
    .replace(/(kcal|cal|kg|gr|g)$/i, '')
    .replace(',', '.');
  if (!cleaned || cleaned === '-') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizeMealId(raw: unknown): MealId {
  if (typeof raw !== 'string') return 'o';
  const v = normText(raw.trim());
  if (v === 'b' || v.includes('matin') || v.includes('petit') || v.includes('breakfast')) {
    return 'b';
  }
  if (v === 'l' || v.includes('midi') || v.includes('dejeuner') || v.includes('lunch')) {
    return 'l';
  }
  if (v === 'd' || v.includes('soir') || v.includes('diner') || v.includes('dinner')) {
    return 'd';
  }
  return 'o';
}

function pickField(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k];
    }
  }
  const entries = Object.entries(obj);
  for (const target of keys) {
    const nt = normText(target);
    for (const [ek, ev] of entries) {
      if (ev !== undefined && ev !== null && ev !== '' && normText(ek) === nt) {
        return ev;
      }
    }
  }
  return undefined;
}

function normalizeLogEntryFromObject(
  obj: Record<string, unknown>,
  idx: number
): LogEntry | null {
  const k = parseFlexibleNumber(
    pickField(obj, ['k', 'kcal', 'calories', 'cal', 'energie', 'energy', 'total'])
  );
  const p =
    parseFlexibleNumber(
      pickField(obj, ['p', 'prot', 'proteines', 'proteine', 'protein', 'proteins'])
    ) ?? 0;
  const c =
    parseFlexibleNumber(
      pickField(obj, ['c', 'gluc', 'glucides', 'glucide', 'carbs', 'carb', 'carbohydrates'])
    ) ?? 0;
  const f =
    parseFlexibleNumber(
      pickField(obj, ['f', 'lip', 'lipides', 'lipide', 'fat', 'fats'])
    ) ?? 0;
  const al =
    parseFlexibleNumber(
      pickField(obj, ['al', 'a', 'alc', 'alcool', 'alcohol'])
    ) ?? 0;
  const g =
    parseFlexibleNumber(
      pickField(obj, ['g', 'grams', 'grammes', 'quantite', 'qty'])
    ) ?? 0;

  const computedK = k !== null ? k : p * 4 + c * 4 + f * 9 + al * 7;
  if (!(computedK > 0) && p === 0 && c === 0 && f === 0 && al === 0) {
    return null;
  }

  const rawName = pickField(obj, ['n', 'name', 'nom', 'aliment', 'food', 'libelle', 'label']);
  const name =
    typeof rawName === 'string' && rawName.trim()
      ? capitalizeFoodName(rawName)
      : 'Historique importé';

  const u = parseFlexibleNumber(pickField(obj, ['u', 'units', 'unites']));
  const cl = parseFlexibleNumber(pickField(obj, ['cl']));
  const pct = parseFlexibleNumber(pickField(obj, ['pct', 'percent']));
  const foodIdRaw = pickField(obj, ['foodId']);
  const tempMealIdRaw = pickField(obj, ['tempMealId']);

  const entry: LogEntry = {
    id: `hist_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    n: name,
    g: round1(g),
    k: Math.round(computedK * 10) / 10,
    p: round1(p),
    c: round1(c),
    f: round1(f),
    ...(al > 0 ? { al: round1(al) } : {}),
    m: normalizeMealId(pickField(obj, ['m', 'meal', 'repas'])),
    ...(typeof foodIdRaw === 'string' && foodIdRaw ? { foodId: foodIdRaw } : {}),
    ...(typeof tempMealIdRaw === 'string' && tempMealIdRaw
      ? { tempMealId: tempMealIdRaw }
      : {}),
    ...(u && u > 0 ? { u: round1(u) } : {}),
    ...(cl && cl > 0 ? { cl: round1(cl) } : {}),
    ...(pct && pct > 0 ? { pct: round1(pct) } : {}),
  };

  return entry;
}

function finalizeParsedData(
  formatLabel: string,
  logsByDate: Record<string, LogEntry[]>,
  weightsMap: Map<string, number>,
  inferredYear: number | null = null
): ParsedHistoryData {
  const weights: WeightEntry[] = Array.from(weightsMap.entries())
    .map(([d, w]) => ({ d, w: round1(w) }))
    .sort((a, b) => (a.d < b.d ? -1 : 1));

  const allDates = [
    ...Object.keys(logsByDate).filter((dk) => logsByDate[dk].length > 0),
    ...weights.map((w) => w.d),
  ].sort();

  return {
    formatLabel,
    logsByDate,
    weights,
    minDate: allDates[0] ?? null,
    maxDate: allDates[allDates.length - 1] ?? null,
    inferredYear,
  };
}

function parseJsonHistory(rawJson: unknown): ParsedHistoryData {
  const logsByDate: Record<string, LogEntry[]> = {};
  const weightsMap = new Map<string, number>();
  let rowIdx = 0;

  const addLog = (dk: string, entry: LogEntry) => {
    if (!logsByDate[dk]) logsByDate[dk] = [];
    logsByDate[dk].push(entry);
  };

  const addWeight = (dk: string, w: number | null) => {
    if (w !== null && w >= 25 && w <= 300) {
      weightsMap.set(dk, w);
    }
  };

  if (Array.isArray(rawJson)) {
    for (const item of rawJson) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const dk = normalizeDateKey(pickField(obj, ['d', 'dk', 'date', 'jour', 'day']));
      if (!dk) continue;

      const w = parseFlexibleNumber(
        pickField(obj, ['w', 'weight', 'poids', 'pesee', 'kg'])
      );
      addWeight(dk, w);

      const entry = normalizeLogEntryFromObject(obj, rowIdx++);
      if (entry) addLog(dk, entry);
    }
    return finalizeParsedData('Tableau JSON', logsByDate, weightsMap);
  }

  if (rawJson && typeof rawJson === 'object') {
    const root = rawJson as Record<string, unknown>;

    const rawLog = pickField(root, [
      'log',
      'logs',
      'historique',
      'days',
      'entries',
      'meals',
    ]);
    if (Array.isArray(rawLog)) {
      for (const item of rawLog) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const dk = normalizeDateKey(pickField(obj, ['d', 'dk', 'date', 'jour', 'day']));
        if (!dk) continue;
        const entry = normalizeLogEntryFromObject(obj, rowIdx++);
        if (entry) addLog(dk, entry);
      }
    } else if (rawLog && typeof rawLog === 'object') {
      for (const [rawKey, val] of Object.entries(rawLog as Record<string, unknown>)) {
        const dk = normalizeDateKey(rawKey);
        if (!dk) continue;
        if (Array.isArray(val)) {
          for (const item of val) {
            if (!item || typeof item !== 'object') continue;
            const entry = normalizeLogEntryFromObject(
              item as Record<string, unknown>,
              rowIdx++
            );
            if (entry) addLog(dk, entry);
          }
        } else if (val && typeof val === 'object') {
          const obj = val as Record<string, unknown>;
          const w = parseFlexibleNumber(
            pickField(obj, ['w', 'weight', 'poids', 'kg'])
          );
          addWeight(dk, w);
          const entry = normalizeLogEntryFromObject(obj, rowIdx++);
          if (entry) addLog(dk, entry);
        } else {
          const kOnly = parseFlexibleNumber(val);
          if (kOnly !== null && kOnly > 0) {
            addLog(dk, {
              id: `hist_${Date.now()}_${rowIdx++}`,
              n: 'Historique importé',
              g: 0,
              k: Math.round(kOnly),
              p: 0,
              c: 0,
              f: 0,
              m: 'o',
            });
          }
        }
      }
    }

    const rawWeights = pickField(root, [
      'weights',
      'weight',
      'pesees',
      'pesées',
      'poids',
    ]);
    if (Array.isArray(rawWeights)) {
      for (const item of rawWeights) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const dk = normalizeDateKey(pickField(obj, ['d', 'dk', 'date', 'jour', 'day']));
        if (!dk) continue;
        const w = parseFlexibleNumber(
          pickField(obj, ['w', 'weight', 'poids', 'pesee', 'kg', 'value', 'valeur'])
        );
        addWeight(dk, w);
      }
    } else if (rawWeights && typeof rawWeights === 'object') {
      for (const [rawKey, val] of Object.entries(rawWeights as Record<string, unknown>)) {
        const dk = normalizeDateKey(rawKey);
        if (!dk) continue;
        const w = parseFlexibleNumber(val);
        addWeight(dk, w);
      }
    }

    return finalizeParsedData('Sauvegarde JSON', logsByDate, weightsMap);
  }

  return finalizeParsedData('JSON', logsByDate, weightsMap);
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const res: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      res.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  res.push(cur.trim());
  return res;
}

function detectDelimiter(headerLine: string): string {
  const counts = [
    { d: '\t', n: (headerLine.match(/\t/g) || []).length },
    { d: ';', n: (headerLine.match(/;/g) || []).length },
    { d: ',', n: (headerLine.match(/,/g) || []).length },
  ].sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ';';
}

interface DetectedColumns {
  headerRowIdx: number;
  dateCol: number;
  kcalCol: number;
  protCol: number;
  carbCol: number;
  fatCol: number;
  alcCol: number;
  weightCol: number;
  nameCol: number;
  gramsCol: number;
  mealCol: number;
  breakfastCol: number;
  lunchCol: number;
  dinnerCol: number;
  otherCol: number;
}

function matchHeaderCol(
  headers: string[],
  aliases: string[],
  excluded: Set<number>
): number {
  const exactIdx = headers.findIndex(
    (h, idx) =>
      !excluded.has(idx) &&
      aliases.some(
        (a) =>
          h === a ||
          h.startsWith(`${a} `) ||
          h.startsWith(`${a}(`) ||
          h.startsWith(`${a}_`) ||
          h.startsWith(`${a}:`) ||
          h.startsWith(`${a}/`)
      )
  );
  if (exactIdx !== -1) return exactIdx;

  return headers.findIndex(
    (h, idx) =>
      !excluded.has(idx) &&
      aliases.some((a) => a.length >= 4 && h.includes(a))
  );
}

function detectColumnsInRows(rows: string[][]): DetectedColumns | null {
  let best: DetectedColumns | null = null;
  let bestScore = -1;

  const limit = Math.min(rows.length, 15);
  for (let r = 0; r < limit; r++) {
    const headers = rows[r].map((h) =>
      normText(h.replace(/^["']|["']$/g, '').trim())
    );
    const used = new Set<number>();

    const dateCol = matchHeaderCol(headers, ['date', 'jour', 'day', 'dt', 'd'], used);
    if (dateCol === -1) continue;
    used.add(dateCol);

    const breakfastCol = matchHeaderCol(
      headers,
      ['petit-dejeuner', 'petit dejeuner', 'petit dej', 'matin', 'breakfast'],
      used
    );
    if (breakfastCol !== -1) used.add(breakfastCol);

    const lunchCol = matchHeaderCol(
      headers,
      ['dejeuner', 'dej', 'midi', 'lunch'],
      used
    );
    if (lunchCol !== -1) used.add(lunchCol);

    const dinnerCol = matchHeaderCol(
      headers,
      ['diner', 'soir', 'dinner'],
      used
    );
    if (dinnerCol !== -1) used.add(dinnerCol);

    const otherCol = matchHeaderCol(
      headers,
      ['autre', 'autres', 'collation', 'snacks', 'snack'],
      used
    );
    if (otherCol !== -1) used.add(otherCol);

    const kcalCol = matchHeaderCol(
      headers,
      [
        'total',
        'total kcal',
        'kcal',
        'calories',
        'calorie',
        'calorique',
        'cal',
        'energie',
        'energy',
        'apport',
        'k',
      ],
      used
    );
    if (kcalCol !== -1) used.add(kcalCol);

    const protCol = matchHeaderCol(
      headers,
      ['prot', 'proteines', 'proteine', 'protein', 'proteins', 'p'],
      used
    );
    if (protCol !== -1) used.add(protCol);

    const carbCol = matchHeaderCol(
      headers,
      ['gluc', 'glucides', 'glucide', 'carbs', 'carb', 'carbohydrates', 'c'],
      used
    );
    if (carbCol !== -1) used.add(carbCol);

    const fatCol = matchHeaderCol(
      headers,
      ['lip', 'lipides', 'lipide', 'fat', 'fats', 'matieres grasses', 'f'],
      used
    );
    if (fatCol !== -1) used.add(fatCol);

    const alcCol = matchHeaderCol(
      headers,
      ['alc', 'alcool', 'alcohol', 'al'],
      used
    );
    if (alcCol !== -1) used.add(alcCol);

    const weightCol = matchHeaderCol(
      headers,
      ['poids', 'pesee', 'pesees', 'weight', 'kg', 'masse', 'w'],
      used
    );
    if (weightCol !== -1) used.add(weightCol);

    const nameCol = matchHeaderCol(
      headers,
      ['aliment', 'nom', 'name', 'food', 'libelle', 'plat'],
      used
    );
    if (nameCol !== -1) used.add(nameCol);

    const gramsCol = matchHeaderCol(
      headers,
      ['grammes', 'gramme', 'grams', 'quantite', 'qty'],
      used
    );
    if (gramsCol !== -1) used.add(gramsCol);

    const mealCol = matchHeaderCol(headers, ['repas', 'meal'], used);

    const score = [
      kcalCol,
      protCol,
      carbCol,
      fatCol,
      alcCol,
      weightCol,
      nameCol,
      gramsCol,
      mealCol,
      breakfastCol,
      lunchCol,
      dinnerCol,
      otherCol,
    ].filter((idx) => idx !== -1).length;

    const hasMealSplit =
      breakfastCol !== -1 || lunchCol !== -1 || dinnerCol !== -1 || otherCol !== -1;

    if (
      score > bestScore &&
      (kcalCol !== -1 || weightCol !== -1 || protCol !== -1 || hasMealSplit)
    ) {
      bestScore = score;
      best = {
        headerRowIdx: r,
        dateCol,
        kcalCol,
        protCol,
        carbCol,
        fatCol,
        alcCol,
        weightCol,
        nameCol,
        gramsCol,
        mealCol,
        breakfastCol,
        lunchCol,
        dinnerCol,
        otherCol,
      };
    }
  }

  return best;
}

function parseTabularSheets(
  sheets: string[][][],
  formatLabel: string
): ParsedHistoryData {
  const logsByDate: Record<string, LogEntry[]> = {};
  const weightsMap = new Map<string, number>();
  let globalRowIdx = 0;
  let inferredYearUsed: number | null = null;

  for (const rows of sheets) {
    if (rows.length < 2) continue;
    const colsMeta = detectColumnsInRows(rows);
    if (!colsMeta) continue;

    const sheetFallbackYear = inferYearFromRows(
      rows.slice(colsMeta.headerRowIdx + 1),
      colsMeta.dateCol
    );

    const hasMealColumns =
      colsMeta.breakfastCol !== -1 ||
      colsMeta.lunchCol !== -1 ||
      colsMeta.dinnerCol !== -1 ||
      colsMeta.otherCol !== -1;

    for (let i = colsMeta.headerRowIdx + 1; i < rows.length; i++) {
      const cols = rows[i];
      const rawDate = cols[colsMeta.dateCol];
      const dk = normalizeDateKey(rawDate, sheetFallbackYear);
      if (!dk) continue;

      // Track if fallback year was needed (raw string lacked explicit 4-digit or 2-digit year)
      if (
        typeof rawDate === 'string' &&
        !/\d{4}/.test(rawDate) &&
        !/\d{1,2}[-/.]\d{1,2}[-/.]\d{2}/.test(rawDate)
      ) {
        inferredYearUsed = sheetFallbackYear;
      }

      if (colsMeta.weightCol !== -1) {
        const w = parseFlexibleNumber(cols[colsMeta.weightCol]);
        if (w !== null && w >= 25 && w <= 300) {
          weightsMap.set(dk, w);
        }
      }

      const pVal =
        colsMeta.protCol !== -1 ? parseFlexibleNumber(cols[colsMeta.protCol]) ?? 0 : 0;
      const cVal =
        colsMeta.carbCol !== -1 ? parseFlexibleNumber(cols[colsMeta.carbCol]) ?? 0 : 0;
      const fVal =
        colsMeta.fatCol !== -1 ? parseFlexibleNumber(cols[colsMeta.fatCol]) ?? 0 : 0;
      const alVal =
        colsMeta.alcCol !== -1 ? parseFlexibleNumber(cols[colsMeta.alcCol]) ?? 0 : 0;

      if (hasMealColumns) {
        const mealParts: Array<{ m: MealId; label: string; k: number }> = [];
        const candidates: Array<{ col: number; m: MealId; label: string }> = [
          { col: colsMeta.breakfastCol, m: 'b', label: 'Petit-déjeuner (importé)' },
          { col: colsMeta.lunchCol, m: 'l', label: 'Déjeuner (importé)' },
          { col: colsMeta.dinnerCol, m: 'd', label: 'Dîner (importé)' },
          { col: colsMeta.otherCol, m: 'o', label: 'Autre (importé)' },
        ];
        for (const cand of candidates) {
          if (cand.col === -1) continue;
          const v = parseFlexibleNumber(cols[cand.col]);
          if (v !== null && v > 0) {
            mealParts.push({ m: cand.m, label: cand.label, k: Math.round(v * 10) / 10 });
          }
        }

        if (mealParts.length > 0) {
          if (!logsByDate[dk]) logsByDate[dk] = [];
          const sumMealK = mealParts.reduce((s, part) => s + part.k, 0);
          let remP = round1(pVal);
          let remC = round1(cVal);
          let remF = round1(fVal);
          let remAl = round1(alVal);

          mealParts.forEach((part, idx) => {
            const isLast = idx === mealParts.length - 1;
            const ratio = sumMealK > 0 ? part.k / sumMealK : 0;
            const partP = isLast ? round1(remP) : round1(pVal * ratio);
            const partC = isLast ? round1(remC) : round1(cVal * ratio);
            const partF = isLast ? round1(remF) : round1(fVal * ratio);
            const partAl = isLast ? round1(remAl) : round1(alVal * ratio);
            remP = Math.max(0, remP - partP);
            remC = Math.max(0, remC - partC);
            remF = Math.max(0, remF - partF);
            remAl = Math.max(0, remAl - partAl);

            logsByDate[dk].push({
              id: `tab_${Date.now()}_${globalRowIdx++}`,
              n: part.label,
              g: 0,
              k: part.k,
              p: partP,
              c: partC,
              f: partF,
              ...(partAl > 0 ? { al: partAl } : {}),
              m: part.m,
            });
          });
          continue;
        }
      }

      const kVal =
        colsMeta.kcalCol !== -1 ? parseFlexibleNumber(cols[colsMeta.kcalCol]) : null;
      const gVal =
        colsMeta.gramsCol !== -1 ? parseFlexibleNumber(cols[colsMeta.gramsCol]) ?? 0 : 0;

      const computedK =
        kVal !== null ? kVal : pVal * 4 + cVal * 4 + fVal * 9 + alVal * 7;

      if (computedK > 0 || pVal > 0 || cVal > 0 || fVal > 0 || alVal > 0) {
        if (!logsByDate[dk]) logsByDate[dk] = [];
        const rawName = colsMeta.nameCol !== -1 ? cols[colsMeta.nameCol] : '';
        logsByDate[dk].push({
          id: `tab_${Date.now()}_${globalRowIdx++}`,
          n: rawName ? capitalizeFoodName(rawName) : 'Historique importé',
          g: round1(gVal),
          k: Math.round(computedK * 10) / 10,
          p: round1(pVal),
          c: round1(cVal),
          f: round1(fVal),
          ...(alVal > 0 ? { al: round1(alVal) } : {}),
          m: colsMeta.mealCol !== -1 ? normalizeMealId(cols[colsMeta.mealCol]) : 'o',
        });
      }
    }
  }

  return finalizeParsedData(formatLabel, logsByDate, weightsMap, inferredYearUsed);
}

function parseDelimitedHistory(text: string): ParsedHistoryData {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return finalizeParsedData('Tableau CSV', {}, new Map());
  }

  const delimiter = detectDelimiter(lines[0]);
  const rows = lines.map((line) => splitDelimitedLine(line, delimiter));
  const label = delimiter === '\t' ? 'Tableau copié / TSV' : 'Tableau CSV';
  return parseTabularSheets([rows], label);
}

function getOdsAttr(el: Element, localName: string): string | null {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    if (attr.localName === localName || attr.name.endsWith(`:${localName}`)) {
      return attr.value;
    }
  }
  return null;
}

function extractOdsCellText(cell: Element): string {
  const valueType = getOdsAttr(cell, 'value-type');
  if (valueType === 'date') {
    const dv = getOdsAttr(cell, 'date-value');
    if (dv) return dv;
  }
  const textContent = (cell.textContent ?? '').trim();
  const numVal = getOdsAttr(cell, 'value');
  if (
    numVal !== null &&
    numVal !== '' &&
    (valueType === 'float' || valueType === 'percentage' || valueType === 'currency')
  ) {
    return numVal;
  }
  return textContent || numVal || '';
}

function parseOdsArrayBuffer(buffer: ArrayBuffer): ParsedHistoryData {
  const entries = unzipSync(new Uint8Array(buffer));
  const contentKey = Object.keys(entries).find(
    (k) => k.toLowerCase() === 'content.xml'
  );
  if (!contentKey) {
    return finalizeParsedData('Tableur ODS', {}, new Map());
  }

  const xmlText = new TextDecoder('utf-8').decode(entries[contentKey]);
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const tables = Array.from(doc.getElementsByTagNameNS('*', 'table'));

  const sheets: string[][][] = [];
  for (const table of tables) {
    const sheetRows: string[][] = [];
    const rowEls = Array.from(table.getElementsByTagNameNS('*', 'table-row'));
    for (const rowEl of rowEls) {
      const rowRepeat = Number(getOdsAttr(rowEl, 'number-rows-repeated') || '1');
      const cells: string[] = [];
      for (const child of Array.from(rowEl.children)) {
        if (
          child.localName !== 'table-cell' &&
          child.localName !== 'covered-table-cell'
        ) {
          continue;
        }
        const cellVal =
          child.localName === 'table-cell' ? extractOdsCellText(child) : '';
        const colRepeat = Number(
          getOdsAttr(child, 'number-columns-repeated') || '1'
        );
        if (!cellVal && colRepeat > 25) {
          continue;
        }
        const cappedColRepeat = Math.min(colRepeat, 30);
        for (let c = 0; c < cappedColRepeat; c++) {
          cells.push(cellVal);
        }
      }

      const hasAnyValue = cells.some((v) => v !== '');
      if (!hasAnyValue) {
        if (rowRepeat <= 5 && sheetRows.length > 0) {
          for (let r = 0; r < rowRepeat; r++) sheetRows.push([]);
        }
        continue;
      }

      const cappedRowRepeat = Math.min(rowRepeat, 50);
      for (let r = 0; r < cappedRowRepeat; r++) {
        sheetRows.push(cells);
      }
    }

    if (sheetRows.length > 0) {
      sheets.push(sheetRows);
    }
  }

  return parseTabularSheets(sheets, 'Tableur ODS');
}

export function parseHistoryFile(text: string): ParsedHistoryData {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      formatLabel: 'Vide',
      logsByDate: {},
      weights: [],
      minDate: null,
      maxDate: null,
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed) as unknown;
      return parseJsonHistory(json);
    } catch {
      // Fall through if not valid JSON
    }
  }

  return parseDelimitedHistory(trimmed);
}

export async function parseHistoryBlob(file: File): Promise<ParsedHistoryData> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isZipHeader =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (file.name.toLowerCase().endsWith('.ods') || isZipHeader) {
    return parseOdsArrayBuffer(buffer);
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return parseHistoryFile(text);
}

export function remapParsedHistoryYear(
  parsed: ParsedHistoryData,
  fromYear: number,
  toYear: number
): ParsedHistoryData {
  if (fromYear === toYear) return parsed;
  const fromPrefix = `${fromYear}-`;
  const toPrefix = `${toYear}-`;

  const logsByDate: Record<string, LogEntry[]> = {};
  for (const [dk, entries] of Object.entries(parsed.logsByDate)) {
    const nextDk = dk.startsWith(fromPrefix) ? `${toPrefix}${dk.slice(5)}` : dk;
    logsByDate[nextDk] = entries;
  }

  const weightsMap = new Map<string, number>();
  for (const pt of parsed.weights) {
    const nextD = pt.d.startsWith(fromPrefix)
      ? `${toPrefix}${pt.d.slice(5)}`
      : pt.d;
    weightsMap.set(nextD, pt.w);
  }

  return finalizeParsedData(parsed.formatLabel, logsByDate, weightsMap, toYear);
}

export function buildHistoryMergePreview(
  parsed: ParsedHistoryData,
  currentLog: Record<string, LogEntry[]>,
  currentWeights: WeightEntry[]
): HistoryMergePreview {
  const newLogDays: Array<{ dk: string; entries: LogEntry[] }> = [];
  let skippedLogCount = 0;

  for (const dk of Object.keys(parsed.logsByDate).sort()) {
    const entries = parsed.logsByDate[dk];
    if (!entries || entries.length === 0) continue;
    if (currentLog[dk] && currentLog[dk].length > 0) {
      skippedLogCount += 1;
    } else {
      newLogDays.push({ dk, entries });
    }
  }

  const existingWeightDates = new Set(currentWeights.map((w) => w.d));
  const newWeights: WeightEntry[] = [];
  let skippedWeightCount = 0;

  for (const pt of parsed.weights) {
    if (existingWeightDates.has(pt.d)) {
      skippedWeightCount += 1;
    } else {
      newWeights.push(pt);
    }
  }

  return {
    parsed,
    newLogDays,
    skippedLogCount,
    newWeights,
    skippedWeightCount,
  };
}
