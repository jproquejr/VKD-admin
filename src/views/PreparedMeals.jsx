import React, { useState, useEffect, useMemo } from 'react';
import { Search, ChefHat, Clock, Layers, Filter, Package, X, Check, ShoppingBag, ArrowRight, Trash2, AlertTriangle, CheckSquare, ChevronDown, Download } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload } from '../utils/formatters';

const PreparedMeals = ({ setView, preparedMealsStockPrefill, setPreparedMealsStockPrefill, setProductionPrefill, setWastePrefill }) => {
  const { finishedGoods, recipes, finances, ingredients, comboMeals, recipeCategories, comboCategories } = useInventory();

  const [searchTerm, setSearchTerm] = useState('');
  const [mealsTab, setMealsTab] = useState('Individual Meals');
  
  const [mealCategoryFilter, setMealCategoryFilter] = useState('All');
  const [comboCategoryFilter, setComboCategoryFilter] = useState('All');
  
  const [mealStockFilter, setMealStockFilter] = useState('Available');
  const [comboStockFilter, setComboStockFilter] = useState('Available');

  // --- NEW: BULK ACTIONS & EXPORT STATE ---
  const [bulkMode, setBulkMode] = useState(null); // 'cook' | 'waste' | null
  const [showBulkDropdown, setShowBulkDropdown] = useState(false);
  const [selectedItems, setSelectedItems] = useState([]);

  // Catch Dashboard Prefill Routing
  useEffect(() => {
    if (preparedMealsStockPrefill) {
      setMealStockFilter(preparedMealsStockPrefill);
      setComboStockFilter(preparedMealsStockPrefill);
      if (setPreparedMealsStockPrefill) setPreparedMealsStockPrefill(null); 
    }
  }, [preparedMealsStockPrefill, setPreparedMealsStockPrefill]);

  const calculateRecipeCost = (recipeIngredients) => {
    if (!recipeIngredients) return 0;
    return recipeIngredients.reduce((total, req) => {
      const ing = ingredients.find(i => i.id === req.ingredientId);
      return total + (ing ? (req.amount * ing.unitCost) : 0);
    }, 0);
  };

  const getComboCogs = (combo) => {
      return combo.items.reduce((total, cItem) => {
          if (cItem.type === 'recipe') {
              const r = recipes.find(rec => rec.id === cItem.itemId);
              return total + ((calculateRecipeCost(r?.ingredients) / (r?.servings || 1)) * cItem.quantity);
          } else {
              const i = ingredients.find(ing => ing.id === cItem.itemId);
              return total + ((i?.unitCost || 0) * cItem.quantity);
          }
      }, 0);
  };

  const getComboMaxCombinations = (combo) => {
    if (!combo.items || combo.items.length === 0) return 0;
    let maxCombinations = Infinity;
    
    combo.items.forEach(item => {
       let available = 0;
       if (item.type === 'recipe') {
         const fgItem = finishedGoods.find(fg => fg.recipeId === item.itemId);
         available = fgItem ? fgItem.stock : 0;
       } else {
         const rawItem = ingredients.find(i => i.id === item.itemId);
         available = rawItem ? rawItem.stock : 0;
       }
       const possible = Math.floor(available / item.quantity);
       if (possible < maxCombinations) maxCombinations = possible;
    });
    
    return maxCombinations === Infinity ? 0 : maxCombinations;
  };

  // --- DYNAMIC FILTER LOGIC & BADGE COUNTS ---
  const currentCategories = mealsTab === 'Individual Meals' ? recipeCategories : comboCategories;
  const currentCatFilter = mealsTab === 'Individual Meals' ? mealCategoryFilter : comboCategoryFilter;
  const setCatFilter = mealsTab === 'Individual Meals' ? setMealCategoryFilter : setComboCategoryFilter;
  const currentStockFilter = mealsTab === 'Individual Meals' ? mealStockFilter : comboStockFilter;
  const setStockFilter = mealsTab === 'Individual Meals' ? setMealStockFilter : setComboStockFilter;

  const checkIsExpiring = (item, type) => {
    const now = new Date().getTime();
    if (type === 'individual') {
        if (!item.expiryDate) return false;
        const days = (new Date(item.expiryDate).getTime() - now) / (1000 * 3600 * 24);
        return days <= 2;
    } else {
        let expiring = false;
        (item.items || []).forEach(cItem => {
            if (cItem.type === 'recipe') {
                const fgItem = finishedGoods.find(fg => fg.recipeId === cItem.itemId);
                if (fgItem && fgItem.expiryDate) {
                    const days = (new Date(fgItem.expiryDate).getTime() - now) / (1000 * 3600 * 24);
                    if (days <= 2) expiring = true;
                }
            }
        });
        return expiring;
    }
  };

  // Compute Badges Dynamically based on Active Tab and Search
  const categoryCounts = useMemo(() => {
      const counts = { All: 0 };
      currentCategories.forEach(c => counts[c] = 0);

      (mealsTab === 'Individual Meals' ? finishedGoods : comboMeals).forEach(item => {
          if (!item.name.toLowerCase().includes(searchTerm.toLowerCase())) return;

          let stock = mealsTab === 'Individual Meals' ? (item.stock || 0) : getComboMaxCombinations(item);
          let matchStock = true;

          if (currentStockFilter === 'Available' && stock <= 0) matchStock = false;
          if (currentStockFilter === 'Expiring Soon' && (!checkIsExpiring(item, mealsTab === 'Individual Meals' ? 'individual' : 'combo') || stock <= 0)) matchStock = false;
          if (currentStockFilter === 'Out of Stock' && stock > 0) matchStock = false;

          if (matchStock) {
              counts.All++;
              const cat = item.category || 'Uncategorized';
              if (counts[cat] !== undefined) counts[cat]++;
          }
      });
      return counts;
  }, [finishedGoods, comboMeals, mealsTab, searchTerm, currentStockFilter, currentCategories]);

  const baseItemsForCounts = (mealsTab === 'Individual Meals' ? finishedGoods : comboMeals)
    .filter(item => currentCatFilter === 'All' || item.category === currentCatFilter)
    .filter(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()));

  let availCount = 0;
  let oosCount = 0;
  let expiringCount = 0;

  baseItemsForCounts.forEach(item => {
    let stock = mealsTab === 'Individual Meals' ? (item.stock || 0) : getComboMaxCombinations(item);
    if (stock > 0) {
        availCount++;
        if (checkIsExpiring(item, mealsTab === 'Individual Meals' ? 'individual' : 'combo')) {
            expiringCount++;
        }
    }
    else oosCount++;
  });
  const allCount = availCount + oosCount;

  // Automatically sort Out of Stock items to the bottom of the list
  const sortedItemsForUI = useMemo(() => {
      return [...baseItemsForCounts].sort((a, b) => {
          const stockA = mealsTab === 'Individual Meals' ? (a.stock || 0) : getComboMaxCombinations(a);
          const stockB = mealsTab === 'Individual Meals' ? (b.stock || 0) : getComboMaxCombinations(b);
          
          if (stockA > 0 && stockB <= 0) return -1;
          if (stockA <= 0 && stockB > 0) return 1;
          
          return a.name.localeCompare(b.name);
      });
  }, [baseItemsForCounts, mealsTab]);

  // --- NEW: BULK ACTION & EXPORT FUNCTIONS ---
  const toggleSelection = (id) => {
      setSelectedItems(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleExportCSV = () => {
      const dataToExport = sortedItemsForUI.filter(i => {
          if (currentStockFilter === 'Available') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0;
          if (currentStockFilter === 'Expiring Soon') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0 && checkIsExpiring(i, mealsTab === 'Individual Meals' ? 'individual' : 'combo');
          if (currentStockFilter === 'Out of Stock') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) <= 0;
          return true;
      });

      if (dataToExport.length === 0) {
          alert("No items to export for the current filters.");
          return;
      }

      const isCombo = mealsTab === 'Combo Meals';
      const headers = ['Type', 'Item Name', 'Category', 'Available Stock', isCombo ? 'Est. COGS (PHP)' : 'Unit Cost (PHP)', 'Selling Price (PHP)', 'Status'];
      
      const rows = dataToExport.map(item => {
          const stock = isCombo ? getComboMaxCombinations(item) : (item.stock || 0);
          let cost = 0;
          let sellPrice = isCombo ? (item.sellingPrice || 0) : 0;
          
          if (isCombo) {
              cost = getComboCogs(item);
          } else {
              const recipe = recipes.find(r => r.id === item.recipeId);
              const defaultCost = recipe ? (calculateRecipeCost(recipe.ingredients) / (recipe.servings || 1)) : 0;
              cost = item.unitCost !== undefined ? item.unitCost : defaultCost;
              sellPrice = recipe?.sellingPrice || 0;
          }
          const status = stock > 0 ? 'Available' : 'Out of Stock';

          return [
              `"${isCombo ? 'Combo Meal' : 'Individual Meal'}"`,
              `"${item.name}"`,
              `"${item.category}"`,
              stock,
              cost.toFixed(2),
              sellPrice.toFixed(2),
              `"${status}"`
          ].join(',');
      });

      const csvContent = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `Prepared_Meals_${new Date().toISOString().split('T')[0]}.csv`;
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 pb-24">
      
      {/* --- NEW: TOP ACTION BAR --- */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="relative w-full sm:w-80 shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                  type="text"
                  placeholder="Search meals..."
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-500 focus:bg-white transition-all shadow-sm font-medium text-slate-800"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
              />
          </div>
          <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-auto">
                  <button
                      onClick={() => setShowBulkDropdown(!showBulkDropdown)}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl font-bold shadow-sm hover:bg-slate-50 transition-all text-xs uppercase tracking-widest"
                  >
                      <Layers size={16} className="text-purple-500" /> Bulk Actions <ChevronDown size={14} className="text-slate-400" />
                  </button>
                  {showBulkDropdown && (
                      <div className="absolute right-0 mt-2 w-full sm:w-56 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-20">
                          {mealsTab === 'Individual Meals' && (
                              <button
                                  onClick={() => { setBulkMode('cook'); setShowBulkDropdown(false); setSelectedItems([]); }}
                                  className="w-full text-left px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-3 border-b border-slate-100"
                              >
                                  <ChefHat size={16} className="text-orange-500"/> Select to Cook Batch
                              </button>
                          )}
                          <button
                              onClick={() => { setBulkMode('waste'); setShowBulkDropdown(false); setSelectedItems([]); }}
                              className="w-full text-left px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 flex items-center gap-3"
                          >
                              <AlertTriangle size={16} className="text-red-500"/> Select to Log Waste
                          </button>
                      </div>
                  )}
              </div>
              <button
                  onClick={handleExportCSV}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-700 rounded-xl font-bold shadow-sm hover:bg-slate-50 transition-all text-xs uppercase tracking-widest"
              >
                  <Download size={16} className="text-green-600" /> Export CSV
              </button>
          </div>
      </div>

      {/* Unified Filter Header for Inventory */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between px-6 py-4 border-b border-slate-100 gap-3 sm:gap-6">
              <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-6 w-full">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest w-24 shrink-0 mt-2">Meal Type</span>
                  <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-3 py-1 scrollbar-hide">
                      {['Individual Meals', 'Combo Meals'].map(tab => (
                          <button
                              key={tab}
                              onClick={() => { setMealsTab(tab); setCatFilter('All'); setBulkMode(null); setSelectedItems([]); }}
                              className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 whitespace-nowrap ${
                                  mealsTab === tab 
                                      ? 'bg-blue-600 text-white shadow-sm border-blue-600' 
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                          >
                              {tab === 'Individual Meals' ? 'Individual Dishes and Batches' : 'Assembled Meals'}
                          </button>
                      ))}
                  </div>
              </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-start px-6 py-4 border-b border-slate-100 gap-3 sm:gap-6">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest w-24 shrink-0 mt-2">Stock Status</span>
              <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-3 py-1 scrollbar-hide">
                  <button onClick={() => setStockFilter('Available')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 ${currentStockFilter === 'Available' ? 'bg-green-100/70 border-green-300 text-green-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                     <span className={`w-2 h-2 rounded-full ${currentStockFilter === 'Available' ? 'bg-green-600' : 'bg-green-500'}`}></span>
                     Available
                     <span className={`px-1.5 py-0.5 rounded text-[10px] ${currentStockFilter === 'Available' ? 'bg-green-200/70' : 'bg-slate-100 text-slate-500'}`}>{availCount}</span>
                  </button>
                  
                  <button onClick={() => setStockFilter('Expiring Soon')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 ${currentStockFilter === 'Expiring Soon' ? 'bg-amber-100/70 border-amber-300 text-amber-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                     <span className={`w-2 h-2 rounded-full ${currentStockFilter === 'Expiring Soon' ? 'bg-amber-600' : 'bg-amber-500'}`}></span>
                     Expiring soon
                     <span className={`px-1.5 py-0.5 rounded text-[10px] ${currentStockFilter === 'Expiring Soon' ? 'bg-amber-200/70' : 'bg-slate-100 text-slate-500'}`}>{expiringCount}</span>
                  </button>

                  <button onClick={() => setStockFilter('Out of Stock')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 ${currentStockFilter === 'Out of Stock' ? 'bg-white border-slate-300 text-slate-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                     <span className={`w-2 h-2 rounded-full ${currentStockFilter === 'Out of Stock' ? 'bg-red-600' : 'bg-red-500'}`}></span>
                     Out of stock
                     <span className={`px-1.5 py-0.5 rounded text-[10px] ${currentStockFilter === 'Out of Stock' ? 'bg-slate-200' : 'bg-slate-100 text-slate-500'}`}>{oosCount}</span>
                  </button>

                  <button onClick={() => setStockFilter('All')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 ${currentStockFilter === 'All' ? 'bg-white border-slate-300 text-slate-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                     <span className={`w-2 h-2 rounded-full ${currentStockFilter === 'All' ? 'bg-slate-600' : 'bg-slate-500'}`}></span>
                     All stock
                     <span className={`px-1.5 py-0.5 rounded text-[10px] ${currentStockFilter === 'All' ? 'bg-slate-200' : 'bg-slate-100 text-slate-500'}`}>{allCount}</span>
                  </button>
              </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-start px-6 py-4 gap-3 sm:gap-6">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest w-24 shrink-0 mt-2">Category</span>
              <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 py-1 scrollbar-hide">
                  <button
                     onClick={() => setCatFilter('All')}
                     className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 whitespace-nowrap ${currentCatFilter === 'All' ? 'bg-blue-600 text-white shadow-sm border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                  >
                      All
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ml-1.5 ${currentCatFilter === 'All' ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts['All']}</span>
                  </button>
                  {currentCategories.map(cat => (
                    <button
                      key={cat}
                      onClick={() => setCatFilter(cat)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold transition-all border shrink-0 whitespace-nowrap ${currentCatFilter === cat ? 'bg-blue-600 text-white shadow-sm border-blue-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                    >
                      {cat}
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ml-1.5 ${currentCatFilter === cat ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts[cat] || 0}</span>
                    </button>
                  ))}
              </div>
          </div>
      </div>

      {/* --- ACTIVE MODE BANNER --- */}
      {bulkMode && (
          <div className={`p-4 sm:p-5 rounded-2xl flex justify-between items-center shadow-sm border ${bulkMode === 'cook' ? 'bg-orange-50/80 border-orange-200' : 'bg-red-50/80 border-red-200'}`}>
              <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${bulkMode === 'cook' ? 'bg-orange-100 text-orange-600' : 'bg-red-100 text-red-600'}`}>
                      {bulkMode === 'cook' ? <ChefHat size={20} /> : <AlertTriangle size={20} />}
                  </div>
                  <div>
                      <h3 className={`text-base sm:text-lg font-black leading-tight ${bulkMode === 'cook' ? 'text-orange-900' : 'text-red-900'}`}>
                          {bulkMode === 'cook' ? 'Batch Cook Mode Active' : 'Batch Waste Mode Active'}
                      </h3>
                      <p className={`text-xs font-bold mt-0.5 ${bulkMode === 'cook' ? 'text-orange-700' : 'text-red-700'}`}>
                          Tap the rows below to select items for {bulkMode === 'cook' ? 'production' : 'waste'}.
                      </p>
                  </div>
              </div>
              <button 
                  onClick={() => { setBulkMode(null); setSelectedItems([]); }}
                  className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all shrink-0 ${bulkMode === 'cook' ? 'bg-orange-200/50 text-orange-800 hover:bg-orange-200' : 'bg-red-200/50 text-red-800 hover:bg-red-200'}`}
              >
                  Cancel Selection
              </button>
          </div>
      )}

      {/* Table View (Desktop) */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-visible">
        {mealsTab === 'Combo Meals' && (
           <div className="p-4 border-b border-slate-100 bg-indigo-50/30 flex justify-between items-center">
               <div className="flex items-center gap-2">
                   <Layers className="text-indigo-600" size={20} />
                   <h4 className="font-bold text-slate-800">Combo Meal Assembly Rules</h4>
               </div>
               <p className="text-xs font-medium text-slate-500">Combos are assembled automatically based on component availability.</p>
           </div>
        )}
        <table className="w-full text-left whitespace-nowrap min-w-[1000px]">
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-widest border-b border-slate-100">
            <tr>
              {bulkMode && <th className="px-4 py-4 w-12 text-center"><CheckSquare size={16} className="text-slate-300 mx-auto" /></th>}
              <th className="px-6 py-4">Item Details</th>
              <th className="px-6 py-4">Status / Expiry</th>
              <th className="px-6 py-4 text-right">Selling Price</th>
              <th className="px-6 py-4 text-right">COGS / Margin</th>
              <th className="px-6 py-4 text-right">Calculated Stock</th>
              <th className="px-6 py-4 text-right">Total Inv. Value</th>
              <th className="px-6 py-4 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedItemsForUI.filter(i => {
                    if (currentStockFilter === 'Available') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0;
                    if (currentStockFilter === 'Expiring Soon') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0 && checkIsExpiring(i, mealsTab === 'Individual Meals' ? 'individual' : 'combo');
                    if (currentStockFilter === 'Out of Stock') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) <= 0;
                    return true;
                }).length === 0 ? (
              <tr>
                <td colSpan={bulkMode ? "8" : "7"} className="px-6 py-12 text-center text-slate-400 font-bold italic">No items match your criteria.</td>
              </tr>
            ) : (
              sortedItemsForUI
                .filter(i => {
                    if (currentStockFilter === 'Available') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0;
                    if (currentStockFilter === 'Expiring Soon') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0 && checkIsExpiring(i, mealsTab === 'Individual Meals' ? 'individual' : 'combo');
                    if (currentStockFilter === 'Out of Stock') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) <= 0;
                    return true;
                })
                .map(item => {
                  const isIndividual = mealsTab === 'Individual Meals';
                  const isExpired = isIndividual ? (item.expiryDate && new Date(item.expiryDate) < new Date()) : false; 
                  const recipe = isIndividual ? recipes.find(r => r.id === item.recipeId) : null;
                  const stock = isIndividual ? (item.stock || 0) : getComboMaxCombinations(item);
                  const sellPrice = isIndividual ? (recipe?.sellingPrice || 0) : item.sellingPrice;

                  let cogs = isIndividual ? (calculateRecipeCost(recipe?.ingredients) / (recipe?.servings || 1)) : getComboCogs(item);
                  let margin = sellPrice > 0 ? ((sellPrice - cogs) / sellPrice) * 100 : 0;

                  return (
                    <tr 
                        key={item.id} 
                        className={`hover:bg-slate-50 group transition-colors ${isExpired ? 'bg-red-50/50' : ''} ${bulkMode ? 'cursor-pointer' : ''} ${selectedItems.includes(item.id) ? 'bg-blue-50/30' : ''}`} 
                        onClick={() => bulkMode && toggleSelection(item.id)}
                    >
                      {bulkMode && (
                          <td className="px-4 py-4 text-center">
                              <div className={`w-5 h-5 mx-auto rounded flex items-center justify-center border-2 transition-colors ${selectedItems.includes(item.id) ? 'bg-orange-500 border-orange-500 text-white' : 'bg-white border-slate-300'}`}>
                                  {selectedItems.includes(item.id) && <Check size={14} strokeWidth={3} />}
                              </div>
                          </td>
                      )}
                      <td className="px-6 py-4">
                        <p className="font-bold text-slate-800 text-lg">{item.name}</p>
                        <span className="text-[10px] px-1.5 py-0.5 mt-1 inline-block bg-slate-200 text-slate-600 rounded-md font-bold uppercase">{item.category}</span>
                      </td>
                      <td className="px-6 py-4">
                        {isIndividual ? (
                            <>
                              <span className={`text-xs font-bold flex items-center gap-1 ${isExpired ? 'text-red-600' : 'text-slate-600'}`}>
                                <Clock size={14} />
                                {item.expiryDate || 'N/A'}
                               </span>
                              <p className="text-[9px] text-slate-400 uppercase mt-0.5">Prod: {item.lastProduced ? item.lastProduced.split(',')[0] : 'N/A'}</p>
                            </>
                        ) : (
                            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider flex items-center gap-1">
                              <Layers size={12}/> Based on Components
                            </p>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right font-bold text-slate-700">
                        {formatPHP(sellPrice)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className="font-bold text-slate-700">{formatPHP(cogs)}</p>
                        <p className={`text-[10px] font-black uppercase mt-0.5 tracking-wider ${margin >= 40 ? 'text-green-600' : margin > 20 ? 'text-orange-500' : 'text-red-500'}`}>
                            {margin.toFixed(1)}% Mar
                        </p>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className={`font-black text-2xl ${isExpired ? 'text-red-500' : (stock > 0 ? 'text-blue-800' : 'text-slate-400')}`}>
                          {stock} <span className="text-[10px] text-slate-400 font-normal uppercase">{isIndividual ? 'Portions' : 'Combos'}</span>
                        </p>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className="font-black text-slate-800">{formatPHP(cogs * stock)}</p>
                      </td>
                      <td className="px-6 py-4 text-right">
                          <div className={`flex gap-2 justify-end ${bulkMode ? 'opacity-50 pointer-events-none' : ''}`}>
                              {isIndividual && (
                                  <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (setProductionPrefill && recipe) setProductionPrefill(recipe.id); 
                                        if (setView) setView('production');
                                    }}
                                    className="px-3 py-2 text-slate-600 hover:text-blue-700 hover:bg-blue-50 bg-white border border-slate-200 rounded-xl font-bold text-xs flex items-center gap-2 transition-colors shadow-sm"
                                  >
                                    <ChefHat size={14}/> Cook Batch
                                  </button>
                              )}
                              <button 
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (setWastePrefill) setWastePrefill(item.id); 
                                    if (setView) setView('waste');
                                }}
                                className="px-3 py-2 text-slate-600 hover:text-red-700 hover:bg-red-50 bg-white border border-slate-200 rounded-xl font-bold text-xs flex items-center gap-2 transition-colors shadow-sm"
                              >
                                <AlertTriangle size={14}/> Log Waste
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

      {/* Mobile View (Inventory Tab) */}
      <div className="md:hidden flex flex-col gap-3">
           {mealsTab === 'Combo Meals' && (
               <div className="mx-4 p-4 rounded-2xl border border-slate-200 bg-indigo-50/50 flex justify-between items-center shadow-sm">
                 <div className="flex items-center gap-2">
                     <Layers className="text-indigo-600" size={18} />
                     <h4 className="font-bold text-slate-800 text-sm">Combo Rules Applied</h4>
                 </div>
              </div>
           )}

           {sortedItemsForUI.filter(i => {
                if (currentStockFilter === 'Available') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0;
                if (currentStockFilter === 'Expiring Soon') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0 && checkIsExpiring(i, mealsTab === 'Individual Meals' ? 'individual' : 'combo');
                if (currentStockFilter === 'Out of Stock') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) <= 0;
                return true;
            }).length === 0 ? (
               <div className="mx-4 p-8 text-center text-slate-400 font-bold italic bg-white rounded-xl border border-slate-200">No items match your criteria.</div>
           ) : (
              sortedItemsForUI
                .filter(i => {
                    if (currentStockFilter === 'Available') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0;
                    if (currentStockFilter === 'Expiring Soon') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) > 0 && checkIsExpiring(i, mealsTab === 'Individual Meals' ? 'individual' : 'combo');
                    if (currentStockFilter === 'Out of Stock') return (mealsTab === 'Individual Meals' ? (i.stock || 0) : getComboMaxCombinations(i)) <= 0;
                    return true;
                })
                .map(item => {
                  const isIndividual = mealsTab === 'Individual Meals';
                  const isExpired = isIndividual ? (item.expiryDate && new Date(item.expiryDate) < new Date()) : false;
                  const recipe = isIndividual ? recipes.find(r => r.id === item.recipeId) : null;
                  const stock = isIndividual ? (item.stock || 0) : getComboMaxCombinations(item);
                  const sellPrice = isIndividual ? (recipe?.sellingPrice || 0) : item.sellingPrice;

                  let cogs = isIndividual ? (calculateRecipeCost(recipe?.ingredients) / (recipe?.servings || 1)) : getComboCogs(item);
                  let margin = sellPrice > 0 ? ((sellPrice - cogs) / sellPrice) * 100 : 0;

                  return (
                    <div 
                        key={item.id} 
                        onClick={() => bulkMode && toggleSelection(item.id)}
                        className={`mx-4 p-3.5 rounded-2xl border shadow-sm flex flex-col gap-3 relative transition-all ${isExpired ? 'bg-red-50/50 border-red-100' : 'border-slate-200 bg-white'} ${bulkMode ? 'cursor-pointer' : ''} ${selectedItems.includes(item.id) ? 'ring-2 ring-orange-500 border-orange-500' : ''}`}
                    >
                      {bulkMode && (
                          <div className="absolute top-3 right-3 z-10">
                              <div className={`w-5 h-5 rounded flex items-center justify-center border-2 transition-colors ${selectedItems.includes(item.id) ? 'bg-orange-500 border-orange-500 text-white' : 'bg-white border-slate-300'}`}>
                                  {selectedItems.includes(item.id) && <Check size={14} strokeWidth={3} />}
                              </div>
                          </div>
                      )}
                      
                      <div className="flex justify-between items-start">
                        <div className="min-w-0 pr-8">
                          <h3 className="font-black text-slate-800 text-lg leading-tight truncate">{item.name}</h3>
                          <div className="flex gap-2 mt-1.5 flex-wrap">
                            <span className="text-[10px] px-2 py-0.5 bg-slate-100 text-slate-600 rounded font-black uppercase tracking-wider">{item.category}</span>
                            {isIndividual && <span className={`text-[10px] font-bold flex items-center gap-1 ${isExpired ? 'text-red-600' : 'text-slate-500'}`}><Clock size={10}/> {item.expiryDate}</span>}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-xl font-black leading-none ${isExpired ? 'text-red-500' : (stock > 0 ? 'text-blue-800' : 'text-slate-400')}`}>{stock} <span className="text-[10px] text-slate-400 font-normal uppercase">{isIndividual ? 'PCS' : 'Cmb'}</span></p>
                        </div>
                      </div>

                      {/* Inventory Mode Mobile Data Block - Divider & Contrast Added */}
                      <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-stretch mt-0.5">
                          <div className="flex-1 flex flex-col justify-center">
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Unit Cost</p>
                              <p className="text-sm font-black text-slate-700">{formatPHP(cogs)}</p>
                              <p className={`text-[9px] font-black uppercase tracking-wider mt-1 ${margin >= 40 ? 'text-green-600' : margin > 20 ? 'text-orange-500' : 'text-red-500'}`}>{margin.toFixed(1)}% Mar</p>
                          </div>
                          <div className="w-px bg-slate-200 mx-4 my-1 shrink-0"></div>
                          <div className="flex-1 text-right flex flex-col justify-center">
                              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Selling Price</p>
                              <p className="text-lg font-black text-slate-800 leading-none">{formatPHP(sellPrice)}</p>
                          </div>
                      </div>

                      <div className={`flex gap-2 pt-2 border-t border-slate-100 ${bulkMode ? 'opacity-50 pointer-events-none' : ''}`}>
                           {isIndividual && (
                               <button 
                                  onClick={(e) => {
                                      e.stopPropagation();
                                      if (setProductionPrefill && recipe) setProductionPrefill([recipe.id]);
                                      if (setView) setView('production');
                                  }}
                                  className="flex-1 py-2.5 bg-white border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 rounded-xl transition-all text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-sm"
                                >
                                  <ChefHat size={14}/> Cook
                                </button>
                           )}
                           <button 
                              onClick={(e) => {
                                  e.stopPropagation();
                                  if (setWastePrefill) setWastePrefill([item.id]);
                                  if (setView) setView('waste');
                              }}
                              className="flex-1 py-2.5 bg-white border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 rounded-xl transition-all text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-sm"
                            >
                              <AlertTriangle size={14}/> Waste
                            </button>
                      </div>
                    </div>
                  );
                })
            )}
        </div>

        {/* --- FLOATING PROCEED BAR --- */}
        {bulkMode && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-sm sm:max-w-md bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 p-3 sm:p-4 z-[60] flex justify-between items-center animate-in slide-in-from-bottom-10">
                <div className="flex items-center gap-3 px-2">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${bulkMode === 'cook' ? 'bg-orange-500/20 text-orange-500' : 'bg-red-500/20 text-red-500'}`}>
                        {bulkMode === 'cook' ? <ChefHat size={20} /> : <AlertTriangle size={20} />}
                    </div>
                    <div>
                        <p className="text-[9px] sm:text-[10px] text-slate-400 uppercase font-black tracking-widest">
                            {bulkMode === 'cook' ? 'Cook List' : 'Waste List'}
                        </p>
                        <p className="text-base sm:text-lg font-black text-white leading-none">{selectedItems.length} Items</p>
                    </div>
                </div>
                <button 
                    onClick={() => {
                        if (selectedItems.length === 0) return;
                        if (bulkMode === 'cook') {
                            const recipeIdsToCook = selectedItems.map(itemId => {
                                const fgItem = finishedGoods.find(fg => fg.id === itemId);
                                return fgItem ? fgItem.recipeId : null;
                            }).filter(id => id !== null);
                            
                            if (setProductionPrefill) setProductionPrefill(recipeIdsToCook);
                            if (setView) setView('production');
                        } else {
                            if (setWastePrefill) setWastePrefill(selectedItems);
                            if (setView) setView('waste');
                        }
                    }}
                    disabled={selectedItems.length === 0}
                    className="bg-white text-slate-900 px-5 sm:px-8 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-slate-100 transition-all active:scale-95 disabled:opacity-50 shadow-lg"
                >
                    Proceed
                </button>
            </div>
        )}
    </div>
  );
};

export default PreparedMeals;