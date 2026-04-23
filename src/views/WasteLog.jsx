import React, { useState, useEffect } from 'react';
import { Ban, PlusCircle, Trash2, CheckCircle, AlertTriangle } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload } from '../utils/formatters';
import SearchableSelect from '../components/SearchableSelect';

const WasteLog = ({ setView, wastePrefill, setWastePrefill }) => {
  const { ingredients, finishedGoods, recipes, wasteReasons, finances } = useInventory();
  
  // Tab States
  const [activeTab, setActiveTab] = useState('expiring-soon'); // 'expiring-soon' | 'log-waste'

  // Multi-Item Form State (Matches Procurement Queue pattern)
  const [wasteForm, setWasteForm] = useState({ 
      items: [{ target: 'ingredient', itemId: '', quantity: 1, reason: '', note: '' }] 
  });

  // --- CATCH PREFILL FROM INVENTORY ---
  useEffect(() => {
    if (wastePrefill) {
      setActiveTab('log-waste');
      
      // Ensure we treat the payload as an array
      const idsToAdd = Array.isArray(wastePrefill) ? wastePrefill : [wastePrefill];
      
      // Map all incoming IDs into the waste form array
      const newWasteItems = idsToAdd.map(id => ({
          target: 'meal', 
          itemId: id, 
          quantity: 1, 
          reason: '', 
          note: ''
      }));

      setWasteForm({ items: newWasteItems });
      
      if (setWastePrefill) setWastePrefill(null);
    }
  }, [wastePrefill, setWastePrefill]);

  const calculateRecipeCost = (recipeIngredients) => {
    return recipeIngredients.reduce((total, req) => {
      const ing = ingredients.find(i => i.id === req.ingredientId);
      return total + (ing ? (req.amount * ing.unitCost) : 0);
    }, 0);
  };

  const handleWasteLog = async (e) => {
    e.preventDefault();
    const validItems = wasteForm.items.filter(item => item.itemId && item.quantity > 0 && item.reason);
    if (validItems.length === 0) return;
    
    let totalWasteCost = 0;

    try {
      for (const log of validItems) {
          const qty = parseFloat(log.quantity);
          let itemName = '';
          let unit = '';
          let costLost = 0;

          if (log.target === 'ingredient') {
            const ingredient = ingredients.find(i => i.id === log.itemId);
            if (!ingredient) continue;
            itemName = ingredient.name;
            unit = ingredient.unit;
            costLost = ingredient.unitCost * qty;
            
            await updateDoc(doc(db, 'ingredients', log.itemId), cleanPayload({
              stock: Math.max(0, (ingredient.stock || 0) - qty)
            }));
          } else {
            const meal = finishedGoods.find(m => m.id === log.itemId);
            if (!meal) continue;
            const recipe = recipes.find(r => r.id === meal.recipeId);
            itemName = meal.name;
            unit = 'portions';
            const defaultCost = recipe ? (calculateRecipeCost(recipe.ingredients) / recipe.servings) : 0;
            const costPerServing = meal.unitCost !== undefined ? meal.unitCost : defaultCost;
            costLost = costPerServing * qty;

            await updateDoc(doc(db, 'finishedGoods', log.itemId), cleanPayload({
              stock: Math.max(0, (meal.stock || 0) - qty)
            }));
          }

          totalWasteCost += costLost;

          await addDoc(collection(db, 'logs'), cleanPayload({
            createdAt: Date.now(),
            timestamp: new Date().toLocaleString(),
            itemName: itemName,
            type: `waste-${log.target}`,
            quantity: qty,
            unit: unit,
            wasteValue: costLost,
            cogsValue: costLost, // DATA INJECTION: Explicitly added for ActivityLog summary blocks
            note: `(Lost ${formatPHP(costLost)}) Reason: ${log.reason}${log.note ? ' - ' + log.note : ''}`
          }));
      }

      if (totalWasteCost > 0) {
          await setDoc(doc(db, 'settings', 'finances'), cleanPayload({
            revenue: finances.revenue,
            cogs: finances.cogs,
            wasteCost: finances.wasteCost + totalWasteCost
          }), { merge: true });
      }

      setWasteForm({ items: [{ target: 'ingredient', itemId: '', quantity: 1, reason: '', note: '' }] });
      setView('history');
    } catch (error) {
      console.error("Error logging waste:", error);
    }
  };

  // Automatically find both Meals AND Ingredients expiring within 3 days or already expired
  const expiringMeals = finishedGoods.map(item => ({ ...item, isIngredient: false })).filter(item => {
      if (!item.expiryDate || (item.stock || 0) <= 0) return false;
      const expDate = new Date(item.expiryDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffTime = expDate - today;
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      return diffDays <= 3;
  });

  const expiringIngredients = ingredients.map(item => ({ ...item, isIngredient: true })).filter(item => {
      if (!item.expiryDate || (item.stock || 0) <= 0) return false;
      const expDate = new Date(item.expiryDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffTime = expDate - today;
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      return diffDays <= 3;
  });

  const expiringSoonItems = [...expiringMeals, ...expiringIngredients].sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

  const itemsInQueueCount = wasteForm.items.filter(i => i.itemId).length;

  const toggleExpiringItemInQueue = (item) => {
    const targetType = item.isIngredient ? 'ingredient' : 'meal';
    setWasteForm(prev => {
        const isQueued = prev.items.some(i => i.itemId === item.id && i.target === targetType);
        
        if (isQueued) {
            const newItems = prev.items.filter(i => !(i.itemId === item.id && i.target === targetType));
            return {
                ...prev,
                items: newItems.length > 0 ? newItems : [{ target: 'ingredient', itemId: '', quantity: 1, reason: '', note: '' }]
            };
        } else {
            const isFirstItemEmpty = prev.items.length === 1 && !prev.items[0].itemId;
            const newItem = { target: targetType, itemId: item.id, quantity: item.stock, reason: 'Expired', note: '' };
            return {
                ...prev,
                items: isFirstItemEmpty ? [newItem] : [...prev.items, newItem]
            };
        }
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-24">

      {/* --- UNIFIED TAB NAVIGATION --- */}
      <div className="flex bg-slate-200 p-1 sm:p-1.5 rounded-xl sm:rounded-2xl mb-8 shrink-0 w-full max-w-4xl mx-auto shadow-inner border border-slate-300 overflow-x-auto">
          <button 
            type="button"
            className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex justify-center items-center gap-2 whitespace-nowrap shrink-0 ${activeTab === 'expiring-soon' ? 'bg-white text-red-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            onClick={() => setActiveTab('expiring-soon')}
          >
            Expiring Soon 
            {expiringSoonItems.length > 0 && <span className="bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full text-[9px]">{expiringSoonItems.length}</span>}
          </button>
          <button 
            type="button"
            className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex justify-center items-center gap-2 whitespace-nowrap shrink-0 ${activeTab === 'log-waste' ? 'bg-white text-red-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            onClick={() => setActiveTab('log-waste')}
          >
            Log Waste
            {itemsInQueueCount > 0 && <span className="bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full text-[9px]">{itemsInQueueCount} Queued</span>}
          </button>
      </div>

      {/* =========================================================================
          TAB 1: EXPIRING SOON (QUEUE BUILDER)
         ========================================================================= */}
      {activeTab === 'expiring-soon' && (
          <div className="max-w-4xl mx-auto space-y-3">
             {expiringSoonItems.length === 0 ? (
                 <div className="p-12 text-center bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200">
                   <CheckCircle className="mx-auto text-emerald-400 mb-2" size={32} />
                   <p className="text-slate-500 font-bold text-sm">All good! No ingredients or prepared meals are expiring within 3 days.</p>
                 </div>
             ) : (
                 expiringSoonItems.map(item => {
                     const targetType = item.isIngredient ? 'ingredient' : 'meal';
                     const inQueue = wasteForm.items.some(i => i.itemId === item.id && i.target === targetType);
                     const expDate = new Date(item.expiryDate);
                     const today = new Date();
                     today.setHours(0, 0, 0, 0);
                     const diffDays = Math.ceil((expDate - today) / (1000 * 60 * 60 * 24));
                     
                     let urgencyStyle = 'text-orange-500 bg-orange-50';
                     if (diffDays < 0) urgencyStyle = 'text-red-600 bg-red-50 font-black';

                     return (
                        <div key={`${targetType}-${item.id}`} className={`p-4 rounded-2xl border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-all ${inQueue ? 'bg-red-50 border-red-200 opacity-60' : 'bg-white border-slate-200 shadow-sm hover:border-red-300'}`}>
                           <div className="flex-1 min-w-0">
                               <div className="flex items-center gap-2">
                                   <h5 className={`font-black text-lg truncate ${inQueue ? 'text-red-800' : 'text-slate-800'}`}>{item.name}</h5>
                                   {item.isIngredient && <span className="text-[8px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded uppercase font-bold tracking-widest">Raw Supply</span>}
                               </div>
                               <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">{item.category}</p>
                           </div>
                           <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end">
                               <div className="flex flex-col items-start sm:items-end">
                                   <span className={`text-xl font-black leading-none text-slate-700`}>
                                       {item.stock} <span className="text-[10px] font-bold opacity-50 uppercase tracking-widest">{item.isIngredient ? item.unit : 'Portions'}</span>
                                   </span>
                                   <span className={`text-[10px] font-bold uppercase mt-1 px-1.5 py-0.5 rounded ${urgencyStyle}`}>
                                       {diffDays < 0 ? 'Expired' : diffDays === 0 ? 'Expires Today' : `Expires in ${diffDays} Days`}
                                   </span>
                               </div>
                               <button 
                                   onClick={() => toggleExpiringItemInQueue(item)}
                                   className={`px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95 group ${inQueue ? 'bg-red-50 border border-red-200 text-red-700 hover:bg-slate-50 hover:text-slate-600 hover:border-slate-200' : 'bg-white border border-slate-200 text-red-600 hover:bg-red-50'}`}
                               >
                                   {inQueue ? <Trash2 size={14} className="hidden group-hover:block"/> : <PlusCircle size={14}/>}
                                   {inQueue ? <CheckCircle size={14} className="group-hover:hidden"/> : null}
                                   
                                   <span className="group-hover:hidden">{inQueue ? 'Queued' : 'Queue to Waste'}</span>
                                   <span className="hidden group-hover:block">{inQueue ? 'Remove' : 'Queue to Waste'}</span>
                               </button>
                           </div>
                        </div>
                     )
                 })
             )}
          </div>
      )}

      {/* --- FLOATING QUEUE BAR (Visible only in Expiring Soon Tab) --- */}
      {activeTab === 'expiring-soon' && itemsInQueueCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-lg bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 p-4 z-40 flex justify-between items-center animate-in slide-in-from-bottom-10">
            <div className="flex items-center gap-4 px-2">
                <button 
                  onClick={() => { if(window.confirm("Clear all items in the waste queue?")) setWasteForm({ items: [{ target: 'ingredient', itemId: '', quantity: 1, reason: '', note: '' }] }); }}
                  className="w-10 h-10 bg-slate-800 text-slate-400 hover:text-red-500 rounded-full flex items-center justify-center transition-colors"
                  title="Clear Queue"
                >
                    <Trash2 size={18} />
                </button>
                <div>
                    <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">Waste Queue</p>
                    <p className="text-lg font-black text-white leading-none">{itemsInQueueCount} Items Selected</p>
                </div>
            </div>
            <button 
                onClick={() => setActiveTab('log-waste')}
                className="bg-red-600 text-white px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-red-700 transition-all active:scale-95 flex items-center gap-2"
            >
                Proceed to Form
            </button>
        </div>
      )}

      {/* =========================================================================
          TAB 2: LOG WASTE (CURRENT FORMS)
         ========================================================================= */}
      {activeTab === 'log-waste' && (
          <div className="max-w-4xl mx-auto space-y-6">
              <form onSubmit={handleWasteLog} className="space-y-6">
                  
                  <div className="flex justify-between items-start sm:items-center flex-col sm:flex-row gap-2 pb-2">
                      <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Wasted Items</label>
                      <button 
                        type="button"
                        onClick={() => setWasteForm({...wasteForm, items: [...wasteForm.items, { target: 'ingredient', itemId: '', quantity: 1, reason: '', note: '' }]})}
                        className="text-xs font-black text-red-600 flex items-center gap-1 hover:bg-red-50 px-3 py-1.5 rounded-lg transition-all"
                      >
                        <PlusCircle size={14} /> Add Item Card
                      </button>
                  </div>

                  <div className="space-y-4">
                      {wasteForm.items.map((item, index) => {
                          const isIngredient = item.target === 'ingredient';
                          const options = isIngredient ? ingredients : finishedGoods;
                          const selectedItem = options.find(i => i.id === item.itemId);
                          const unitDisplay = isIngredient ? (selectedItem?.unit || '-') : 'Portions';

                          return (
                              <div key={index} className="flex flex-col gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                                  
                                  {/* Top Row: Toggle and Trash */}
                                  <div className="flex justify-between items-center">
                                      <div className="flex p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
                                          <button 
                                              type="button"
                                              className={`flex-1 sm:flex-none px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${isIngredient ? 'bg-white text-red-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                              onClick={() => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index] = { ...newItems[index], target: 'ingredient', itemId: '' };
                                                  setWasteForm({ items: newItems });
                                              }}
                                          >
                                              Raw Ingredient
                                          </button>
                                          <button 
                                              type="button"
                                              className={`flex-1 sm:flex-none px-4 py-2 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${!isIngredient ? 'bg-white text-red-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                              onClick={() => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index] = { ...newItems[index], target: 'meal', itemId: '' };
                                                  setWasteForm({ items: newItems });
                                              }}
                                          >
                                              Prepared Meal
                                          </button>
                                      </div>
                                      <button 
                                          type="button"
                                          onClick={() => {
                                              if (wasteForm.items.length === 1) return;
                                              setWasteForm({ items: wasteForm.items.filter((_, i) => i !== index) });
                                          }}
                                          className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                                      >
                                          <Trash2 size={20} />
                                      </button>
                                  </div>

                                  {/* Middle Row: Select, Qty, Unit */}
                                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                      <div className="md:col-span-2 space-y-1.5">
                                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Select Item</label>
                                          <SearchableSelect 
                                              required
                                              buttonClassName="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-100 focus:bg-white focus:border-red-500 outline-none transition-all shadow-sm font-bold text-sm"
                                              value={item.itemId}
                                              options={isIngredient 
                                                  ? ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `${i.stock} ${i.unit} available` }))
                                                  : finishedGoods.map(m => ({ value: m.id, label: m.name, subLabel: `${m.stock} portions available` }))
                                              }
                                              placeholder={`-- Search ${isIngredient ? 'Ingredient' : 'Meal'} --`}
                                              onChange={(newVal) => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index].itemId = newVal;
                                                  setWasteForm({ items: newItems });
                                              }}
                                          />
                                      </div>
                                      <div className="space-y-1.5">
                                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Qty Wasted</label>
                                          <input 
                                              type="number" 
                                              step="0.01"
                                              className="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-100 outline-none focus:bg-white focus:border-red-500 transition-all shadow-sm font-black text-slate-800"
                                              required
                                              value={item.quantity}
                                              onChange={(e) => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index].quantity = e.target.value;
                                                  setWasteForm({ items: newItems });
                                              }}
                                          />
                                      </div>
                                      <div className="space-y-1.5">
                                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Unit</label>
                                          <div className="w-full p-3.5 rounded-xl bg-slate-100 text-slate-400 font-bold truncate uppercase text-sm border border-transparent">
                                              {unitDisplay}
                                          </div>
                                      </div>
                                  </div>

                                  {/* Bottom Row: Reason and Note */}
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                                      <div className="space-y-1.5">
                                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Reason</label>
                                          <select 
                                              className="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-100 focus:bg-white focus:border-red-500 outline-none transition-all shadow-sm font-bold text-sm text-slate-700 cursor-pointer"
                                              required
                                              value={item.reason}
                                              onChange={(e) => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index].reason = e.target.value;
                                                  setWasteForm({ items: newItems });
                                              }}
                                          >
                                              <option value="" disabled>-- Choose Reason --</option>
                                              {wasteReasons.map(r => <option key={r} value={r}>{r}</option>)}
                                          </select>
                                      </div>
                                      <div className="space-y-1.5">
                                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Note (Optional)</label>
                                          <input 
                                              type="text"
                                              className="w-full p-3.5 rounded-xl bg-slate-50 border border-slate-100 outline-none focus:bg-white focus:border-red-500 transition-all shadow-sm text-sm"
                                              placeholder="e.g. Fridge broke..."
                                              value={item.note}
                                              onChange={(e) => {
                                                  const newItems = [...wasteForm.items];
                                                  newItems[index].note = e.target.value;
                                                  setWasteForm({ items: newItems });
                                              }}
                                          />
                                      </div>
                                  </div>
                              </div>
                          );
                      })}
                  </div>

                  <div className="pt-6 flex flex-col sm:flex-row gap-4 sm:gap-6 border-t border-slate-200">
                      <button type="button" onClick={() => setView('dashboard')} className="w-full sm:flex-1 py-4 font-black text-slate-400 uppercase tracking-widest text-sm hover:text-slate-600 transition-colors bg-white rounded-2xl shadow-sm border border-slate-200">Cancel</button>
                      <button type="submit" className="w-full sm:flex-1 py-4 rounded-2xl text-white font-black uppercase tracking-widest shadow-xl transition-all active:scale-95 bg-red-600 hover:bg-red-700">
                          Confirm Waste Log
                      </button>
                  </div>
              </form>
          </div>
      )}
    </div>
  );
};

export default WasteLog;