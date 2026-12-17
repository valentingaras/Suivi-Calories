import { useEffect, useState } from 'react';
import { AlimentsView } from './components/AlimentsView';
import {
  DayDetailModal,
  EntryEditModal,
  FoodActionModal,
  FoodFormModal,
  FoodPickerModal,
  TempMealActionModal,
} from './components/Modals';
import { ParametresView } from './components/ParametresView';
import { PeseeView } from './components/PeseeView';
import { SuiviView } from './components/SuiviView';
import type { EstimatedMealDraftInput } from './components/MealAiEstimator';
import { TodayView } from './components/TodayView';
import { TopNav } from './components/TopNav';
import { OfflineIndicator } from './components/PWAInstallButton';
import type {
  AppState,
  AppTab,
  Food,
  Goals,
  LogEntry,
  MealId,
  TempMeal,
  ThemePreference,
  WeightEntry,
} from './types/nutrition';
import { readFromIndexedDB } from './utils/db';
import {
  MEALS,
  capitalizeFoodName,
  defaultMealForHour,
  loadState,
  normText,
  normalizeAppState,
  round1,
  saveState,
  todayKey,
} from './utils/nutrition';

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [activeTab, setActiveTab] = useState<AppTab>('today');
  const [currentDate, setCurrentDate] = useState<string>(() => todayKey());
  const [activeMeal, setActiveMeal] = useState<MealId>(() =>
    defaultMealForHour()
  );
  const [selectedFoodId, setSelectedFoodId] = useState<string>('');
  const [selectedTempMealId, setSelectedTempMealId] = useState<string>('');
  const [activeInputKind, setActiveInputKind] = useState<'food' | 'temp'>('food');

  // Modal states
  const [pickerOpen, setPickerOpen] = useState(false);
  const [foodFormState, setFoodFormState] = useState<{
    open: boolean;
    editing: Food | null;
    editingTempMeal?: TempMeal | null;
    initialFormTab?: 'food' | 'temp';
    autoFocusOff?: boolean;
    autoOpenScanner?: boolean;
    linkedEntry?: {
      date: string;
      entryId: string;
      grams: number;
      meal: MealId;
      returnEntry: LogEntry;
    } | null;
  }>({
    open: false,
    editing: null,
    editingTempMeal: null,
    initialFormTab: 'food',
    autoFocusOff: false,
    autoOpenScanner: false,
    linkedEntry: null,
  });
  const [actionFood, setActionFood] = useState<Food | null>(null);
  const [actionTempMeal, setActionTempMeal] = useState<TempMeal | null>(null);
  const [editingEntry, setEditingEntry] = useState<LogEntry | null>(null);
  const [detailDayKey, setDetailDayKey] = useState<string | null>(null);

  const theme: ThemePreference = state.theme ?? 'light';

  // Hydrate from IndexedDB if localStorage had no user log/weights yet
  useEffect(() => {
    let active = true;
    void readFromIndexedDB().then((idbState) => {
      if (!active || !idbState) return;
      setState((current) => {
        const currentHasUserData =
          Object.keys(current.log).length > 0 || current.weights.length > 0;
        const idbHasUserData =
          Object.keys(idbState.log).length > 0 || idbState.weights.length > 0;
        if (!currentHasUserData && idbHasUserData) {
          const normalized = normalizeAppState(idbState);
          saveState(normalized);
          return normalized;
        }
        return current;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const apply = (mode: ThemePreference) => {
      if (mode === 'dark') {
        root.classList.add('dark');
      } else if (mode === 'light') {
        root.classList.remove('dark');
      } else {
        const prefersDark = window.matchMedia(
          '(prefers-color-scheme: dark)'
        ).matches;
        root.classList.toggle('dark', prefersDark);
      }
    };

    apply(theme);

    if (theme === 'system') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => apply('system');
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
  }, [theme]);

  const updateState = (updater: (prev: AppState) => AppState) => {
    setState((prev) => {
      const next = updater(prev);
      saveState(next);
      return next;
    });
  };

  const handleSelectTab = (tab: AppTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddEntry = (
    food: Food,
    grams: number,
    meal: MealId,
    options?: { units?: number; cl?: number }
  ) => {
    const ratio = grams / 100;
    const entry: LogEntry = {
      id: `e${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      foodId: food.id,
      n: food.n,
      g: round1(grams),
      ...(options?.units && options.units > 0
        ? { u: round1(options.units) }
        : {}),
      ...(options?.cl && options.cl > 0 ? { cl: round1(options.cl) } : {}),
      k: food.k * ratio,
      p: food.p * ratio,
      c: food.c * ratio,
      f: food.f * ratio,
      al: (food.a || 0) * ratio,
      m: meal,
    };

    updateState((prev) => ({
      ...prev,
      log: {
        ...prev.log,
        [currentDate]: [...(prev.log[currentDate] || []), entry],
      },
    }));
  };

  const handleAddTempMealPortion = (
    dish: TempMeal,
    percent: number,
    meal: MealId
  ) => {
    const ratio = percent / 100;
    const entry: LogEntry = {
      id: `e${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tempMealId: dish.id,
      pct: round1(percent),
      n: dish.n,
      g: round1(dish.totalG * ratio),
      k: dish.totalK * ratio,
      p: dish.totalP * ratio,
      c: dish.totalC * ratio,
      f: dish.totalF * ratio,
      al: round1((dish.totalAl || 0) * ratio),
      m: meal,
    };

    updateState((prev) => ({
      ...prev,
      log: {
        ...prev.log,
        [currentDate]: [...(prev.log[currentDate] || []), entry],
      },
    }));
  };

  const handleAddEstimatedEntries = (
    items: EstimatedMealDraftInput[],
    meal: MealId
  ) => {
    const stamp = Date.now();
    const newEntries: LogEntry[] = items.map((item, idx) => ({
      id: `ai_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      n: capitalizeFoodName(item.n) || item.n,
      g: round1(item.g),
      k: Math.round(item.k * 10) / 10,
      p: round1(item.p),
      c: round1(item.c),
      f: round1(item.f),
      ...(item.al > 0 ? { al: round1(item.al) } : {}),
      m: meal,
    }));

    updateState((prev) => ({
      ...prev,
      log: {
        ...prev.log,
        [currentDate]: [...(prev.log[currentDate] || []), ...newEntries],
      },
    }));
  };

  const handleSaveFoodFromAi = (
    foodData: Omit<Food, 'id'>
  ): 'added' | 'updated' => {
    const cleanName = capitalizeFoodName(foodData.n);
    if (!cleanName) return 'added';
    const normKey = normText(cleanName);
    const existing = state.foods.find((f) => normText(f.n) === normKey);
    const normalizedFood: Omit<Food, 'id'> = {
      n: cleanName,
      k: Math.round(foodData.k),
      p: round1(foodData.p),
      c: round1(foodData.c),
      f: round1(foodData.f),
      ...(foodData.a && foodData.a > 0 ? { a: round1(foodData.a) } : {}),
      ...(foodData.u && foodData.u > 0 ? { u: round1(foodData.u) } : {}),
      ...(foodData.b ? { b: foodData.b } : {}),
    };

    if (existing) {
      const updatedFood: Food = { id: existing.id, ...normalizedFood };
      updateState((prev) => ({
        ...prev,
        foods: prev.foods.map((f) => (f.id === existing.id ? updatedFood : f)),
      }));
      return 'updated';
    }

    const newFood: Food = {
      id: `f${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      ...normalizedFood,
    };
    updateState((prev) => ({
      ...prev,
      foods: [...prev.foods, newFood],
    }));
    return 'added';
  };

  const handleSaveEntryToFoods = (
    dateKeyStr: string,
    entry: LogEntry
  ): 'added' | 'updated' => {
    const cleanName = capitalizeFoodName(entry.n) || entry.n.trim();
    if (!cleanName) return 'added';
    const hasWeight = entry.g > 0;
    const ratio = hasWeight ? 100 / entry.g : 1;
    const normalizedFood: Omit<Food, 'id'> = {
      n: cleanName,
      k: Math.round(entry.k * ratio),
      p: round1(entry.p * ratio),
      c: round1(entry.c * ratio),
      f: round1(entry.f * ratio),
      ...(entry.al && entry.al > 0 ? { a: round1(entry.al * ratio) } : {}),
      ...(hasWeight ? { u: round1(entry.g) } : {}),
    };

    const normKey = normText(cleanName);
    const existing = state.foods.find((f) => normText(f.n) === normKey);
    const targetFoodId =
      existing?.id ?? `f${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const status: 'added' | 'updated' = existing ? 'updated' : 'added';
    const savedFood: Food = { id: targetFoodId, ...normalizedFood };

    updateState((prev) => {
      const nextFoods = existing
        ? prev.foods.map((f) => (f.id === existing.id ? savedFood : f))
        : [...prev.foods, savedFood];
      const dayEntries = prev.log[dateKeyStr] || [];
      const nextDayEntries = dayEntries.map((x) =>
        x.id === entry.id ? { ...x, foodId: targetFoodId } : x
      );
      return {
        ...prev,
        foods: nextFoods,
        log: {
          ...prev.log,
          [dateKeyStr]: nextDayEntries,
        },
      };
    });

    setEditingEntry((prev) =>
      prev && prev.id === entry.id ? { ...prev, foodId: targetFoodId } : prev
    );

    return status;
  };

  const handleSaveTempMeal = (
    dishData: Omit<TempMeal, 'id' | 'createdAt'>,
    existingId?: string
  ) => {
    const id =
      existingId || `tm${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    updateState((prev) => {
      const list = prev.tempMeals || [];
      const existing = existingId
        ? list.find((item) => item.id === existingId)
        : undefined;
      const saved: TempMeal = {
        ...dishData,
        id,
        createdAt: existing ? existing.createdAt : new Date().toISOString(),
      };
      const nextList = existing
        ? list.map((item) => (item.id === existingId ? saved : item))
        : [saved, ...list];
      return {
        ...prev,
        tempMeals: nextList,
      };
    });
    setSelectedTempMealId(id);
    setActiveInputKind('temp');
    setFoodFormState({
      open: false,
      editing: null,
      editingTempMeal: null,
      initialFormTab: 'food',
      autoFocusOff: false,
      linkedEntry: null,
    });
  };

  const handleDeleteTempMeal = (id: string) => {
    const remaining = (state.tempMeals || []).filter((item) => item.id !== id);
    updateState((prev) => ({
      ...prev,
      tempMeals: (prev.tempMeals || []).filter((item) => item.id !== id),
    }));
    if (selectedTempMealId === id) {
      setSelectedTempMealId(remaining[0]?.id || '');
    }
    if (remaining.length === 0) {
      setActiveInputKind('food');
    }
    setActionTempMeal(null);
  };

  const handleUpdateEntry = (
    entryId: string,
    newAmount: number,
    newMeal: MealId,
    options?: { units?: number; cl?: number }
  ) => {
    updateState((prev) => {
      const dayList = prev.log[currentDate] || [];
      const updated = dayList.map((x) => {
        if (x.id !== entryId) return x;
        if (x.pct && x.pct > 0) {
          const r = newAmount / x.pct;
          return {
            ...x,
            pct: round1(newAmount),
            g: round1(x.g * r),
            k: x.k * r,
            p: x.p * r,
            c: x.c * r,
            f: x.f * r,
            al: (x.al || 0) * r,
            m: newMeal,
          };
        }
        const r = x.g > 0 ? newAmount / x.g : 0;
        const nextEntry: LogEntry = {
          ...x,
          g: round1(newAmount),
          k: x.k * r,
          p: x.p * r,
          c: x.c * r,
          f: x.f * r,
          al: (x.al || 0) * r,
          m: newMeal,
        };
        if (options?.units !== undefined) {
          if (options.units > 0) {
            nextEntry.u = round1(options.units);
          } else {
            delete nextEntry.u;
          }
        } else if (x.u && x.u > 0 && r > 0) {
          nextEntry.u = round1(x.u * r);
        }
        if (options?.cl !== undefined) {
          if (options.cl > 0) {
            nextEntry.cl = round1(options.cl);
          } else {
            delete nextEntry.cl;
          }
        } else if (x.cl && x.cl > 0 && r > 0) {
          nextEntry.cl = round1(x.cl * r);
        }
        return nextEntry;
      });
      return {
        ...prev,
        log: { ...prev.log, [currentDate]: updated },
      };
    });
    setEditingEntry(null);
  };

  const handleDeleteEntry = (entryId: string) => {
    updateState((prev) => ({
      ...prev,
      log: {
        ...prev.log,
        [currentDate]: (prev.log[currentDate] || []).filter(
          (x) => x.id !== entryId
        ),
      },
    }));
    setEditingEntry(null);
  };

  const handleEditFoodFromEntry = (
    entry: LogEntry,
    currentGrams: number,
    currentMeal: MealId
  ) => {
    const matched =
      (entry.foodId && state.foods.find((f) => f.id === entry.foodId)) ||
      state.foods.find((f) => normText(f.n) === normText(entry.n)) ||
      null;

    const factor = entry.g > 0 ? 100 / entry.g : 1;
    const prefillFood: Food = matched ?? {
      id: '',
      n: entry.n,
      k: Math.round(entry.k * factor),
      p: round1(entry.p * factor),
      c: round1(entry.c * factor),
      f: round1(entry.f * factor),
      ...(entry.al ? { a: round1(entry.al * factor) } : {}),
      ...(entry.g > 0 ? { u: round1(entry.g) } : {}),
    };

    setEditingEntry(null);
    setFoodFormState({
      open: true,
      editing: prefillFood,
      linkedEntry: {
        date: currentDate,
        entryId: entry.id,
        grams: currentGrams,
        meal: currentMeal,
        returnEntry: entry,
      },
    });
  };

  const handleSaveFood = (data: Omit<Food, 'id'>, existingId?: string) => {
    const normalizedData: Omit<Food, 'id'> = {
      n: capitalizeFoodName(data.n),
      k: data.k,
      p: data.p,
      c: data.c,
      f: data.f,
      ...(data.a && data.a > 0 ? { a: data.a } : {}),
      ...(data.u && data.u > 0 ? { u: round1(data.u) } : {}),
      ...(data.b ? { b: data.b } : {}),
    };
    const linked = foodFormState.linkedEntry;
    const savedId = existingId || `f${Date.now()}`;
    const savedFood: Food = { id: savedId, ...normalizedData };

    updateState((prev) => {
      const nextFoods = existingId
        ? prev.foods.map((f) => (f.id === existingId ? savedFood : f))
        : [...prev.foods, savedFood];

      let nextLog = prev.log;
      if (linked) {
        const dayEntries = prev.log[linked.date] || [];
        const ratio = linked.grams / 100;
        nextLog = {
          ...prev.log,
          [linked.date]: dayEntries.map((x) =>
            x.id === linked.entryId
              ? {
                  ...x,
                  foodId: savedFood.id,
                  n: savedFood.n,
                  g: linked.grams,
                  k: savedFood.k * ratio,
                  p: savedFood.p * ratio,
                  c: savedFood.c * ratio,
                  f: savedFood.f * ratio,
                  al: (savedFood.a || 0) * ratio,
                  m: linked.meal,
                }
              : x
          ),
        };
      }

      return {
        ...prev,
        foods: nextFoods,
        log: nextLog,
      };
    });

    if (!existingId && !linked) {
      setSelectedFoodId(savedId);
      setActiveInputKind('food');
    }
    setFoodFormState({
      open: false,
      editing: null,
      editingTempMeal: null,
      linkedEntry: null,
    });
  };

  const handleDeleteFood = (foodId: string) => {
    updateState((prev) => ({
      ...prev,
      foods: prev.foods.filter((f) => f.id !== foodId),
    }));
    if (selectedFoodId === foodId) {
      setSelectedFoodId('');
    }
    setActionFood(null);
  };

  const handleAddWeight = (date: string, weight: number) => {
    updateState((prev) => ({
      ...prev,
      weights: [
        ...prev.weights.filter((x) => x.d !== date),
        { d: date, w: weight },
      ],
    }));
  };

  const handleDeleteWeight = (date: string) => {
    updateState((prev) => ({
      ...prev,
      weights: prev.weights.filter((x) => x.d !== date),
    }));
  };

  const handleSaveGoals = (nextGoals: Goals) => {
    updateState((prev) => ({
      ...prev,
      goals: nextGoals,
    }));
  };

  const handleToggleMeal = (mealId: MealId, checked: boolean): string | null => {
    const nextMeals = { ...state.mealsOn, [mealId]: checked };
    if (!MEALS.some((m) => nextMeals[m.id])) {
      return 'Au moins un repas doit rester affiché.';
    }
    updateState((prev) => ({
      ...prev,
      mealsOn: nextMeals,
    }));
    return null;
  };

  const handleChangeTheme = (nextTheme: ThemePreference) => {
    updateState((prev) => ({
      ...prev,
      theme: nextTheme,
    }));
  };

  const handleImportState = (imported: AppState) => {
    const normalized = normalizeAppState(imported);
    saveState(normalized);
    setState(normalized);
  };

  const handleMergeHistory = (
    newLogDays: Array<{ dk: string; entries: LogEntry[] }>,
    newWeights: WeightEntry[]
  ) => {
    updateState((prev) => {
      const nextLog: Record<string, LogEntry[]> = { ...prev.log };
      for (const { dk, entries } of newLogDays) {
        if (entries.length === 0) continue;
        if (prev.log[dk] && prev.log[dk].length > 0) continue;
        nextLog[dk] = entries;
      }

      const existingWeightDates = new Set(prev.weights.map((w) => w.d));
      const mergedWeights = [...prev.weights];
      for (const pt of newWeights) {
        if (!existingWeightDates.has(pt.d)) {
          existingWeightDates.add(pt.d);
          mergedWeights.push(pt);
        }
      }
      mergedWeights.sort((a, b) => (a.d < b.d ? -1 : 1));

      return {
        ...prev,
        log: nextLog,
        weights: mergedWeights,
      };
    });
  };

  const handleImportCsvFoods = (importedFoods: Food[]): number => {
    let added = 0;
    updateState((prev) => {
      const existingKeys = new Set(prev.foods.map((f) => normText(f.n)));
      const nextFoods = [...prev.foods];
      for (const f of importedFoods) {
        const name = capitalizeFoodName(f.n);
        if (!name) continue;
        const key = normText(name);
        if (!existingKeys.has(key)) {
          existingKeys.add(key);
          nextFoods.push({
            id: f.id,
            n: name,
            k: f.k,
            p: f.p,
            c: f.c,
            f: f.f,
            ...(f.a && f.a > 0 ? { a: f.a } : {}),
            ...(f.u && f.u > 0 ? { u: f.u } : {}),
            ...(f.b ? { b: f.b } : {}),
          });
          added += 1;
        }
      }
      return { ...prev, foods: nextFoods };
    });
    return added;
  };

  const currentEntries = state.log[currentDate] || [];

  return (
    <div className="min-h-screen bg-[#F6F9F7] text-[#14231C] dark:bg-[#0F1713] dark:text-[#EAF2ED]">
      <TopNav activeTab={activeTab} onSelectTab={handleSelectTab} />

      <main className="mx-auto max-w-6xl px-3.5 pb-24 pt-4 sm:px-6 md:pb-12 md:pt-7">
        {activeTab === 'today' && (
          <TodayView
            currentDate={currentDate}
            onChangeDate={setCurrentDate}
            entries={currentEntries}
            allLog={state.log}
            goals={state.goals}
            foods={state.foods}
            tempMeals={state.tempMeals || []}
            mealsOn={state.mealsOn}
            activeMeal={activeMeal}
            onSelectMeal={setActiveMeal}
            selectedFoodId={selectedFoodId}
            selectedTempMealId={selectedTempMealId}
            activeInputKind={activeInputKind}
            onOpenFoodPicker={() => setPickerOpen(true)}
            onOpenNewFood={() =>
              setFoodFormState({
                open: true,
                editing: null,
                editingTempMeal: null,
                initialFormTab: 'food',
                autoFocusOff: false,
                linkedEntry: null,
              })
            }
            onAddEntry={handleAddEntry}
            onAddTempMealPortion={handleAddTempMealPortion}
            onAddEstimatedEntries={handleAddEstimatedEntries}
            onSaveFoodToList={handleSaveFoodFromAi}
            onOpenEntry={(entry) => setEditingEntry(entry)}
          />
        )}

        {activeTab === 'suivi' && (
          <SuiviView
            log={state.log}
            goals={state.goals}
            weights={state.weights}
            onOpenDay={(dk) => setDetailDayKey(dk)}
            onApplyGoalKcal={(nextKcal) =>
              handleSaveGoals({
                ...state.goals,
                k: nextKcal,
              })
            }
          />
        )}

        {activeTab === 'pesee' && (
          <PeseeView
            weights={state.weights}
            onAddWeight={handleAddWeight}
            onDeleteWeight={handleDeleteWeight}
          />
        )}

        {activeTab === 'alim' && (
          <AlimentsView
            foods={state.foods}
            tempMeals={state.tempMeals || []}
            onNewFood={() =>
              setFoodFormState({
                open: true,
                editing: null,
                editingTempMeal: null,
                initialFormTab: 'food',
                autoFocusOff: false,
                linkedEntry: null,
              })
            }
            onNewTempMeal={() =>
              setFoodFormState({
                open: true,
                editing: null,
                editingTempMeal: null,
                initialFormTab: 'temp',
                autoFocusOff: false,
                linkedEntry: null,
              })
            }
            onSearchOnline={() =>
              setFoodFormState({
                open: true,
                editing: null,
                editingTempMeal: null,
                initialFormTab: 'food',
                autoFocusOff: true,
                autoOpenScanner: false,
                linkedEntry: null,
              })
            }
            onScanBarcode={() =>
              setFoodFormState({
                open: true,
                editing: null,
                editingTempMeal: null,
                initialFormTab: 'food',
                autoFocusOff: false,
                autoOpenScanner: true,
                linkedEntry: null,
              })
            }
            onSelectFood={(food) => setActionFood(food)}
            onSelectTempMeal={(dish) => setActionTempMeal(dish)}
            onImportCsvFoods={handleImportCsvFoods}
          />
        )}

        {activeTab === 'profil' && (
          <ParametresView
            goals={state.goals}
            weights={state.weights}
            mealsOn={state.mealsOn}
            theme={theme}
            fullState={state}
            onSaveGoals={handleSaveGoals}
            onToggleMeal={handleToggleMeal}
            onChangeTheme={handleChangeTheme}
            onImportState={handleImportState}
            onMergeHistory={handleMergeHistory}
          />
        )}
      </main>

      {/* Modals */}
      <FoodPickerModal
        open={pickerOpen}
        foods={state.foods}
        tempMeals={state.tempMeals || []}
        onClose={() => setPickerOpen(false)}
        onSelect={(id) => {
          setSelectedFoodId(id);
          setActiveInputKind('food');
          setPickerOpen(false);
        }}
        onSelectTempMeal={(id) => {
          setSelectedTempMealId(id);
          setActiveInputKind('temp');
          setPickerOpen(false);
        }}
      />

      <FoodFormModal
        open={foodFormState.open}
        editingFood={foodFormState.editing}
        editingTempMeal={foodFormState.editingTempMeal}
        initialFormTab={foodFormState.initialFormTab}
        foods={state.foods}
        autoFocusOff={foodFormState.autoFocusOff}
        autoOpenScanner={foodFormState.autoOpenScanner}
        helperNotice={
          foodFormState.linkedEntry
            ? 'Les modifications mettent à jour la base d’aliments et cette saisie.'
            : undefined
        }
        onClose={() => {
          const returnEntry = foodFormState.linkedEntry?.returnEntry ?? null;
          setFoodFormState({
            open: false,
            editing: null,
            editingTempMeal: null,
            initialFormTab: 'food',
            autoFocusOff: false,
            autoOpenScanner: false,
            linkedEntry: null,
          });
          if (returnEntry) {
            setEditingEntry(returnEntry);
          }
        }}
        onSave={handleSaveFood}
        onSaveTempMeal={handleSaveTempMeal}
      />

      <FoodActionModal
        food={actionFood}
        onClose={() => setActionFood(null)}
        onEdit={(food) => {
          setActionFood(null);
          setFoodFormState({
            open: true,
            editing: food,
            editingTempMeal: null,
            initialFormTab: 'food',
            autoFocusOff: false,
            linkedEntry: null,
          });
        }}
        onDelete={handleDeleteFood}
      />

      <TempMealActionModal
        dish={actionTempMeal}
        onClose={() => setActionTempMeal(null)}
        onUseInMeals={(dish) => {
          setActionTempMeal(null);
          setSelectedTempMealId(dish.id);
          setActiveInputKind('temp');
          setActiveTab('today');
        }}
        onEdit={(dish) => {
          setActionTempMeal(null);
          setFoodFormState({
            open: true,
            editing: null,
            editingTempMeal: dish,
            initialFormTab: 'temp',
            autoFocusOff: false,
            linkedEntry: null,
          });
        }}
        onDelete={handleDeleteTempMeal}
      />

      <EntryEditModal
        entry={editingEntry}
        foods={state.foods}
        onClose={() => setEditingEntry(null)}
        onUpdate={handleUpdateEntry}
        onEditFood={handleEditFoodFromEntry}
        onSaveToFoods={(entry) => handleSaveEntryToFoods(currentDate, entry)}
        onDelete={handleDeleteEntry}
      />

      <DayDetailModal
        dateKeyStr={detailDayKey}
        entries={detailDayKey ? state.log[detailDayKey] || [] : []}
        foods={state.foods}
        onClose={() => setDetailDayKey(null)}
        onSaveEntryToFoods={handleSaveEntryToFoods}
        onJumpToDay={(dk) => {
          setDetailDayKey(null);
          setCurrentDate(dk);
          setActiveTab('today');
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
