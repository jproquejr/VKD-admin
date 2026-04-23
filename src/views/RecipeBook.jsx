import React, { useState, useEffect } from 'react';
import { Search, Filter, PlusCircle, BookOpen, Clock, ChevronDown, ChevronUp, Edit2, Trash2, PieChart, ArrowLeft } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload, roundTo2 } from '../utils/formatters';
import { getAvailableUnits, getDefaultRecipeUnit, convertToBase } from '../utils/conversions';
import SearchableSelect from '../components/SearchableSelect';

// ---> CHANGED: Added recipeSearchPrefill props <---
const RecipeBook = ({ recipeSearchPrefill, setRecipeSearchPrefill }) => {
  const { recipes, recipeCategories, ingredients, customConversions, baseUnits, finishedGoods } = useInventory();
  
  const [localView, setLocalView] = useState('list');
  
  const [searchTerm, setSearchTerm] = useState('');
  const [recipeCategoryFilter, setRecipeCategoryFilter] = useState('All');
  const [expandedRecipeId, setExpandedRecipeId] = useState(null);
  
  const [recipeForm, setRecipeForm] = useState({ id: null, name: '', category: recipeCategories[0] || '', servings: 1, shelfLife: 3, sellingPrice: 0, items: [{ type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' }] });

  // ---> CHANGED: Added useEffect to handle the auto-population <---
  useEffect(() => {
    if (recipeSearchPrefill) {
      setSearchTerm(recipeSearchPrefill);
      setRecipeSearchPrefill(null); // Clear it so it doesn't persist forever
    }
  }, [recipeSearchPrefill, setRecipeSearchPrefill]);

  // ---> NEW: Recursive Cost Calculation for Multi-Stage Production <---
  const calculateRecipeCost = (recipeIngredients) => {
    if (!recipeIngredients) return 0;
    return recipeIngredients.reduce((total, req) => {
      if (req.type === 'prepared') {
        // Dig into the sub-recipe to get its true cost-per-serving
        const subRecipe = recipes.find(r => r.id === req.ingredientId);
        if (subRecipe) {
          const subCost = calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1);
          return total + (req.amount * subCost);
        }
        return total;
      } else {
        // Standard raw ingredient cost calculation (Dynamic Live Conversion)
        const ing = ingredients.find(i => i.id === req.ingredientId);
        if (ing) {
            const currentBaseAmt = convertToBase(req.displayAmount || req.amount, req.displayUnit || ing.unit, ing.unit, customConversions);
            return total + (currentBaseAmt * ing.unitCost);
        }
        return total;
      }
    }, 0);
  };

  const openNewForm = () => {
    setRecipeForm({ id: null, name: '', category: recipeCategories[0] || '', servings: 1, shelfLife: 3, sellingPrice: 0, items: [{ type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' }] });
    setLocalView('form');
  };

  const openEditForm = (recipe) => {
    setRecipeForm({ 
      ...recipe, 
      items: recipe.ingredients.map(ing => ({
        type: ing.type || 'raw',
        ingredientId: ing.ingredientId,
        displayAmount: ing.displayAmount || ing.amount,
        displayUnit: ing.displayUnit || (ing.type === 'prepared' ? 'Portions' : (ingredients.find(i => i.id === ing.ingredientId)?.unit || ''))
      })) 
    }); 
    setLocalView('form');
  };

  const handleAddRecipe = async (e) => {
    e.preventDefault();
    const recipeData = {
      name: recipeForm.name,
      category: recipeForm.category,
      servings: parseInt(recipeForm.servings) || 1,
      shelfLife: parseInt(recipeForm.shelfLife) || 0,
      sellingPrice: parseFloat(recipeForm.sellingPrice) || 0,
      ingredients: recipeForm.items.filter(item => item.ingredientId && item.displayAmount).map(item => {
        if (item.type === 'prepared') {
          return {
            type: 'prepared',
            ingredientId: item.ingredientId,
            displayAmount: item.displayAmount,
            displayUnit: 'Portions',
            amount: parseFloat(item.displayAmount) || 0
          };
        } else {
          const ingredient = ingredients.find(i => i.id === item.ingredientId);
          const baseUnit = ingredient ? ingredient.unit : item.displayUnit;
          return {
            type: 'raw',
            ingredientId: item.ingredientId,
            displayAmount: item.displayAmount,
            displayUnit: item.displayUnit,
            amount: convertToBase(item.displayAmount, item.displayUnit, baseUnit, customConversions)
          };
        }
      })
    };
    
    try {
      if (recipeForm.id) {
        // 1. Update the Master Recipe
        await updateDoc(doc(db, 'recipes', recipeForm.id), cleanPayload(recipeData));
        
        // 2. Cascade the name and category updates to any existing Prepared Meals
        for (const fg of finishedGoods) {
          if (fg.recipeId === recipeForm.id) {
            await updateDoc(doc(db, 'finishedGoods', fg.id), cleanPayload({
              name: recipeData.name,
              category: recipeData.category
            }));
          }
        }
      } else {
        await addDoc(collection(db, 'recipes'), cleanPayload(recipeData));
      }
      setLocalView('list');
    } catch (error) {
      console.error("Error adding recipe:", error);
    }
  };

  if (localView === 'form') {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
         <div className="p-8 bg-blue-700 text-white flex items-center justify-between">
            <div>
               <h3 className="text-2xl font-black flex items-center gap-3">
                  <BookOpen size={24} />
                  Recipe Editor
               </h3>
               <p className="text-blue-100 text-sm mt-1 opacity-80">Add a new signature dish to your kitchenette.</p>
            </div>
            <button onClick={() => setLocalView('list')} className="p-3 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white shrink-0 ml-4">
              <ArrowLeft size={24} />
            </button>
         </div>
         
         <form onSubmit={handleAddRecipe} className="p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
               <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Recipe Name</label>
                  <input 
                    required
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition-all font-bold text-slate-800" 
                    placeholder="e.g. Signature Pork Adobo"
                    value={recipeForm.name}
                    onChange={(e) => setRecipeForm({...recipeForm, name: e.target.value})}
                  />
               </div>
               <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Category</label>
                  <select 
                    required
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition-all font-bold text-slate-800 cursor-pointer" 
                    value={recipeForm.category}
                    onChange={(e) => setRecipeForm({...recipeForm, category: e.target.value})}
                  >
                    {recipeCategories.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
               </div>
               <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Servings / Batch</label>
                  <input 
                    type="number"
                    required
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition-all font-bold text-slate-800" 
                    value={recipeForm.servings === '' || isNaN(recipeForm.servings) ? '' : recipeForm.servings}
                    onChange={(e) => setRecipeForm({...recipeForm, servings: e.target.value === '' ? '' : parseInt(e.target.value)})}
                  />
               </div>
               <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Shelf Life (Days)</label>
                  <input 
                    type="number"
                    required
                    placeholder="e.g. 3"
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition-all font-bold text-slate-800" 
                    value={recipeForm.shelfLife === '' || isNaN(recipeForm.shelfLife) ? '' : recipeForm.shelfLife}
                    onChange={(e) => setRecipeForm({...recipeForm, shelfLife: e.target.value === '' ? '' : parseInt(e.target.value)})}
                  />
               </div>
               <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Selling Price / Serving (₱)</label>
                  <input 
                    type="number"
                    required
                    placeholder="e.g. 150"
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition-all font-black text-blue-600" 
                    value={recipeForm.sellingPrice === '' || isNaN(recipeForm.sellingPrice) ? '' : recipeForm.sellingPrice}
                    onChange={(e) => setRecipeForm({...recipeForm, sellingPrice: e.target.value === '' ? '' : parseFloat(e.target.value)})}
                  />
               </div>
            </div>

            <div className="space-y-4">
               <div className="flex justify-between items-center">
                  <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Ingredient Breakdown</label>
                  <button 
                    type="button"
                    onClick={() => setRecipeForm({...recipeForm, items: [...recipeForm.items, { type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' }]})}
                    className="text-xs font-black text-blue-600 flex items-center gap-1 hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-all"
                  >
                    <PlusCircle size={14} /> Add Ingredient
                  </button>
               </div>
               
               <div className="space-y-2 max-h-[350px] overflow-y-auto pt-3 px-3 pb-40 custom-scrollbar bg-slate-50 border border-slate-200 rounded-2xl">
                  {recipeForm.items.map((item, index) => {
                    const selectedIngredient = ingredients.find(i => i.id === item.ingredientId);
                    const availableUnits = selectedIngredient ? getAvailableUnits(selectedIngredient.unit, customConversions) : [];

                    return (
                      <div 
                         key={index} 
                         style={{ zIndex: 50 - index }}
                         className="flex flex-col sm:flex-row items-start sm:items-center gap-2 bg-white p-2 rounded-xl border border-slate-100 shadow-sm relative group transition-colors hover:border-blue-200"
                      >
                         
                         {/* --- NEW: RAW VS PREP TOGGLE --- */}
                         <div className="flex p-1 bg-slate-100 rounded-lg shrink-0 w-full sm:w-auto">
                            <button 
                                type="button"
                                className={`flex-1 sm:flex-none px-3 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${item.type === 'raw' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                onClick={() => {
                                    const newItems = [...recipeForm.items];
                                    newItems[index] = { ...item, type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' };
                                    setRecipeForm({...recipeForm, items: newItems});
                                }}
                            >
                                Raw
                            </button>
                            <button 
                                type="button"
                                className={`flex-1 sm:flex-none px-3 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${item.type === 'prepared' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                onClick={() => {
                                    const newItems = [...recipeForm.items];
                                    newItems[index] = { ...item, type: 'prepared', ingredientId: '', displayAmount: '', displayUnit: 'Portions' };
                                    setRecipeForm({...recipeForm, items: newItems});
                                }}
                            >
                                Prep
                            </button>
                         </div>

                         <div className="flex-1 min-w-0 w-full sm:w-auto z-20">
                            <SearchableSelect 
                              required
                              buttonClassName="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-100 outline-none focus:border-blue-500 text-sm font-bold transition-colors"
                              value={item.ingredientId}
                              options={item.type === 'prepared' 
                                ? recipes.filter(r => r.id !== recipeForm.id).map(r => ({ value: r.id, label: r.name, subLabel: `Yields ${r.servings} Portions` }))
                                : ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `Bulk: ${i.unit}` }))
                              }
                              placeholder={item.type === 'prepared' ? "Search Sub-Recipe..." : "Search Ingredient..."}
                              onChange={(newVal) => {
                                const newItems = [...recipeForm.items];
                                newItems[index].ingredientId = newVal;
                                if (item.type === 'raw') {
                                    const ing = ingredients.find(i => i.id === newVal);
                                    newItems[index].displayUnit = ing ? getDefaultRecipeUnit(ing.unit) : '';
                                } else {
                                    newItems[index].displayUnit = 'Portions';
                                }
                                setRecipeForm({...recipeForm, items: newItems});
                              }}
                            />
                         </div>
                         
                         <div className="flex gap-2 w-full sm:w-auto items-center z-10">
                            <input 
                              type="number" 
                              step="0.001"
                              required
                              placeholder="Qty"
                              className="w-full sm:w-20 p-2.5 rounded-lg bg-slate-50 border border-slate-100 outline-none focus:bg-white focus:border-blue-500 text-sm font-bold text-center transition-colors"
                              value={item.displayAmount}
                              onChange={(e) => {
                                const newItems = [...recipeForm.items];
                                newItems[index].displayAmount = e.target.value;
                                setRecipeForm({...recipeForm, items: newItems});
                              }}
                            />
                            {item.type === 'prepared' ? (
                                <div className="w-full sm:w-24 p-2.5 rounded-lg bg-slate-100 border border-slate-100 text-slate-400 text-[10px] font-black text-center uppercase tracking-widest flex items-center justify-center">
                                    Portions
                                </div>
                            ) : (
                                <select 
                                  required
                                  className="w-full sm:w-24 p-2.5 rounded-lg bg-slate-50 border border-slate-100 outline-none focus:bg-white focus:border-blue-500 text-sm font-bold cursor-pointer transition-colors"
                                  value={item.displayUnit}
                                  disabled={!item.ingredientId}
                                  onChange={(e) => {
                                    const newItems = [...recipeForm.items];
                                    newItems[index].displayUnit = e.target.value;
                                    setRecipeForm({...recipeForm, items: newItems});
                                  }}
                                >
                                  {item.ingredientId ? (
                                    availableUnits.map(u => <option key={u} value={u}>{u}</option>)
                                  ) : (
                                    <option value="">Unit</option>
                                  )}
                                </select>
                            )}
                            <button 
                              type="button"
                              onClick={() => {
                                if (recipeForm.items.length === 1) return;
                                setRecipeForm({...recipeForm, items: recipeForm.items.filter((_, i) => i !== index)});
                              }}
                              className="p-2.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                            >
                              <Trash2 size={16} />
                            </button>
                         </div>
                      </div>
                    );
                  })}
               </div>
            </div>

            <div className="pt-8 border-t border-slate-100 flex flex-col sm:flex-row gap-4">
              <button type="button" onClick={() => setLocalView('list')} className="w-full sm:flex-1 py-4 font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest text-sm">Discard</button>
              <button type="submit" className="w-full sm:flex-1 py-4 font-black bg-blue-600 text-white rounded-2xl shadow-xl hover:bg-blue-700 transition-all uppercase tracking-widest text-sm">
                {recipeForm.id ? 'Save Changes' : 'Create Recipe'}
              </button>
            </div>
         </form>
      </div>
    );
  }

  // LIST VIEW (Default)
  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Search recipe book..." 
              className="w-full pl-10 pr-4 py-2 bg-slate-50 rounded-lg border border-transparent focus:border-blue-500 outline-none transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button onClick={openNewForm} className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-bold shadow-md hover:bg-blue-700 transition-all shrink-0">
            <PlusCircle size={18} /> New Recipe
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide border-t border-slate-100 pt-4">
          <Filter size={16} className="text-slate-400 mr-2 shrink-0" />
          {['All', ...recipeCategories].map(cat => (
            <button
              key={cat}
              onClick={() => setRecipeCategoryFilter(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                recipeCategoryFilter === cat 
                  ? 'bg-blue-600 text-white shadow-sm' 
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        <div className="divide-y divide-slate-100">
          {recipes
            .filter(r => (recipeCategoryFilter === 'All' || r.category === recipeCategoryFilter))
            .filter(r => r.name.toLowerCase().includes(searchTerm.toLowerCase()))
            .map(recipe => (
            <div key={recipe.id} className="group transition-all duration-300 bg-white">
              <div 
                onClick={() => setExpandedRecipeId(expandedRecipeId === recipe.id ? null : recipe.id)}
                className="p-5 flex justify-between items-center cursor-pointer hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`p-2 rounded-lg shrink-0 ${expandedRecipeId === recipe.id ? 'bg-blue-100 text-blue-600' : 'bg-slate-100 text-slate-400 group-hover:text-blue-500'}`}>
                     {expandedRecipeId === recipe.id ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </div>
                  <div className="min-w-0">
                    <h3 className={`font-black text-lg leading-tight transition-colors truncate ${expandedRecipeId === recipe.id ? 'text-blue-700' : 'text-slate-800'}`} title={recipe.name}>
                      {recipe.name}
                    </h3>
                    <div className="flex items-center flex-wrap gap-2 sm:gap-3 mt-1">
                      <span className="text-[10px] text-slate-500 uppercase tracking-[0.2em] font-black whitespace-nowrap">{recipe.servings} Servings / Batch</span>
                      <span className="w-1 h-1 rounded-full bg-slate-300 hidden sm:block"></span>
                      <span className="text-[10px] text-blue-500 bg-blue-50 px-2 py-0.5 rounded uppercase font-bold whitespace-nowrap">{recipe.category}</span>
                      <span className="w-1 h-1 rounded-full bg-slate-300 hidden sm:block"></span>
                      <span className="text-[10px] text-slate-500 flex items-center gap-1 font-bold whitespace-nowrap"><Clock size={10}/> {recipe.shelfLife} Days Fresh</span>
                      <span className="w-1 h-1 rounded-full bg-slate-300 hidden sm:block"></span>
                      <span className="text-[10px] text-green-600 flex items-center gap-1 font-black whitespace-nowrap">Sells @ {formatPHP(recipe.sellingPrice)}</span>
                    </div>
                  </div>
                </div>
                
                <div className="flex gap-2 shrink-0 ml-4" onClick={(e) => e.stopPropagation()}>
                   <button 
                     onClick={() => openEditForm(recipe)}
                     className="p-2 text-slate-300 hover:text-blue-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                   >
                     <Edit2 size={16}/>
                   </button>
                   <button 
                     onClick={async () => {
                       try { await deleteDoc(doc(db, 'recipes', recipe.id)); } 
                       catch(error) { console.error(error); }
                     }} 
                     className="p-2 text-slate-300 hover:text-red-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                   >
                     <Trash2 size={16}/>
                   </button>
                </div>
              </div>

              {expandedRecipeId === recipe.id && (
                <div className="px-5 pb-5 pt-2 bg-slate-50/50 border-t border-slate-100">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-4 mt-4">
                    <div className="md:col-span-2 bg-white border border-slate-100 rounded-xl p-5 shadow-sm">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-50 pb-2 mb-3">Ingredient Breakdown</p>
                      <div className="grid grid-cols-1 gap-y-2">
                        {recipe.ingredients.map((item, idx) => {
                          let name = 'Unknown';
                          let unit = '?';
                          let costLine = 0;

                          if (item.type === 'prepared') {
                             const subRecipe = recipes.find(r => r.id === item.ingredientId);
                             name = subRecipe ? subRecipe.name : 'Unknown Sub-Recipe';
                             unit = 'Portions';
                             if (subRecipe) {
                                costLine = item.amount * (calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1));
                             }
                          } else {
                             const ingredient = ingredients.find(i => i.id === item.ingredientId);
                             name = ingredient ? ingredient.name : 'Unknown';
                             unit = item.displayUnit || ingredient?.unit || '?';
                             if (ingredient) {
                                 const currentBaseAmt = convertToBase(item.displayAmount || item.amount, item.displayUnit || ingredient.unit, ingredient.unit, customConversions);
                                 costLine = currentBaseAmt * ingredient.unitCost;
                             }
                          }

                          return (
                            <div key={idx} className="flex justify-between text-sm items-center py-1">
                              <span className="text-slate-600 font-medium flex items-center gap-2 truncate pr-4">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.type === 'prepared' ? 'bg-indigo-500' : 'bg-orange-400'}`}></span>
                                <span className="truncate">{item.displayAmount || item.amount} {unit} of {name}</span>
                              </span>
                              <span className="font-black text-slate-500 shrink-0">{formatPHP(costLine)}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    
                    {(() => {
                      const totalBatchCost = calculateRecipeCost(recipe.ingredients);
                      const costPerServing = totalBatchCost / recipe.servings;
                      const profitPerServing = recipe.sellingPrice - costPerServing;
                      const margin = recipe.sellingPrice > 0 ? (profitPerServing / recipe.sellingPrice) * 100 : 0;
                      
                      return (
                        <div className="bg-slate-800 text-white rounded-xl p-5 shadow-sm flex flex-col justify-between">
                          <div>
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2"><PieChart size={12}/> Costing Summary</p>
                            
                            <div className="flex justify-between items-end mb-3">
                              <span className="text-xs text-slate-300 font-medium">Batch Cost</span>
                              <span className="text-sm font-bold">{formatPHP(totalBatchCost)}</span>
                            </div>
                            <div className="flex justify-between items-end mb-3 pb-3 border-b border-slate-700">
                              <span className="text-xs text-slate-300 font-medium">Cost / Serving</span>
                              <span className="text-sm font-bold text-red-300">{formatPHP(costPerServing)}</span>
                            </div>
                            <div className="flex justify-between items-end mb-1">
                              <span className="text-xs text-slate-300 font-medium">Profit / Serving</span>
                              <span className={`text-lg font-black ${profitPerServing >= 0 ? 'text-green-400' : 'text-red-400'}`}>{formatPHP(profitPerServing)}</span>
                            </div>
                          </div>
                          <div className="mt-4 pt-3 border-t border-slate-700">
                            <span className="text-[10px] uppercase font-bold text-slate-400">Profit Margin</span>
                            <div className="w-full bg-slate-700 h-2 rounded-full mt-1 overflow-hidden">
                              <div className={`h-full ${margin > 50 ? 'bg-green-500' : margin > 20 ? 'bg-orange-500' : 'bg-red-500'}`} style={{ width: `${Math.max(0, Math.min(100, margin))}%` }}></div>
                            </div>
                            <p className="text-right text-xs mt-1 font-bold">{margin.toFixed(3)}%</p>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
          ))}
          
          {recipes.filter(r => (recipeCategoryFilter === 'All' || r.category === recipeCategoryFilter)).length === 0 && (
            <div className="p-8 text-center text-slate-500 italic">No recipes found for this category.</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default RecipeBook;