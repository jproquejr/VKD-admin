import React, { useState } from 'react';
import { Search, PlusCircle, ArrowLeft, Trash2, Edit2, Layers, PieChart, Filter, Package, Utensils } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload } from '../utils/formatters';
import SearchableSelect from '../components/SearchableSelect';

const ManageCombos = () => {
  const { comboMeals, recipes, ingredients, comboCategories } = useInventory();
  
  const [localView, setLocalView] = useState('list');
  const [searchTerm, setSearchTerm] = useState('');
  const [comboCategoryFilter, setComboCategoryFilter] = useState('All');
  
  const [comboForm, setComboForm] = useState({ 
    id: null, 
    name: '', 
    category: comboCategories[0] || '', 
    sellingPrice: 0, 
    items: [{ itemId: '', type: 'recipe', quantity: 1 }] // type can be 'recipe' or 'ingredient'
  });

  const calculateRecipeBatchCost = (recipeIngredients) => {
    if (!recipeIngredients) return 0;
    return recipeIngredients.reduce((total, req) => {
      const ing = ingredients.find(i => i.id === req.ingredientId);
      return total + (ing ? (req.amount * ing.unitCost) : 0);
    }, 0);
  };

  const getRecipePortionCost = (recipeId) => {
    const recipe = recipes.find(r => r.id === recipeId);
    if (!recipe) return 0;
    const batchCost = calculateRecipeBatchCost(recipe.ingredients);
    return batchCost / (recipe.servings || 1);
  };

  const calculateComboCogs = (items) => {
    return items.reduce((total, item) => {
      if (!item.itemId || !item.quantity) return total;
      
      if (item.type === 'recipe') {
        return total + (getRecipePortionCost(item.itemId) * item.quantity);
      } else {
        const ing = ingredients.find(i => i.id === item.itemId);
        return total + (ing ? (ing.unitCost * item.quantity) : 0);
      }
    }, 0);
  };

  const openNewForm = () => {
    setComboForm({ id: null, name: '', category: comboCategories[0] || '', sellingPrice: 0, items: [{ itemId: '', type: 'recipe', quantity: 1 }] });
    setLocalView('form');
  };

  const openEditForm = (combo) => {
    setComboForm({ ...combo });
    setLocalView('form');
  };

  const handleDeleteCombo = async (id) => {
    if(!window.confirm("Are you sure you want to delete this Combo Meal?")) return;
    try {
      await deleteDoc(doc(db, 'comboMeals', id));
    } catch(error) {
      console.error("Error deleting combo:", error);
    }
  };

  const handleSaveCombo = async (e) => {
    e.preventDefault();
    const comboData = {
      name: comboForm.name,
      category: comboForm.category,
      sellingPrice: parseFloat(comboForm.sellingPrice) || 0,
      items: comboForm.items.filter(item => item.itemId && item.quantity > 0).map(item => ({
        itemId: item.itemId,
        type: item.type,
        quantity: parseInt(item.quantity) || 1
      }))
    };
    
    try {
      if (comboForm.id) {
        await updateDoc(doc(db, 'comboMeals', comboForm.id), cleanPayload(comboData));
      } else {
        await addDoc(collection(db, 'comboMeals'), cleanPayload(comboData));
      }
      setLocalView('list');
    } catch (error) {
      console.error("Error adding combo:", error);
    }
  };

  if (localView === 'form') {
    const currentCogs = calculateComboCogs(comboForm.items);
    const expectedProfit = (parseFloat(comboForm.sellingPrice) || 0) - currentCogs;
    const profitMargin = comboForm.sellingPrice > 0 ? (expectedProfit / comboForm.sellingPrice) * 100 : 0;

    return (
      <div className="max-w-3xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
         <div className="p-8 bg-indigo-700 text-white flex items-center justify-between">
            <div>
               <h3 className="text-2xl font-black flex items-center gap-3">
                  <Layers size={24} />
                  Combo Meal Builder
               </h3>
               <p className="text-indigo-100 text-sm mt-1 opacity-80">Bundle prepared meals and packaging together.</p>
            </div>
            <button onClick={() => setLocalView('list')} className="p-3 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white shrink-0 ml-4">
              <ArrowLeft size={24} />
            </button>
         </div>
         
         <form onSubmit={handleSaveCombo} className="p-6 sm:p-10 space-y-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
               <div className="space-y-2 sm:col-span-2 lg:col-span-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Combo Name</label>
                  <input 
                    required
                    className="w-full p-4 rounded-2xl bg-slate-50 border-2 border-transparent focus:bg-white focus:border-indigo-500 outline-none transition-all shadow-sm" 
                    placeholder="e.g. Tapsilog w/ Takeout Box"
                    value={comboForm.name}
                    onChange={(e) => setComboForm({...comboForm, name: e.target.value})}
                  />
               </div>
               
               <div className="space-y-2 sm:col-span-2 lg:col-span-2">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Category</label>
                  <select 
                    required
                    className="w-full p-4 rounded-2xl bg-slate-50 border-2 border-transparent focus:bg-white focus:border-indigo-500 outline-none transition-all shadow-sm" 
                    value={comboForm.category}
                    onChange={(e) => setComboForm({...comboForm, category: e.target.value})}
                  >
                    {comboCategories.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
               </div>

               <div className="space-y-2 sm:col-span-2 lg:col-span-4">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Combo Selling Price (₱)</label>
                  <input 
                    type="number"
                    required
                    placeholder="e.g. 180"
                    className="w-full p-4 rounded-2xl bg-slate-50 border-2 border-transparent focus:bg-white focus:border-indigo-500 outline-none transition-all shadow-sm font-black text-lg" 
                    value={comboForm.sellingPrice === '' || isNaN(comboForm.sellingPrice) ? '' : comboForm.sellingPrice}
                    onChange={(e) => setComboForm({...comboForm, sellingPrice: e.target.value === '' ? '' : parseFloat(e.target.value)})}
                  />
               </div>
            </div>

            <div className="bg-slate-800 text-white rounded-2xl p-6 shadow-sm">
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><PieChart size={14}/> Est. Financial Breakdown</p>
                <div className="grid grid-cols-3 gap-4">
                    <div>
                        <span className="text-xs text-slate-400 block mb-1">Total COGS</span>
                        <span className="text-lg font-bold text-red-300">{formatPHP(currentCogs)}</span>
                    </div>
                    <div>
                        <span className="text-xs text-slate-400 block mb-1">Est. Profit</span>
                        <span className={`text-lg font-black ${expectedProfit >= 0 ? 'text-green-400' : 'text-red-400'}`}>{formatPHP(expectedProfit)}</span>
                    </div>
                    <div>
                        <span className="text-xs text-slate-400 block mb-1">Margin</span>
                        <span className={`text-lg font-bold ${profitMargin >= 30 ? 'text-green-400' : 'text-orange-400'}`}>{profitMargin.toFixed(1)}%</span>
                    </div>
                </div>
            </div>

            <div className="space-y-4">
               <div className="flex justify-between items-center">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Combo Components</label>
                  <button 
                    type="button"
                    onClick={() => setComboForm({...comboForm, items: [...comboForm.items, { itemId: '', type: 'recipe', quantity: 1 }]})}
                    className="text-xs font-black text-indigo-600 flex items-center gap-1 hover:bg-indigo-50 px-3 py-1.5 rounded-lg transition-all"
                  >
                    <PlusCircle size={14} /> Add Component
                  </button>
               </div>
               
               <div className="space-y-3">
                  {comboForm.items.length === 0 && <p className="text-xs text-slate-400 italic">No components added yet.</p>}
                  {comboForm.items.map((item, index) => {
                    let lineCost = 0;
                    if (item.type === 'recipe') {
                        const selectedRecipe = recipes.find(r => r.id === item.itemId);
                        const portionCost = selectedRecipe ? getRecipePortionCost(selectedRecipe.id) : 0;
                        lineCost = portionCost * (item.quantity || 0);
                    } else {
                        const selectedIngredient = ingredients.find(i => i.id === item.itemId);
                        lineCost = selectedIngredient ? (selectedIngredient.unitCost * (item.quantity || 0)) : 0;
                    }

                    return (
                      <div key={index} className="flex flex-col gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                         <div className="flex p-1 bg-slate-200/50 rounded-lg w-full sm:w-64">
                            <button 
                              type="button"
                              className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all flex justify-center items-center gap-1 ${item.type === 'recipe' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                              onClick={() => {
                                const newItems = [...comboForm.items];
                                newItems[index] = { ...newItems[index], type: 'recipe', itemId: '' };
                                setComboForm({...comboForm, items: newItems});
                              }}
                            >
                              <Utensils size={12}/> Meal
                            </button>
                            <button 
                              type="button"
                              className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all flex justify-center items-center gap-1 ${item.type === 'ingredient' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                              onClick={() => {
                                const newItems = [...comboForm.items];
                                newItems[index] = { ...newItems[index], type: 'ingredient', itemId: '' };
                                setComboForm({...comboForm, items: newItems});
                              }}
                            >
                              <Package size={12}/> Raw Stock
                            </button>
                         </div>

                         <div className="flex justify-between items-center gap-3">
                           <div className="flex-1 min-w-0">
                              <SearchableSelect 
                                required
                                buttonClassName="w-full p-3 rounded-xl bg-white border border-slate-200 outline-none shadow-sm text-sm"
                                value={item.itemId}
                                options={item.type === 'recipe' 
                                    ? recipes.map(r => ({ value: r.id, label: r.name, subLabel: `Est. Cost: ${formatPHP(getRecipePortionCost(r.id))}/portion` }))
                                    : ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `Stock: ${i.stock} ${i.unit}` }))
                                }
                                placeholder={item.type === 'recipe' ? "Search Prepared Meal..." : "Search Raw Stock / Packaging..."}
                                onChange={(newVal) => {
                                  const newItems = [...comboForm.items];
                                  newItems[index].itemId = newVal;
                                  setComboForm({...comboForm, items: newItems});
                                }}
                              />
                           </div>
                           <button 
                             type="button"
                             onClick={() => {
                               setComboForm({...comboForm, items: comboForm.items.filter((_, i) => i !== index)});
                             }}
                             className="p-3 text-slate-400 hover:text-red-500 hover:bg-red-50 bg-white border border-slate-200 rounded-xl transition-colors shadow-sm shrink-0 flex justify-center items-center"
                           >
                             <Trash2 size={20} />
                           </button>
                         </div>
                         
                         <div className="flex items-center gap-4 w-full">
                           <div className="flex-1 relative w-full">
                              <input 
                                type="number" 
                                min="1"
                                required
                                placeholder="Quantity included"
                                className="w-full p-3 pr-20 rounded-xl bg-white border border-slate-200 outline-none shadow-sm focus:border-indigo-500 transition-colors font-bold"
                                value={item.quantity}
                                onChange={(e) => {
                                  const newItems = [...comboForm.items];
                                  newItems[index].quantity = parseInt(e.target.value) || '';
                                  setComboForm({...comboForm, items: newItems});
                                }}
                              />
                              <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 uppercase pointer-events-none">
                                {item.type === 'recipe' ? 'Portions' : (ingredients.find(i => i.id === item.itemId)?.unit || 'Qty')}
                              </div>
                           </div>
                           <div className="shrink-0 text-right min-w-[80px]">
                               <span className="text-[10px] font-bold text-slate-400 uppercase block leading-none mb-1">Cost</span>
                               <span className="text-sm font-black text-slate-700">{formatPHP(lineCost)}</span>
                           </div>
                         </div>
                      </div>
                    );
                  })}
               </div>
            </div>

            <div className="pt-8 border-t border-slate-100 flex flex-col sm:flex-row gap-4">
              <button type="button" onClick={() => setLocalView('list')} className="w-full sm:flex-1 py-4 font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest text-sm">Discard</button>
              <button type="submit" className="w-full sm:flex-1 py-4 font-black bg-indigo-600 text-white rounded-2xl shadow-xl hover:bg-indigo-700 transition-all uppercase tracking-widest text-sm">
                {comboForm.id ? 'Save Changes' : 'Create Combo'}
              </button>
            </div>
         </form>
      </div>
    );
  }

  // Pre-filter the combos to avoid repeating logic
  const filteredCombos = comboMeals
    .filter(c => (comboCategoryFilter === 'All' || c.category === comboCategoryFilter))
    .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Search combo meals..." 
              className="w-full pl-10 pr-4 py-2 bg-slate-50 rounded-lg border border-transparent focus:border-indigo-500 outline-none transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button onClick={openNewForm} className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg font-bold shadow-md hover:bg-indigo-700 transition-all shrink-0">
            <PlusCircle size={18} /> New Combo
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide border-t border-slate-100 pt-4">
          <Filter size={16} className="text-slate-400 mr-2 shrink-0" />
          {['All', ...comboCategories].map(cat => (
            <button
              key={cat}
              onClick={() => setComboCategoryFilter(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                comboCategoryFilter === cat 
                  ? 'bg-indigo-600 text-white shadow-sm' 
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* 1. TABLE VIEW: Hidden on Mobile Portrait, Visible on Desktop/Landscape */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-left whitespace-nowrap min-w-[800px]">
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-widest border-b border-slate-100">
            <tr>
              <th className="px-6 py-4 sticky-left">Combo Info</th>
              <th className="px-6 py-4">Bundle Components</th>
              <th className="px-6 py-4 text-right">Est. COGS</th>
              <th className="px-6 py-4 text-right">Selling Price</th>
              <th className="px-6 py-4 text-center sticky-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredCombos.length === 0 ? (
              <tr>
                <td colSpan="5" className="px-6 py-12 text-center text-slate-400 italic">No combo meals created yet.</td>
              </tr>
            ) : (
              filteredCombos.map(combo => {
                  const estCogs = calculateComboCogs(combo.items);
                  return (
                    <tr key={combo.id} className="hover:bg-slate-50 group">
                      <td className="px-6 py-4 sticky-left group-hover:bg-slate-50 transition-colors">
                        <p className="font-black text-slate-800 text-lg">{combo.name}</p>
                        {combo.category && (
                          <span className="text-[10px] px-1.5 py-0.5 mt-1 inline-block bg-indigo-50 text-indigo-600 rounded-md font-bold uppercase tracking-widest">
                            {combo.category}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1 max-w-sm">
                            {combo.items.map((item, idx) => {
                                const isRecipe = item.type === 'recipe';
                                const itemName = isRecipe 
                                    ? (recipes.find(r => r.id === item.itemId)?.name || 'Unknown Meal')
                                    : (ingredients.find(i => i.id === item.itemId)?.name || 'Unknown Stock');
                                    
                                return (
                                    <span key={idx} className={`text-[10px] px-2 py-1 rounded font-bold border shadow-sm ${isRecipe ? 'bg-slate-100 text-slate-600 border-slate-200' : 'bg-teal-50 text-teal-700 border-teal-200'}`}>
                                        {item.quantity}x {itemName} {isRecipe ? '' : '(Raw)'}
                                    </span>
                                );
                            })}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span className="font-bold text-red-500">{formatPHP(estCogs)}</span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <span className="font-black text-green-600">{formatPHP(combo.sellingPrice)}</span>
                      </td>
                      <td className="px-6 py-4 text-center sticky-right group-hover:bg-slate-50 transition-colors">
                        <div className="flex items-center justify-center gap-2">
                           <button 
                             onClick={() => openEditForm(combo)}
                             className="p-2 text-slate-400 hover:text-indigo-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                           >
                             <Edit2 size={16}/>
                           </button>
                           <button 
                             onClick={() => handleDeleteCombo(combo.id)} 
                             className="p-2 text-slate-400 hover:text-red-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                           >
                             <Trash2 size={16}/>
                           </button>
                        </div>
                      </td>
                    </tr>
                  );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 2. CARD VIEW: Visible ONLY on Mobile Portrait */}
      <div className="md:hidden flex flex-col gap-4">
        {filteredCombos.length === 0 ? (
          <div className="p-8 text-center text-slate-400 italic bg-white rounded-xl border border-slate-200 shadow-sm">No combo meals created yet.</div>
        ) : (
          filteredCombos.map(combo => {
            const estCogs = calculateComboCogs(combo.items);
            return (
              <div key={combo.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-3">
                
                {/* Header Row */}
                <div className="flex justify-between items-start">
                  <div className="min-w-0 pr-2">
                    <h3 className="font-black text-slate-800 text-lg leading-tight truncate">{combo.name}</h3>
                    {combo.category && (
                      <span className="text-[10px] px-2 py-0.5 mt-1.5 inline-block bg-indigo-50 text-indigo-600 rounded font-black uppercase tracking-wider">{combo.category}</span>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                     <p className="text-[10px] font-bold text-slate-400 uppercase mb-0.5">Selling Price</p>
                     <p className="text-lg font-black text-green-600 leading-none">{formatPHP(combo.sellingPrice)}</p>
                  </div>
                </div>

                {/* Components Block */}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex flex-col gap-1.5 mt-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase mb-1">Bundle Components</span>
                  <div className="flex flex-col gap-1.5">
                     {combo.items.map((item, idx) => {
                        const isRecipe = item.type === 'recipe';
                        const itemName = isRecipe 
                            ? (recipes.find(r => r.id === item.itemId)?.name || 'Unknown Meal')
                            : (ingredients.find(i => i.id === item.itemId)?.name || 'Unknown Stock');
                            
                        return (
                            <div key={idx} className="flex items-center gap-2 text-xs">
                                <span className={`font-black w-6 shrink-0 text-right ${isRecipe ? 'text-indigo-600' : 'text-teal-600'}`}>{item.quantity}x</span>
                                <span className="font-medium text-slate-700 truncate min-w-0">{itemName} {isRecipe ? '' : '(Raw)'}</span>
                            </div>
                        );
                     })}
                  </div>
                </div>

                {/* Financials Row */}
                <div className="flex justify-between items-center px-1">
                   <span className="text-[10px] font-bold text-slate-400 uppercase">Est. COGS</span>
                   <span className="text-sm font-bold text-red-500">{formatPHP(estCogs)}</span>
                </div>

                {/* Actions */}
                <div className="flex gap-2 mt-1 pt-3 border-t border-slate-100">
                   <button 
                     onClick={() => openEditForm(combo)} 
                     className="flex-1 py-3 bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 rounded-xl text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
                   >
                     <Edit2 size={14}/> Edit
                   </button>
                   <button 
                     onClick={() => handleDeleteCombo(combo.id)} 
                     className="flex-1 py-3 bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 rounded-xl text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
                   >
                     <Trash2 size={14}/> Delete
                   </button>
                </div>

              </div>
            );
          })
        )}
      </div>

    </div>
  );
};

export default ManageCombos;