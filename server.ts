import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  type GenerateContentResponse,
  GoogleGenAI,
  ThinkingLevel,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface EstimatedMealItem {
  name: string;
  g: number;
  k: number;
  p: number;
  c: number;
  f: number;
  al: number;
}

interface EstimatedMealPayload {
  assumptions?: string;
  reasoning?: string;
  items: EstimatedMealItem[];
}

interface GroundingSource {
  title: string;
  uri: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY manquante côté serveur.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeNumber(value: unknown): number {
  const n =
    typeof value === 'number'
      ? value
      : Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10) / 10;
}

function extractJsonObject(rawText: string): EstimatedMealPayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    candidates.unshift(fenceMatch[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Partial<EstimatedMealPayload>;
      if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
        const cleanItems: EstimatedMealItem[] = [];
        for (const item of parsed.items) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as unknown as Record<string, unknown>;
          const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
          if (!rawName) continue;
          const p = sanitizeNumber(rec.p);
          const c = sanitizeNumber(rec.c);
          const f = sanitizeNumber(rec.f);
          const al = sanitizeNumber(rec.al);
          const g = sanitizeNumber(rec.g);
          const rawK = sanitizeNumber(rec.k);
          const k =
            rawK > 0
              ? Math.round(rawK)
              : Math.round(p * 4 + c * 4 + f * 9 + al * 7);
          cleanItems.push({
            name: rawName,
            g,
            k,
            p,
            c,
            f,
            al,
          });
        }
        if (cleanItems.length > 0) {
          const rawReasoning = (parsed as { reasoning?: unknown }).reasoning;
          const reasoning = Array.isArray(rawReasoning)
            ? rawReasoning
                .map((s) => (typeof s === 'string' ? s.trim() : ''))
                .filter(Boolean)
                .join('\n')
            : typeof rawReasoning === 'string'
              ? rawReasoning.trim()
              : undefined;
          return {
            assumptions:
              typeof parsed.assumptions === 'string'
                ? parsed.assumptions.trim()
                : undefined,
            reasoning,
            items: cleanItems,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

const SYSTEM_INSTRUCTION = [
  'Tu es un assistant nutritionnel expert pour une application française de suivi des calories.',
  'L’utilisateur décrit un repas pris à l’extérieur, un menu de restaurant/chaîne ou un plat.',
  'Utilise la recherche Google dès que le repas mentionne une enseigne, une marque, un plat précis ou pour vérifier les valeurs nutritionnelles moyennes.',
  'Décompose le repas en éléments clairs (ex: plat principal, accompagnement, sauce, dessert, boisson).',
  'Pour chaque élément, donne les valeurs TOTALES pour la portion estimée (pas aux 100g) : name (en français, concis), g (poids ou mL estimé), k (kcal), p (protéines g), c (glucides g), f (lipides g), al (grammes d’alcool pur, 0 si sans alcool ; ex: ~10-12g par verre de vin 12cL ou demi de bière 25cL).',
  'Ajoute aussi un champ "reasoning" en français expliquant clairement ton raisonnement étape par étape en 3 à 5 points courts (séparés par des retours à la ligne "- ...") : découpage du plat, grammages/portions retenus, matières grasses/sauces ou degré d’alcool estimés, et source/référence nutritionnelle utilisée.',
  'Réponds UNIQUEMENT avec un objet JSON valide (sans texte autour) de la forme :',
  '{"reasoning":"- Portion standard estimée : ...\n- Cuisson/sauce prise en compte : ...","items":[{"name":"...","g":250,"k":520,"p":32,"c":45,"f":22,"al":0}]}',
].join(' ');

const STRUCTURED_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reasoning: {
      type: Type.STRING,
      description:
        'Raisonnement détaillé étape par étape en français en 3 à 5 lignes courtes (portions retenues, cuisson/sauces, référence nutritionnelle).',
    },
    assumptions: {
      type: Type.STRING,
      description: 'Résumé court sur les portions en français.',
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          g: { type: Type.NUMBER },
          k: { type: Type.NUMBER },
          p: { type: Type.NUMBER },
          c: { type: Type.NUMBER },
          f: { type: Type.NUMBER },
          al: { type: Type.NUMBER },
        },
        required: ['name', 'g', 'k', 'p', 'c', 'f', 'al'],
      },
    },
  },
  required: ['reasoning', 'items'],
};

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw =
    err instanceof Error && err.message
      ? err.message
      : 'Erreur lors de l’estimation avec Gemini.';

  const upper = raw.toUpperCase();
  if (upper.includes('429') || upper.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Quota Gemini atteint pour le moment (429). Réessaie dans un instant ou associe une clé avec facturation activée dans Settings > Secrets.',
    };
  }
  if (
    upper.includes('403') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('GEMINI_API_KEY')
  ) {
    return {
      status: 403,
      message:
        'Clé API Gemini manquante ou invalide. Vérifie ta clé dans Settings > Secrets.',
    };
  }
  if (upper.includes('404') || upper.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: 'Modèle Gemini introuvable (404).',
    };
  }
  if (upper.includes('503') || upper.includes('UNAVAILABLE') || upper.includes('HIGH DEMAND')) {
    return {
      status: 503,
      message: 'Service Gemini temporairement très sollicité (503). Réessaie dans quelques secondes.',
    };
  }

  return { status: 500, message: raw };
}

function isRetryableFallbackError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toUpperCase() : String(err).toUpperCase();
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE')
  );
}

function extractGroundingSources(response: GenerateContentResponse): GroundingSource[] {
  const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  const sources: GroundingSource[] = [];
  const seenUris = new Set<string>();
  if (Array.isArray(rawChunks)) {
    for (const chunk of rawChunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && !seenUris.has(web.uri)) {
        seenUris.add(web.uri);
        sources.push({
          title: web.title?.trim() || web.uri,
          uri: web.uri,
        });
        if (sources.length >= 4) break;
      }
    }
  }
  return sources;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runEstimateAttempt(
  ai: GoogleGenAI,
  rawQuery: string,
  model: string,
  useSearch: boolean
): Promise<{
  payload: EstimatedMealPayload | null;
  sources: GroundingSource[];
  usedSearch: boolean;
}> {
  if (useSearch) {
    const groundedResponse = await ai.models.generateContent({
      model,
      contents: `Estime les macronutriments et calories de ce repas : "${rawQuery}"`,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = (groundedResponse.text ?? '').trim();
    let payload = extractJsonObject(rawText);
    const sources = extractGroundingSources(groundedResponse);

    if (!payload && rawText) {
      const structuredResponse = await ai.models.generateContent({
        model,
        contents: `Convertis cette estimation nutritionnelle en JSON structuré pour le repas "${rawQuery}":\n\n${rawText}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: STRUCTURED_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      payload = extractJsonObject(structuredResponse.text ?? '');
    }

    return { payload, sources, usedSearch: true };
  }

  const directResponse = await ai.models.generateContent({
    model,
    contents: `Estime les macronutriments et calories de ce repas : "${rawQuery}"`,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema: STRUCTURED_SCHEMA,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const payload = extractJsonObject(directResponse.text ?? '');
  return { payload, sources: [], usedSearch: false };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/estimate-meal', async (req, res) => {
    try {
      const rawQuery =
        typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (rawQuery.length < 2) {
        res
          .status(400)
          .json({ error: 'Décris d’abord ton repas (au moins 2 caractères).' });
        return;
      }
      if (rawQuery.length > 600) {
        res
          .status(400)
          .json({ error: 'Description trop longue (600 caractères max).' });
        return;
      }

      const ai = getGeminiClient();
      const attempts: Array<{ model: string; useSearch: boolean }> = [
        { model: 'gemini-4-hydrogen', useSearch: true },
        { model: 'gemini-3.1-flash-lite', useSearch: true },
        { model: 'gemini-4-hydrogen', useSearch: false },
        { model: 'gemini-3.1-flash-lite', useSearch: false },
      ];

      let lastErr: unknown = null;
      let result: {
        payload: EstimatedMealPayload | null;
        sources: GroundingSource[];
        usedSearch: boolean;
      } | null = null;

      for (let i = 0; i < attempts.length; i++) {
        const { model, useSearch } = attempts[i];
        try {
          const attemptRes = await runEstimateAttempt(
            ai,
            rawQuery,
            model,
            useSearch
          );
          if (attemptRes.payload && attemptRes.payload.items.length > 0) {
            result = attemptRes;
            break;
          }
        } catch (err) {
          lastErr = err;
          if (!isRetryableFallbackError(err)) {
            throw err;
          }
          if (i < attempts.length - 1) {
            const msgUpper = err instanceof Error ? err.message.toUpperCase() : '';
            await sleep(msgUpper.includes('503') ? 700 : 300);
          }
        }
      }

      if (!result || !result.payload) {
        if (lastErr) {
          const formatted = formatGeminiError(lastErr);
          console.warn('/api/estimate-meal upstream limit:', formatted.status);
          res.status(formatted.status).json({ error: formatted.message });
          return;
        }
        res.status(502).json({
          error:
            'Impossible d’extraire une estimation exploitable. Essaie avec une description un peu plus précise.',
        });
        return;
      }

      res.json({
        reasoning: result.payload.reasoning || result.payload.assumptions || '',
        assumptions: result.payload.assumptions || '',
        items: result.payload.items,
        sources: result.sources,
        usedSearch: result.usedSearch,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (formatted.status >= 500 && formatted.status !== 503) {
        console.error('Error in /api/estimate-meal:', err);
      } else {
        console.warn('/api/estimate-meal error:', formatted.status);
      }
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Suivi Calories server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
