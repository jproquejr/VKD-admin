import React, { useState, useEffect } from 'react';
import { Settings, Package, ShoppingCart, BookOpen, Ban, Save, ArrowUp, ArrowDown, Edit2, Trash2, AlertTriangle, Layers, TrendingUp, Clock, X } from 'lucide-react';
import { doc, setDoc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { cleanPayload } from '../utils/formatters';

const SystemSetup = () => {
  const { 
    ingredientCategories, recipeCategories, comboCategories, wasteReasons, 
    purchasingUnits, baseUnits, customConversions, 
    ingredients, recipes, finishedGoods, comboMeals, finances 
  } = useInventory();

  const [newSetupItems, setNewSetupItems] = useState({ ingredient: '', recipe: '', comboCategory: '', waste: '', purchasingUnit: '', baseUnit: '', convName: '', convTarget: '', convFactor: '' });
  const [editingSetup, setEditingSetup] = useState({ type: null, originalValue: '', currentValue: '' });
  
  const [resetTarget, setResetTarget] = useState(null);
  const [resetCodeInput, setResetCodeInput] = useState('');
  const [resetErrorMsg, setResetErrorMsg] = useState('');

  // Dashboard Margin & Expiry Threshold States
  const [marginInput, setMarginInput] = useState(finances?.marginThreshold || 50);
  const [supplyExpiryInput, setSupplyExpiryInput] = useState(finances?.supplyExpiryThreshold !== undefined ? finances.supplyExpiryThreshold : 5);
  const [mealExpiryInput, setMealExpiryInput] = useState(finances?.mealExpiryThreshold !== undefined ? finances.mealExpiryThreshold : 1);
  
  // NEW: Custom Category Thresholds State
  const [customExpiryThresholds, setCustomExpiryThresholds] = useState(finances?.customExpiryThresholds || []);
  const [newCustomCat, setNewCustomCat] = useState('');
  const [newCustomDays, setNewCustomDays] = useState('');

  // Keep inputs synced if loaded from Firebase
  useEffect(() => {
    if (finances?.marginThreshold !== undefined) setMarginInput(finances.marginThreshold);
    if (finances?.supplyExpiryThreshold !== undefined) setSupplyExpiryInput(finances.supplyExpiryThreshold);
    if (finances?.mealExpiryThreshold !== undefined) setMealExpiryInput(finances.mealExpiryThreshold);
    if (finances?.customExpiryThresholds !== undefined) setCustomExpiryThresholds(finances.customExpiryThresholds);
  }, [finances]);

  // --- SAVE DASHBOARD MARGIN ---
  const handleSaveMargin = async (e) => {
    e.preventDefault();
    try {
      await setDoc(doc(db, 'settings', 'finances'), cleanPayload({ marginThreshold: parseFloat(marginInput) }), { merge: true });
      alert("Profit Margin Threshold successfully updated!");
    } catch (error) {
      console.error("Error saving margin threshold:", error);
    }
  };

  // --- CUSTOM EXPIRY LOGIC ---
  const handleAddCustomThreshold = () => {
    if (!newCustomCat || !newCustomDays) return;
    
    const existing = customExpiryThresholds.find(c => c.category === newCustomCat);
    let updated;
    
    if (existing) {
        updated = customExpiryThresholds.map(c => c.category === newCustomCat ? { ...c, days: parseInt(newCustomDays) } : c);
    } else {
        updated = [...customExpiryThresholds, { category: newCustomCat, days: parseInt(newCustomDays) }];
    }
    
    setCustomExpiryThresholds(updated);
    setNewCustomCat('');
    setNewCustomDays('');
  };

  const handleRemoveCustomThreshold = (categoryToRemove) => {
      setCustomExpiryThresholds(customExpiryThresholds.filter(c => c.category !== categoryToRemove));
  };

  // --- SAVE EXPIRY THRESHOLDS ---
  const handleSaveExpiryThresholds = async (e) => {
    e.preventDefault();
    try {
      await setDoc(doc(db, 'settings', 'finances'), cleanPayload({ 
          supplyExpiryThreshold: parseInt(supplyExpiryInput),
          mealExpiryThreshold: parseInt(mealExpiryInput),
          customExpiryThresholds: customExpiryThresholds
      }), { merge: true });
      alert("Expiry Alert Thresholds successfully updated!");
    } catch (error) {
      console.error("Error saving expiry thresholds:", error);
    }
  };

  const handleAddSetupItem = async (type, e) => {
    e.preventDefault();
    let newSettings = { ingredientCategories, recipeCategories, comboCategories, wasteReasons, purchasingUnits, baseUnits, customConversions };

    if (type === 'ingredient' && newSetupItems.ingredient && !ingredientCategories.includes(newSetupItems.ingredient)) {
      newSettings.ingredientCategories = [...ingredientCategories, newSetupItems.ingredient];
    } else if (type === 'recipe' && newSetupItems.recipe && !recipeCategories.includes(newSetupItems.recipe)) {
      newSettings.recipeCategories = [...recipeCategories, newSetupItems.recipe];
    } else if (type === 'comboCategory' && newSetupItems.comboCategory && !comboCategories.includes(newSetupItems.comboCategory)) {
      newSettings.comboCategories = [...comboCategories, newSetupItems.comboCategory];
    } else if (type === 'waste' && newSetupItems.waste && !wasteReasons.includes(newSetupItems.waste)) {
      newSettings.wasteReasons = [...wasteReasons, newSetupItems.waste];
    } else if (type === 'purchasingUnit' && newSetupItems.purchasingUnit && !purchasingUnits.includes(newSetupItems.purchasingUnit)) {
      newSettings.purchasingUnits = [...purchasingUnits, newSetupItems.purchasingUnit];
    } else if (type === 'baseUnit' && newSetupItems.baseUnit && !baseUnits.includes(newSetupItems.baseUnit)) {
      newSettings.baseUnits = [...baseUnits, newSetupItems.baseUnit];
    } else if (type === 'customConversion' && newSetupItems.convName && newSetupItems.convFactor) {
      newSettings.customConversions = [...customConversions, {
        name: newSetupItems.convName,
        factor: parseFloat(newSetupItems.convFactor) || 1,
        baseUnit: newSetupItems.convTarget || baseUnits[0]
      }];
    } else {
      return;
    }

    try {
      await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
      setNewSetupItems({ ingredient: '', recipe: '', comboCategory: '', waste: '', purchasingUnit: '', baseUnit: '', convName: '', convTarget: '', convFactor: '' });
    } catch (error) {
      console.error("Error adding setup item:", error);
    }
  };

  const handleRemoveSetupItem = async (type, itemToRemove) => {
    let newSettings = { ingredientCategories, recipeCategories, comboCategories, wasteReasons, purchasingUnits, baseUnits, customConversions };

    if (type === 'ingredient') newSettings.ingredientCategories = ingredientCategories.filter(i => i !== itemToRemove);
    else if (type === 'recipe') newSettings.recipeCategories = recipeCategories.filter(i => i !== itemToRemove);
    else if (type === 'comboCategory') newSettings.comboCategories = comboCategories.filter(i => i !== itemToRemove);
    else if (type === 'waste') newSettings.wasteReasons = wasteReasons.filter(i => i !== itemToRemove);
    else if (type === 'purchasingUnit') newSettings.purchasingUnits = purchasingUnits.filter(i => i !== itemToRemove);
    else if (type === 'baseUnit') newSettings.baseUnits = baseUnits.filter(i => i !== itemToRemove);
    else if (type === 'customConversion') newSettings.customConversions = customConversions.filter(i => i.name !== itemToRemove.name);

    try { await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true }); } 
    catch (error) { console.error("Error removing setup item:", error); }
  };

  const handleReorderSetupItem = async (type, index, direction) => {
    let currentArray = [];
    if (type === 'ingredient') currentArray = [...ingredientCategories];
    if (type === 'recipe') currentArray = [...recipeCategories];
    if (type === 'comboCategory') currentArray = [...comboCategories];
    if (type === 'waste') currentArray = [...wasteReasons];
    if (type === 'purchasingUnit') currentArray = [...purchasingUnits];
    if (type === 'baseUnit') currentArray = [...baseUnits];
    if (type === 'customConversion') currentArray = [...customConversions];

    if (direction === 'up' && index > 0) {
      const temp = currentArray[index - 1];
      currentArray[index - 1] = currentArray[index];
      currentArray[index] = temp;
    } else if (direction === 'down' && index < currentArray.length - 1) {
      const temp = currentArray[index + 1];
      currentArray[index + 1] = currentArray[index];
      currentArray[index] = temp;
    } else {
      return;
    }

    let newSettings = { ingredientCategories, recipeCategories, comboCategories, wasteReasons, purchasingUnits, baseUnits, customConversions };
    if (type === 'ingredient') newSettings.ingredientCategories = currentArray;
    if (type === 'recipe') newSettings.recipeCategories = currentArray;
    if (type === 'comboCategory') newSettings.comboCategories = currentArray;
    if (type === 'waste') newSettings.wasteReasons = currentArray;
    if (type === 'purchasingUnit') newSettings.purchasingUnits = currentArray;
    if (type === 'baseUnit') newSettings.baseUnits = currentArray;
    if (type === 'customConversion') newSettings.customConversions = currentArray;

    try { await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true }); } 
    catch (error) { console.error("Error reordering setup item:", error); }
  };

  const saveSetupEdit = async () => {
    const { type, originalValue, currentValue } = editingSetup;
    const trimmedValue = currentValue.trim();
    if (!trimmedValue || trimmedValue === originalValue) {
      setEditingSetup({ type: null, originalValue: '', currentValue: '' });
      return;
    }

    let newSettings = { ingredientCategories, recipeCategories, comboCategories, wasteReasons, purchasingUnits, baseUnits };

    try {
      if (type === 'ingredient' && !ingredientCategories.includes(trimmedValue)) {
        newSettings.ingredientCategories = ingredientCategories.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        for (const i of ingredients) if (i.category === originalValue) await updateDoc(doc(db, 'ingredients', i.id), cleanPayload({ category: trimmedValue }));
        
      } else if (type === 'recipe' && !recipeCategories.includes(trimmedValue)) {
        newSettings.recipeCategories = recipeCategories.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        for (const r of recipes) if (r.category === originalValue) await updateDoc(doc(db, 'recipes', r.id), cleanPayload({ category: trimmedValue }));
        for (const fg of finishedGoods) if (fg.category === originalValue) await updateDoc(doc(db, 'finishedGoods', fg.id), cleanPayload({ category: trimmedValue }));
        
      } else if (type === 'comboCategory' && !comboCategories.includes(trimmedValue)) {
        newSettings.comboCategories = comboCategories.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        for (const c of comboMeals) if (c.category === originalValue) await updateDoc(doc(db, 'comboMeals', c.id), cleanPayload({ category: trimmedValue }));
        
      } else if (type === 'waste' && !wasteReasons.includes(trimmedValue)) {
        newSettings.wasteReasons = wasteReasons.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        
      } else if (type === 'purchasingUnit' && !purchasingUnits.includes(trimmedValue)) {
        newSettings.purchasingUnits = purchasingUnits.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        for (const i of ingredients) if (i.purchasingUnit === originalValue) await updateDoc(doc(db, 'ingredients', i.id), cleanPayload({ purchasingUnit: trimmedValue }));
        
      } else if (type === 'baseUnit' && !baseUnits.includes(trimmedValue)) {
        newSettings.baseUnits = baseUnits.map(c => c === originalValue ? trimmedValue : c);
        await setDoc(doc(db, 'settings', 'system'), cleanPayload(newSettings), { merge: true });
        for (const i of ingredients) if (i.unit === originalValue) await updateDoc(doc(db, 'ingredients', i.id), cleanPayload({ unit: trimmedValue }));
      }
      
      setEditingSetup({ type: null, originalValue: '', currentValue: '' });
    } catch (error) {
      console.error("Error saving setup edit:", error);
    }
  };

  const handleResetAllStock = async () => {
    if (resetCodeInput !== 'vonvon2026') { setResetErrorMsg('Invalid access code.'); return; }
    try {
      for (const item of ingredients) await updateDoc(doc(db, 'ingredients', item.id), cleanPayload({ stock: 0 }));
      for (const fg of finishedGoods) await updateDoc(doc(db, 'finishedGoods', fg.id), cleanPayload({ stock: 0 }));
      setResetTarget(null); setResetCodeInput(''); setResetErrorMsg('');
      
      await addDoc(collection(db, 'logs'), cleanPayload({
        createdAt: Date.now(), timestamp: new Date().toLocaleString(), itemName: 'SYSTEM', type: 'manual-usage', quantity: 0, unit: '', note: 'System-wide stock reset executed.'
      }));
    } catch (error) { console.error("Error resetting stock:", error); setResetErrorMsg('Failed to reset stock.'); }
  };

  const handleResetFinances = async () => {
    if (resetCodeInput !== 'vonvon2026') { setResetErrorMsg('Invalid access code.'); return; }
    try {
      await setDoc(doc(db, 'settings', 'finances'), cleanPayload({ revenue: 0, cogs: 0, wasteCost: 0 }), { merge: true });
      setResetTarget(null); setResetCodeInput(''); setResetErrorMsg('');
      
      await addDoc(collection(db, 'logs'), cleanPayload({
        createdAt: Date.now(), timestamp: new Date().toLocaleString(), itemName: 'SYSTEM', type: 'manual-usage', quantity: 0, unit: '', note: 'Financial metrics reset executed.'
      }));
    } catch (error) { console.error("Error resetting finances:", error); setResetErrorMsg('Failed to reset finances.'); }
  };

  const renderSetupBlock = (title, icon, type, items, stateKey, inputPlaceholder, IconComponent) => (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
            <h4 className="font-bold text-slate-700 uppercase tracking-widest text-xs flex items-center gap-2">
              <IconComponent size={16} className={`text-${icon}-500`} />
              {title}
            </h4>
            <form onSubmit={(e) => handleAddSetupItem(type, e)} className="flex gap-2 w-full sm:w-auto">
                <input 
                  type="text" 
                  value={newSetupItems[stateKey]} 
                  onChange={e => setNewSetupItems({...newSetupItems, [stateKey]: e.target.value})} 
                  className={`flex-1 sm:w-64 p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm focus:border-${icon}-500 transition-all`}
                  placeholder={inputPlaceholder} 
                />
                <button type="submit" className={`bg-${icon}-600 text-white px-5 rounded-xl font-bold text-sm hover:bg-${icon}-700 transition-colors shadow-sm`}>Add</button>
            </form>
        </div>
        <div className="flex flex-wrap gap-3">
            {items.map((item, idx) => (
                <div key={item} className="flex items-center bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl group transition-all hover:shadow-sm">
                    {editingSetup.type === type && editingSetup.originalValue === item ? (
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                autoFocus
                                className={`p-1.5 rounded-lg bg-white border border-${icon}-400 outline-none text-sm w-32 sm:w-48`}
                                value={editingSetup.currentValue}
                                onChange={(e) => setEditingSetup({...editingSetup, currentValue: e.target.value})}
                                onKeyDown={(e) => e.key === 'Enter' && saveSetupEdit()}
                            />
                            <button onClick={saveSetupEdit} className="text-green-600 hover:text-green-700 bg-green-50 p-1.5 rounded-lg"><Save size={16} /></button>
                            <button onClick={() => setEditingSetup({type: null, originalValue: '', currentValue: ''})} className="text-slate-400 hover:text-slate-600 bg-slate-200 p-1.5 rounded-lg"><Ban size={16} /></button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3">
                            <span className="text-sm font-bold text-slate-700">{item}</span>
                            <div className="flex items-center gap-1.5 transition-opacity">
                                {idx > 0 && <button onClick={() => handleReorderSetupItem(type, idx, 'up')} className="text-slate-400 hover:text-slate-600 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100" title="Move Up"><ArrowUp size={14}/></button>}
                                {idx < items.length - 1 && <button onClick={() => handleReorderSetupItem(type, idx, 'down')} className="text-slate-400 hover:text-slate-600 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100" title="Move Down"><ArrowDown size={14}/></button>}
                                <button onClick={() => setEditingSetup({type: type, originalValue: item, currentValue: item})} className={`text-slate-400 hover:text-${icon}-600 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100`}><Edit2 size={14}/></button>
                                <button onClick={() => handleRemoveSetupItem(type, item)} className="text-slate-400 hover:text-red-500 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100"><Trash2 size={14}/></button>
                            </div>
                        </div>
                    )}
                </div>
            ))}
        </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm flex items-center justify-between">
        <div>
          <h3 className="text-2xl sm:text-3xl font-black flex items-center gap-4 text-slate-800">
             <Settings size={32} className="text-blue-600" />
             System Setup
          </h3>
          <p className="opacity-70 mt-2 font-medium text-slate-500">
             Manage dropdown options and categories used throughout the system.
          </p>
        </div>
      </div>
      
      <div className="flex flex-col gap-6">
          
          {/* --- Financial & Dashboard Settings --- */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
              <h4 className="font-bold text-slate-700 uppercase tracking-widest text-xs flex items-center gap-2 mb-2">
                  <TrendingUp size={16} className="text-green-500" />
                  Financial & Dashboard Targets
              </h4>
              <p className="text-xs text-slate-500 mb-4 font-medium max-w-xl leading-relaxed">
                  Set your target profit margin percentage. The dashboard will automatically flag any meals or combos that fall below this healthy margin threshold.
              </p>

              {/* MARGIN GUIDE CALLOUT */}
              <div className="bg-slate-50 border border-slate-100 p-3.5 rounded-xl mb-6 max-w-xl">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Margin Guide</p>
                  <div className="flex flex-col gap-1.5 text-xs font-medium text-slate-600">
                      <p><span className="font-bold text-red-500">Below 55%</span> &rarr; You’re underpricing or over-portioning</p>
                      <p><span className="font-bold text-green-600">Above 70%</span> &rarr; Strong, but check competitiveness</p>
                  </div>
              </div>

              <form onSubmit={handleSaveMargin} className="flex flex-col sm:flex-row gap-3 w-full sm:max-w-sm">
                  <div className="relative flex-1">
                      <input
                          type="number"
                          min="1"
                          max="100"
                          step="0.1"
                          value={marginInput}
                          onChange={e => setMarginInput(e.target.value)}
                          className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm font-black text-slate-800 focus:border-green-500 transition-all pr-8 shadow-sm"
                          required
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400 pointer-events-none">%</span>
                  </div>
                  <button type="submit" className="bg-green-600 text-white px-6 py-3 rounded-xl font-bold text-sm hover:bg-green-700 transition-colors shadow-sm active:scale-95 uppercase tracking-widest">
                      Save Target
                  </button>
              </form>
          </div>

          {/* --- Expiry & Spoilage Alerts Settings --- */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
              <h4 className="font-bold text-slate-700 uppercase tracking-widest text-xs flex items-center gap-2 mb-2">
                  <Clock size={16} className="text-orange-500" />
                  Expiry & Spoilage Alerts
              </h4>
              <p className="text-xs text-slate-500 mb-6 font-medium max-w-xl leading-relaxed">
                  Set the threshold (in days) for when the system should flag items as nearing expiration. Global fallback applies unless a custom category threshold is met.
              </p>

              <form onSubmit={handleSaveExpiryThresholds} className="flex flex-col gap-4 w-full sm:max-w-2xl">
                  {/* GLOBAL THRESHOLDS */}
                  <div className="flex flex-col sm:flex-row gap-4">
                      <div className="flex-1">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Raw Supplies Fallback Warning</label>
                          <div className="relative">
                              <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={supplyExpiryInput}
                                  onChange={e => setSupplyExpiryInput(e.target.value)}
                                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm font-black text-slate-800 focus:border-orange-500 transition-all pr-12 shadow-sm"
                                  required
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400 pointer-events-none text-xs uppercase">Days</span>
                          </div>
                      </div>
                      <div className="flex-1">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1.5 block">Prepped Meals Fallback Warning</label>
                          <div className="relative">
                              <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={mealExpiryInput}
                                  onChange={e => setMealExpiryInput(e.target.value)}
                                  className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm font-black text-slate-800 focus:border-orange-500 transition-all pr-12 shadow-sm"
                                  required
                              />
                              <span className="absolute right-4 top-1/2 -translate-y-1/2 font-bold text-slate-400 pointer-events-none text-xs uppercase">Days</span>
                          </div>
                      </div>
                  </div>

                  {/* CUSTOM CATEGORY THRESHOLDS */}
                  <div className="mt-4 p-5 bg-orange-50/50 border border-orange-100 rounded-2xl">
                      <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-3">Custom Category Overrides</h5>
                      <div className="flex flex-col sm:flex-row gap-3 mb-4">
                          <select 
                              value={newCustomCat} 
                              onChange={e => setNewCustomCat(e.target.value)}
                              className="flex-1 p-3 rounded-xl bg-white border border-slate-200 outline-none text-sm font-bold text-slate-700 focus:border-orange-500 transition-all shadow-sm"
                          >
                              <option value="" disabled>Select Category to Override...</option>
                              <optgroup label="Ingredient Categories">
                                  {ingredientCategories.map(c => <option key={`ing-${c}`} value={c}>{c}</option>)}
                              </optgroup>
                              <optgroup label="Recipe Categories">
                                  {recipeCategories.map(c => <option key={`rec-${c}`} value={c}>{c}</option>)}
                              </optgroup>
                          </select>
                          <div className="relative w-full sm:w-32 shrink-0">
                              <input
                                  type="number"
                                  min="1"
                                  value={newCustomDays}
                                  onChange={e => setNewCustomDays(e.target.value)}
                                  placeholder="Days"
                                  className="w-full p-3 rounded-xl bg-white border border-slate-200 outline-none text-sm font-black focus:border-orange-500 transition-all shadow-sm"
                              />
                          </div>
                          <button type="button" onClick={handleAddCustomThreshold} className="bg-orange-100 text-orange-700 hover:bg-orange-200 px-6 py-3 rounded-xl font-black uppercase tracking-widest text-xs transition-colors shadow-sm">Add</button>
                      </div>
                      
                      {customExpiryThresholds.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                              {customExpiryThresholds.map(c => (
                                  <div key={c.category} className="flex items-center gap-2 bg-white border border-orange-200 pl-3 pr-1 py-1 rounded-lg shadow-sm">
                                      <span className="text-xs font-bold text-slate-700">{c.category}</span>
                                      <span className="text-[10px] font-black text-orange-600 bg-orange-50 border border-orange-100 px-1.5 py-0.5 rounded ml-1">{c.days} Days</span>
                                      <button type="button" onClick={() => handleRemoveCustomThreshold(c.category)} className="text-slate-400 hover:text-red-500 ml-1 p-1"><X size={14}/></button>
                                  </div>
                              ))}
                          </div>
                      )}
                  </div>

                  <button type="submit" className="bg-orange-600 text-white px-6 py-3 rounded-xl font-bold text-sm hover:bg-orange-700 transition-colors shadow-sm active:scale-95 uppercase tracking-widest self-start mt-2">
                      Save Expiry Alerts
                  </button>
              </form>
          </div>

          {renderSetupBlock("Base Measurement Units", "indigo", "baseUnit", baseUnits, "baseUnit", "New base unit (e.g. lb)...", Package)}

          {/* Custom Recipe Conversions Block */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 sm:p-8">
              <div className="flex flex-col mb-6 gap-4">
                  <h4 className="font-bold text-slate-700 uppercase tracking-widest text-xs flex items-center gap-2">
                    <Settings size={16} className="text-purple-500" />
                    Recipe Unit Conversions
                  </h4>
                  <p className="text-[10px] text-slate-500">Map custom measurements (e.g. "Cup") to standard base units (e.g. "ml") so recipes cost accurately.</p>
                  <form onSubmit={(e) => handleAddSetupItem('customConversion', e)} className="flex flex-col sm:flex-row gap-2 w-full mt-2">
                      <input 
                        type="text" 
                        value={newSetupItems.convName} 
                        onChange={e => setNewSetupItems({...newSetupItems, convName: e.target.value})} 
                        className="flex-1 p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm focus:border-purple-500 transition-all" 
                        placeholder="Custom Unit (e.g. Cup)" 
                        required
                      />
                      <div className="flex items-center gap-2 flex-1">
                        <span className="text-sm font-bold text-slate-400">=</span>
                        <input 
                          type="number" 
                          step="0.001"
                          value={newSetupItems.convFactor} 
                          onChange={e => setNewSetupItems({...newSetupItems, convFactor: e.target.value})} 
                          className="w-24 p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm focus:border-purple-500 transition-all" 
                          placeholder="Qty" 
                          required
                        />
                        <select 
                          value={newSetupItems.convTarget || baseUnits[0]} 
                          onChange={e => setNewSetupItems({...newSetupItems, convTarget: e.target.value})} 
                          className="flex-1 p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none text-sm focus:border-purple-500 transition-all"
                        >
                          {baseUnits.map(u => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </div>
                      <button type="submit" className="bg-purple-600 text-white px-5 py-3 sm:py-0 rounded-xl font-bold text-sm hover:bg-purple-700 transition-colors shadow-sm">Add</button>
                  </form>
              </div>
              <div className="flex flex-wrap gap-3">
                  {customConversions.map((conv, idx) => (
                      <div key={conv.name} className="flex items-center bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl group transition-all hover:shadow-sm">
                          <div className="flex items-center gap-3">
                              <span className="text-sm font-bold text-slate-700">{conv.name} <span className="text-slate-400 text-[10px] ml-1">({conv.factor} {conv.baseUnit})</span></span>
                              <div className="flex items-center gap-1.5 transition-opacity">
                                  {idx > 0 && <button onClick={() => handleReorderSetupItem('customConversion', idx, 'up')} className="text-slate-400 hover:text-slate-600 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100" title="Move Up"><ArrowUp size={14}/></button>}
                                  {idx < customConversions.length - 1 && <button onClick={() => handleReorderSetupItem('customConversion', idx, 'down')} className="text-slate-400 hover:text-slate-600 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100" title="Move Down"><ArrowDown size={14}/></button>}
                                  <button onClick={() => handleRemoveSetupItem('customConversion', conv)} className="text-slate-400 hover:text-red-500 transition-colors bg-white shadow-sm p-1 rounded-md border border-slate-100"><Trash2 size={14}/></button>
                              </div>
                          </div>
                      </div>
                  ))}
              </div>
          </div>

          {renderSetupBlock("Ingredient Categories", "blue", "ingredient", ingredientCategories, "ingredient", "New category...", Package)}
          {renderSetupBlock("Purchasing Units", "teal", "purchasingUnit", purchasingUnits, "purchasingUnit", "New unit (e.g. Box)...", ShoppingCart)}
          {renderSetupBlock("Recipe Categories", "orange", "recipe", recipeCategories, "recipe", "New category...", BookOpen)}
          {renderSetupBlock("Combo Categories", "indigo", "comboCategory", comboCategories, "comboCategory", "New category...", Layers)}
          {renderSetupBlock("Waste Reasons", "red", "waste", wasteReasons, "waste", "New reason...", Ban)}

          {/* Reset Stock Block */}
          <div className="bg-white rounded-3xl border border-red-200 shadow-sm p-6 sm:p-8 mt-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div>
                      <h4 className="font-bold text-red-600 uppercase tracking-widest text-xs flex items-center gap-2">
                        <AlertTriangle size={16} />
                        Reset Options
                      </h4>
                      <p className="text-sm text-slate-500 mt-1 font-medium">Reset physical inventory or financial metrics safely.</p>
                  </div>
                  <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                      <button onClick={() => setResetTarget('stock')} className="flex-1 sm:flex-none bg-red-100 text-red-700 px-5 py-3 rounded-xl font-bold text-sm hover:bg-red-200 transition-colors shadow-sm whitespace-nowrap">Reset All Stock</button>
                      <button onClick={() => setResetTarget('finances')} className="flex-1 sm:flex-none bg-red-100 text-red-700 px-5 py-3 rounded-xl font-bold text-sm hover:bg-red-200 transition-colors shadow-sm whitespace-nowrap">Reset Finances</button>
                  </div>
              </div>

              {resetTarget && (
                  <div className="mt-6 p-6 bg-red-50 rounded-2xl border border-red-100 flex flex-col gap-4">
                      <p className="text-sm font-bold text-red-800">Are you sure you want to reset {resetTarget === 'stock' ? 'all physical stock to zero' : 'all financial metrics to ₱0.00'}? Enter your access code to confirm.</p>
                      <div className="flex flex-col sm:flex-row gap-3">
                          <div className="flex-1">
                            <input 
                                type="password" 
                                value={resetCodeInput}
                                onChange={e => {setResetCodeInput(e.target.value); setResetErrorMsg('');}}
                                placeholder="Enter access code..." 
                                className="w-full p-3 rounded-xl bg-white border border-red-200 outline-none text-sm focus:border-red-500 transition-all"
                            />
                            {resetErrorMsg && <p className="text-xs text-red-600 font-bold mt-1">{resetErrorMsg}</p>}
                          </div>
                          <button onClick={resetTarget === 'stock' ? handleResetAllStock : handleResetFinances} type="button" className="bg-red-600 text-white px-6 py-3 rounded-xl font-bold text-sm hover:bg-red-700 transition-colors shadow-sm whitespace-nowrap">Confirm Reset</button>
                          <button onClick={() => {setResetTarget(null); setResetCodeInput(''); setResetErrorMsg('');}} type="button" className="bg-white text-slate-500 border border-slate-200 px-6 py-3 rounded-xl font-bold text-sm hover:bg-slate-50 transition-colors shadow-sm whitespace-nowrap">Cancel</button>
                      </div>
                  </div>
              )}
          </div>
      </div>
    </div>
  );
};

export default SystemSetup;