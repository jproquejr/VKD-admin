import React, { useState, useMemo, useEffect } from 'react';
import { ChefHat, Activity, PlusCircle, Trash2, PieChart, Calculator, AlertCircle, Search, ChevronDown, ChevronUp, CheckCircle, Package } from 'lucide-react';
import { doc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload, roundTo2 } from '../utils/formatters';
import { getAvailableUnits, getDefaultRecipeUnit, convertToBase } from '../utils/conversions';
import SearchableSelect from '../components/SearchableSelect';

const Production = ({ setView, productionPrefill, setProductionPrefill }) => {
  const { ingredients, recipes, finishedGoods, customConversions, logs = [] } = useInventory();
  
  const [mode, setMode] = useState('production-planner'); // 'production-recipe' | 'production-manual' | 'production-planner'
  
  // State for multiple batches - Starts EMPTY for the new Queue Workflow
  const [recipeLogs, setRecipeLogs] = useState([]);
  
  // State for expanding/collapsing items in the queue
  const [expandedLogId, setExpandedLogId] = useState(null);

  // State for multiple manual items
  const [manualLogs, setManualLogs] = useState([
    { id: Date.now(), ingredientId: '', quantity: '' }
  ]);
  
  // NEW: State for manual portions in Yield Planner
  const [plannerPortions, setPlannerPortions] = useState({});
  const [plannerOrder, setPlannerOrder] = useState([]);

  const [globalNote, setGlobalNote] = useState('');
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false); // NEW: Submission lock

  // --- NEW: TOP 5 BESTSELLERS CALCULATION (Past 7 Days) ---
  const top5Bestsellers = useMemo(() => {
      const sevenDaysAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
      const salesCounts = {};

      logs.forEach(log => {
          const logTime = log.createdAt || new Date(log.timestamp).getTime();
          if ((log.type === 'sold' || log.type === 'combo-sold') && logTime >= sevenDaysAgo) {
              salesCounts[log.itemName] = (salesCounts[log.itemName] || 0) + (parseFloat(log.quantity) || 1);
          }
      });

      return Object.entries(salesCounts)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 5)
          .map(([name]) => name);
  }, [logs]);

  // Helper to add a recipe to the queue
  const addToQueue = (recipeId) => {
    const recipe = recipes.find(r => r.id === recipeId);
    if (recipe) {
      const defaultItems = (recipe.ingredients || []).map((ri, idx) => ({
        id: Date.now() + idx,
        type: ri.type || 'raw',
        ingredientId: ri.ingredientId,
        displayAmount: ri.displayAmount || ri.amount,
        displayUnit: ri.displayUnit || (ri.type === 'prepared' ? 'Portions' : (ingredients.find(i => i.id === ri.ingredientId)?.unit || ''))
      }));

      const newBatch = {
        id: Date.now(),
        recipeId: recipe.id,
        recipe: recipe,
        portions: recipe.servings,
        items: defaultItems
      };

      setRecipeLogs(prev => [...prev, newBatch]);
    }
  };

  // --- CATCH PREFILL FROM INVENTORY ---
  useEffect(() => {
    if (productionPrefill) {
      setMode('production-recipe');
      
      const idsToAdd = Array.isArray(productionPrefill) ? productionPrefill : [productionPrefill];
      
      setRecipeLogs(prevLogs => {
          let updatedLogs = [...prevLogs];
          let lastExpanded = null;

          idsToAdd.forEach((id, index) => {
              const recipe = recipes.find(r => r.id === id);
              if (recipe) {
                  // Map the default ingredients exactly like the standard Add to Queue function
                  const defaultItems = (recipe.ingredients || []).map((ri, idx) => ({
                      id: Date.now() + Math.random() + idx,
                      type: ri.type || 'raw',
                      ingredientId: ri.ingredientId,
                      displayAmount: ri.displayAmount || ri.amount,
                      displayUnit: ri.displayUnit || (ri.type === 'prepared' ? 'Portions' : (ingredients.find(i => i.id === ri.ingredientId)?.unit || ''))
                  }));

                  const newId = Date.now() + Math.random() + index;
                  updatedLogs.push({
                      id: newId,
                      recipeId: recipe.id,
                      recipe: recipe,
                      portions: recipe.servings,
                      items: defaultItems
                  });
                  lastExpanded = newId;
              }
          });
          
          if (lastExpanded) setExpandedLogId(lastExpanded);
          return updatedLogs;
      });

      if (setProductionPrefill) setProductionPrefill(null);
    }
  }, [productionPrefill, recipes, setProductionPrefill, ingredients]);

  // ============================================================================
  // YIELD PLANNER ALGORITHM (Calculates max possible servings based on stock)
  // ============================================================================
  
  // 1. Calculate reserved stock already in the Active Queue + Live Planner Inputs
  const reservedAmounts = useMemo(() => {
    const reservedRaw = {};
    const reservedPrepared = {};
    
    // Account for items already in the actual production queue
    recipeLogs.forEach(batch => {
      batch.items.forEach(item => {
        if (item.ingredientId && item.displayAmount) {
          if (item.type === 'prepared') {
             reservedPrepared[item.ingredientId] = (reservedPrepared[item.ingredientId] || 0) + parseFloat(item.displayAmount);
          } else {
             const targetIng = ingredients.find(i => i.id === item.ingredientId);
             if (targetIng) {
               const baseAmt = convertToBase(item.displayAmount, item.displayUnit, targetIng.unit, customConversions);
               reservedRaw[item.ingredientId] = (reservedRaw[item.ingredientId] || 0) + baseAmt;
             }
          }
        }
      });
    });

    // Account for numbers currently being typed into the Yield Planner (Live Typing)
    Object.entries(plannerPortions).forEach(([recipeId, val]) => {
        const typedPortions = parseFloat(val);
        if (!isNaN(typedPortions) && typedPortions > 0) {
            const recipe = recipes.find(r => r.id === recipeId);
            if (recipe && recipe.ingredients) {
                recipe.ingredients.forEach(ri => {
                    const ratio = typedPortions / (recipe.servings || 1);
                    const rawAmt = parseFloat(ri.displayAmount || ri.amount) || 0;
                    const scaledAmt = rawAmt * ratio;

                    if (ri.type === 'prepared') {
                       reservedPrepared[ri.ingredientId] = (reservedPrepared[ri.ingredientId] || 0) + scaledAmt;
                    } else {
                       const ing = ingredients.find(i => i.id === ri.ingredientId);
                       if (ing) {
                           const baseAmt = convertToBase(scaledAmt, ri.displayUnit || ing.unit, ing.unit, customConversions);
                           reservedRaw[ri.ingredientId] = (reservedRaw[ri.ingredientId] || 0) + baseAmt;
                       }
                    }
                });
            }
        }
    });

    return { raw: reservedRaw, prep: reservedPrepared };
  }, [recipeLogs, plannerPortions, ingredients, recipes, customConversions]);

  // 2. Project yields based on remaining (Effective) stock
  const yieldProjections = useMemo(() => {
    return recipes.map(recipe => {
        let maxServings = Infinity;
        let rawMaxServings = Infinity;
        let bottleneck = null;

        if (!recipe.ingredients || recipe.ingredients.length === 0) {
            return { ...recipe, maxServings: 0, rawMaxServings: 0, bottleneck: 'No ingredients defined' };
        }

        for (const req of recipe.ingredients) {
            const isPrep = req.type === 'prepared';
            const subRecipe = isPrep ? recipes.find(r => r.id === req.ingredientId) : null;
            const targetItem = isPrep ? finishedGoods.find(i => i.recipeId === req.ingredientId || i.id === req.ingredientId) : ingredients.find(i => i.id === req.ingredientId);
            
            const reserved = isPrep ? (reservedAmounts.prep[req.ingredientId] || 0) : (reservedAmounts.raw[req.ingredientId] || 0);
            const stock = targetItem ? (targetItem.stock || 0) : 0;
            const effectiveStock = stock - reserved;
            
            let queueReserved = 0;
            recipeLogs.forEach(batch => {
                batch.items.forEach(item => {
                    if (item.ingredientId === req.ingredientId && item.displayAmount && item.type === req.type) {
                        if (isPrep) {
                            queueReserved += parseFloat(item.displayAmount);
                        } else {
                            queueReserved += convertToBase(item.displayAmount, item.displayUnit, targetItem?.unit || '', customConversions);
                        }
                    }
                });
            });
            const rawEffectiveStock = stock - queueReserved;

            if (!targetItem && !subRecipe && isPrep) {
                maxServings = 0;
                rawMaxServings = 0;
                bottleneck = 'Unknown Sub-Recipe';
                break;
            }

            if (!targetItem && !isPrep) {
                maxServings = 0;
                rawMaxServings = 0;
                bottleneck = 'Unknown Item';
                break;
            }

            const itemName = isPrep ? (targetItem?.name || subRecipe?.name || 'Unknown Prep') : (targetItem?.name || 'Unknown Item');
            const baseRequiredForStandardBatch = isPrep ? parseFloat(req.displayAmount || req.amount) : convertToBase(req.displayAmount || req.amount, req.displayUnit || targetItem.unit, targetItem.unit, customConversions);
            const baseRequiredPerServing = baseRequiredForStandardBatch / (recipe.servings || 1);

            if (baseRequiredPerServing === 0) continue;

            const possibleServings = effectiveStock / baseRequiredPerServing;
            if (possibleServings < maxServings) {
                maxServings = possibleServings;
                bottleneck = itemName;
            }

            const rawPossible = rawEffectiveStock / baseRequiredPerServing;
            if (rawPossible < rawMaxServings) {
                rawMaxServings = rawPossible;
            }
        }

        maxServings = maxServings === Infinity || maxServings < 0 ? 0 : Math.floor(maxServings * 10) / 10;
        rawMaxServings = rawMaxServings === Infinity || rawMaxServings < 0 ? 0 : Math.floor(rawMaxServings * 10) / 10;

        return {
            ...recipe,
            maxServings,
            rawMaxServings,
            bottleneck
        };
    }); 
  }, [recipes, ingredients, finishedGoods, customConversions, reservedAmounts, recipeLogs]);

  // 3. Lock the sort order to prevent jumping while typing
  useEffect(() => {
    if (mode === 'production-planner') {
      const sortedIds = [...yieldProjections].sort((a,b) => b.rawMaxServings - a.rawMaxServings).map(r => r.id);
      setPlannerOrder(sortedIds);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, recipeLogs.length]); 

  const handleCookFromPlanner = (projectedRecipe, manualPortions) => {
    // If manualPortions is provided, use it; otherwise use max yield fallback
    const targetPortions = manualPortions ? parseFloat(manualPortions) : (projectedRecipe.maxServings > 0 ? projectedRecipe.maxServings : projectedRecipe.servings);
    
    if (isNaN(targetPortions) || targetPortions <= 0) return;

    const ratio = targetPortions / (projectedRecipe.servings || 1);

    const newBatch = {
        id: Date.now(),
        recipeId: projectedRecipe.id,
        recipe: projectedRecipe,
        portions: targetPortions,
        items: projectedRecipe.ingredients.map((ing, idx) => {
            const rawAmount = parseFloat(ing.displayAmount || ing.amount) || 0;
            return {
                id: Date.now() + idx,
                type: ing.type || 'raw',
                ingredientId: ing.ingredientId,
                displayAmount: rawAmount ? roundTo2(rawAmount * ratio) : '',
                displayUnit: ing.displayUnit || (ing.type === 'prepared' ? 'Portions' : (ingredients.find(i => i.id === ing.ingredientId)?.unit || ''))
            };
        })
    };

    setRecipeLogs(prev => [...prev, newBatch]);
    
    // Clear temporary planner state for this recipe after moving to queue
    setPlannerPortions(prev => {
        const next = {...prev};
        delete next[projectedRecipe.id];
        return next;
    });
  };

  // ============================================================================
  // EXISTING HELPERS & LOGIC
  // ============================================================================
  const calculateRecipeCost = (recipeIngredients) => {
    if (!recipeIngredients) return 0;
    return recipeIngredients.reduce((total, req) => {
      if (req.type === 'prepared') {
        const subRecipe = recipes.find(r => r.id === req.ingredientId);
        if (subRecipe) {
          const subCost = calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1);
          return total + ((req.displayAmount || req.amount) * subCost);
        }
        return total;
      } else {
        // Dynamic Live Conversion for fallback COGS
        const ing = ingredients.find(i => i.id === req.ingredientId);
        if (ing) {
            const currentBaseAmt = convertToBase(req.displayAmount || req.amount, req.displayUnit || ing.unit, ing.unit, customConversions);
            return total + (currentBaseAmt * ing.unitCost);
        }
        return total;
      }
    }, 0);
  };

  const resetLogForm = () => {
    setRecipeLogs([]);
    setManualLogs([{ id: Date.now(), ingredientId: '', quantity: '' }]);
    setGlobalNote('');
  };

  const handleReviewClick = (e) => {
    if (e) e.preventDefault(); 
    if (mode === 'production-recipe') {
      const validBatches = recipeLogs.filter(b => b.recipe && parseFloat(b.portions) > 0 && b.items.length > 0);
      if (validBatches.length === 0) {
        alert("Please complete at least one valid recipe batch.");
        return;
      }
    } else if (mode === 'production-manual') {
      const validLogs = manualLogs.filter(log => log.ingredientId && parseFloat(log.quantity) > 0);
      if (validLogs.length === 0) {
        alert("Please complete at least one valid ingredient usage log.");
        return;
      }
    }
    setShowReviewModal(true);
  };

  const handleConfirmTransaction = async () => {
    if (isSubmitting) return; // Prevent double-firing
    setIsSubmitting(true);
    
    try {
        if (mode === 'production-recipe') {
          await handleStagedProduction();
        } else if (mode === 'production-manual') {
          await handleManualLog();
        }
        setShowReviewModal(false);
    } finally {
        setIsSubmitting(false); // Release the lock
    }
  };

  const handleManualLog = async () => {
    const validLogs = manualLogs.filter(log => log.ingredientId && parseFloat(log.quantity) > 0);
    if (validLogs.length === 0) return;

    try {
      for (const log of validLogs) {
        const qty = parseFloat(log.quantity);
        const ingredient = ingredients.find(i => i.id === log.ingredientId);
        if (!ingredient) continue;

        await updateDoc(doc(db, 'ingredients', ingredient.id), cleanPayload({
          stock: Math.max(0, (ingredient.stock || 0) - qty)
        }));

        await addDoc(collection(db, 'logs'), cleanPayload({
          createdAt: Date.now(),
          timestamp: new Date().toLocaleString(),
          itemName: ingredient.name,
          type: 'manual-usage',
          quantity: qty,
          unit: ingredient.unit,
          cogsValue: qty * (ingredient.unitCost || 0), // DATA INJECTION: Cost breakdown
          note: globalNote
        }));
      }

      resetLogForm();
      setView('history');
    } catch (error) {
      console.error("Error saving manual logs:", error);
    }
  };

  const handleStagedProduction = async () => {
    const validBatches = recipeLogs.filter(b => b.recipe && parseFloat(b.portions) > 0 && b.items.length > 0);
    if (validBatches.length === 0) return;

    try {
      for (const batch of validBatches) {
        const portions = parseFloat(batch.portions);
        const expiryDate = new Date(Date.now() + (batch.recipe.shelfLife * 24 * 60 * 60 * 1000)).toLocaleDateString();
        let dynamicBatchCost = 0;

        // 1. Deduct raw ingredients and prepared meals
        for (const item of batch.items) {
          if (!item.ingredientId || !item.displayAmount) continue;
          
          if (item.type === 'prepared') {
            const targetFG = finishedGoods.find(fg => fg.recipeId === item.ingredientId || fg.id === item.ingredientId);
            const subQty = parseFloat(item.displayAmount);
            
            // Fallback cost calculation if FG doesn't exist yet
            const subRecipe = recipes.find(r => r.id === item.ingredientId);
            const defaultCost = subRecipe ? (calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1)) : 0;
            const costPerServing = targetFG?.unitCost !== undefined ? targetFG.unitCost : defaultCost;
            
            const itemCost = subQty * costPerServing;
            dynamicBatchCost += itemCost;

            if (targetFG) {
              await updateDoc(doc(db, 'finishedGoods', targetFG.id), cleanPayload({
                stock: Math.max(0, (targetFG.stock || 0) - subQty)
              }));
            }

            await addDoc(collection(db, 'logs'), cleanPayload({
              createdAt: Date.now(),
              timestamp: new Date().toLocaleString(),
              itemName: targetFG?.name || subRecipe?.name || 'Unknown Prep',
              type: 'production-usage',
              quantity: subQty,
              unit: 'portions',
              cogsValue: itemCost,
              note: `Used for batch of ${batch.recipe.name} (Yield: ${portions} portions)`
            }));
            
          } else {
            const targetIng = ingredients.find(i => i.id === item.ingredientId);
            if (targetIng) {
              const baseUnitAmount = convertToBase(item.displayAmount, item.displayUnit, targetIng.unit, customConversions);
              const itemCost = baseUnitAmount * targetIng.unitCost;
              dynamicBatchCost += itemCost;

              await updateDoc(doc(db, 'ingredients', targetIng.id), cleanPayload({
                stock: Math.max(0, (targetIng.stock || 0) - baseUnitAmount)
              }));

              await addDoc(collection(db, 'logs'), cleanPayload({
                createdAt: Date.now(),
                timestamp: new Date().toLocaleString(),
                itemName: targetIng.name,
                type: 'production',
                quantity: baseUnitAmount,
                unit: targetIng.unit,
                cogsValue: itemCost,
                note: `Used for batch of ${batch.recipe.name} (Yield: ${portions} portions)`
              }));
            }
          }
        }

        // 2. Add Finished Goods
        const costPerServing = dynamicBatchCost / portions;
        const existingFG = finishedGoods.find(item => item.recipeId === batch.recipe.id);

        if (existingFG) {
          const currentStock = existingFG.stock || 0;
          const currentCost = existingFG.unitCost || (calculateRecipeCost(batch.recipe.ingredients) / batch.recipe.servings);
          const newUnitCost = ((currentStock * currentCost) + dynamicBatchCost) / (currentStock + portions);

          await updateDoc(doc(db, 'finishedGoods', existingFG.id), cleanPayload({
            stock: currentStock + portions,
            lastProduced: new Date().toLocaleString(),
            expiryDate: expiryDate,
            unitCost: newUnitCost
          }));
        } else {
          await addDoc(collection(db, 'finishedGoods'), cleanPayload({
            recipeId: batch.recipe.id,
            name: batch.recipe.name,
            category: batch.recipe.category,
            stock: portions,
            lastProduced: new Date().toLocaleString(),
            expiryDate: expiryDate,
            unitCost: costPerServing
          }));
        }

        // 3. Log the production success
        await addDoc(collection(db, 'logs'), cleanPayload({
            createdAt: Date.now(),
            timestamp: new Date().toLocaleString(),
            itemName: batch.recipe.name,
            type: 'production-recipe',
            quantity: portions,
            unit: 'portions',
            cogsValue: dynamicBatchCost, // DATA INJECTION: For Batch Cost summary visibility
            note: `Produced ${portions} portions. Dynamic Batch Cost: ${formatPHP(dynamicBatchCost)}. ${globalNote}`
        }));
      }

      resetLogForm();
      setView('history');
    } catch (error) {
      console.error("Error running staged production:", error);
    }
  };

  const handleStagingPortionsChange = (batchIndex, val) => {
    const newPortions = parseFloat(val);
    const newLogs = [...recipeLogs];
    const prevPortions = parseFloat(newLogs[batchIndex].portions) || 1;
    
    if (isNaN(newPortions) || newPortions <= 0) {
        newLogs[batchIndex].portions = val;
        setRecipeLogs(newLogs);
        return;
    }
    
    const ratio = newPortions / prevPortions;
    newLogs[batchIndex].portions = val;
    newLogs[batchIndex].items = newLogs[batchIndex].items.map(item => {
        const newAmt = item.displayAmount ? (parseFloat(item.displayAmount) * ratio) : 0;
        return { ...item, displayAmount: newAmt ? roundTo2(newAmt) : '' };
    });
    setRecipeLogs(newLogs);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
        
        {/* --- THREE WAY TOGGLE --- */}
        <div className="flex bg-slate-200 p-1 sm:p-1.5 rounded-xl sm:rounded-2xl mb-6 sm:mb-8 shrink-0 w-full max-w-4xl mx-auto shadow-inner border border-slate-300 overflow-x-auto">
            <button 
              type="button"
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all whitespace-nowrap shrink-0 ${mode === 'production-planner' ? 'bg-white text-orange-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setMode('production-planner')}
            >
              Yield Planner
            </button>
            <button 
              type="button"
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all whitespace-nowrap shrink-0 ${mode === 'production-recipe' ? 'bg-white text-orange-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setMode('production-recipe')}
            >
              Production
            </button>
            <button 
              type="button"
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all whitespace-nowrap shrink-0 ${mode === 'production-manual' ? 'bg-white text-orange-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
              onClick={() => setMode('production-manual')}
            >
              Manual Usage
            </button>
        </div>

        {/* =========================================================================
            YIELD PLANNER FLOW (INTERACTIVE)
           ========================================================================= */}
        {mode === 'production-planner' && (
            <div className="space-y-6 max-w-4xl mx-auto">
               <div className="bg-orange-50 border border-orange-100 p-5 rounded-2xl flex items-start gap-4">
                  <Calculator className="text-orange-500 shrink-0 mt-1" size={24} />
                  <div>
                      <h4 className="font-black text-slate-800 text-sm uppercase tracking-widest">Interactive Projection</h4>
                      <p className="text-sm text-slate-600 mt-1">Available portions automatically decrease as you add recipes to your queue or type manually. Adjust portions manually or add the maximum possible batch.</p>
                  </div>
               </div>

               <div className="space-y-3">
                  {plannerOrder.map(id => yieldProjections.find(p => p.id === id)).filter(Boolean).map(proj => {
                     const typedVal = parseFloat(plannerPortions[proj.id]);
                     const isExceedingRaw = !isNaN(typedVal) && typedVal > proj.rawMaxServings;

                     return (
                     <div key={proj.id} className={`p-4 rounded-2xl border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-all ${proj.maxServings > 0 ? 'bg-white border-slate-200 shadow-sm hover:border-orange-300' : 'bg-slate-50 border-slate-100 opacity-60'}`}>
                        
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                                <h5 className="font-black text-slate-800 text-lg truncate leading-none">{proj.name}</h5>
                                {top5Bestsellers.includes(proj.name) && (
                                    <span className="animate-pulse shrink-0 bg-red-100 text-red-600 border border-red-200 text-[8px] sm:text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full shadow-sm">
                                        🔥 Top 5 in 7 Days
                                    </span>
                                )}
                            </div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest leading-none">{proj.category}</p>
                        </div>

                        <div className="flex items-center gap-3 w-full sm:w-auto relative">
                            <div className="flex flex-col items-start sm:items-end flex-1 sm:flex-none">
                                <span className={`text-2xl font-black leading-none ${proj.maxServings > 0 ? 'text-green-600' : 'text-red-500'}`}>{proj.maxServings} <span className="text-sm font-bold opacity-50 uppercase tracking-widest">Available</span></span>
                                {proj.bottleneck && (
                                   <span className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mt-1">
                                      <AlertCircle size={10} className={proj.maxServings === 0 ? 'text-red-500' : 'text-orange-500'}/> 
                                      Limited by: {proj.bottleneck}
                                   </span>
                                )}
                            </div>

                            {/* PORTION ADJUSTMENT INPUT */}
                            <div className="flex items-center bg-slate-100 p-1.5 rounded-xl gap-2 relative">
                                {isExceedingRaw && (
                                    <div className="absolute -top-7 right-0 whitespace-nowrap text-[10px] font-black text-red-500 bg-red-50 px-2 py-1 rounded-md flex items-center gap-1 border border-red-100 shadow-sm animate-in fade-in zoom-in z-10">
                                        <AlertCircle size={10} /> Max capacity: {proj.rawMaxServings}
                                    </div>
                                )}
                                <input 
                                    type="number"
                                    className="w-16 p-2 rounded-lg border-none focus:ring-0 text-sm font-black bg-white shadow-sm"
                                    placeholder="Qty"
                                    value={plannerPortions[proj.id] || ''}
                                    onChange={(e) => setPlannerPortions({...plannerPortions, [proj.id]: e.target.value})}
                                />
                                <button 
                                  onClick={() => handleCookFromPlanner(proj, plannerPortions[proj.id])}
                                  disabled={proj.maxServings === 0 && !plannerPortions[proj.id]}
                                  className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all shrink-0 ${proj.maxServings > 0 || plannerPortions[proj.id] ? 'bg-orange-600 text-white hover:bg-orange-700 shadow-sm active:scale-95' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
                                >
                                  Add
                                </button>
                                <button 
                                  onClick={() => handleCookFromPlanner(proj)}
                                  disabled={proj.maxServings <= 0}
                                  className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all shrink-0 border-2 ${proj.maxServings > 0 ? 'border-orange-600 text-orange-600 hover:bg-orange-50' : 'border-slate-200 text-slate-300 cursor-not-allowed'}`}
                                >
                                  Max
                                </button>
                            </div>
                        </div>
                     </div>
                  )})}
               </div>
            </div>
        )}


        {/* =========================================================================
            FORMS (RECIPE BASE OR MANUAL USAGE)
           ========================================================================= */}
        {(mode === 'production-recipe' || mode === 'production-manual') && (
          <form onSubmit={handleReviewClick} className="space-y-6 max-w-4xl mx-auto">
              
            {/* --- MANUAL USAGE --- */}
            {mode === 'production-manual' && (
              <>
              <div className="space-y-4">
                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                   <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Target Ingredients</label>
                   <button 
                      type="button"
                      onClick={() => setManualLogs([...manualLogs, { id: Date.now() + Math.random(), ingredientId: '', quantity: '' }])}
                      className="text-[10px] font-black text-orange-600 uppercase tracking-widest flex items-center gap-1 hover:bg-orange-50 px-3 py-1.5 rounded-lg transition-colors border border-orange-100 bg-white shadow-sm"
                   >
                      <PlusCircle size={14}/> Add Item
                   </button>
                </div>

                {manualLogs.map((log, index) => {
                  const selectedIngredient = ingredients.find(i => i.id === log.ingredientId);
                  const isStockInsufficient = selectedIngredient && (selectedIngredient.stock || 0) < parseFloat(log.quantity || 0);

                  return (
                    <div key={log.id} className={`grid grid-cols-1 sm:grid-cols-12 gap-4 p-4 rounded-2xl border items-start sm:items-center relative transition-all shadow-sm ${isStockInsufficient ? 'bg-red-50/50 border-red-200' : 'bg-white border-slate-100'}`} style={{ zIndex: 35 - index }}>
                      <div className="sm:col-span-7">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1">Ingredient</label>
                        <SearchableSelect 
                          required
                          buttonClassName={`w-full p-3 rounded-xl bg-slate-50 border outline-none transition-all text-sm ${isStockInsufficient ? 'border-red-300 focus:border-red-500' : 'border-slate-100 focus:border-orange-500'}`}
                          value={log.ingredientId}
                          options={ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `${i.stock} ${i.unit} left` }))}
                          placeholder="Search Item..."
                          onChange={(newVal) => {
                            const newLogs = [...manualLogs];
                            newLogs[index].ingredientId = newVal;
                            setManualLogs(newLogs);
                          }}
                        />
                      </div>
                      <div className="sm:col-span-4 relative">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-1 flex justify-between">
                          Quantity Used
                          {isStockInsufficient && <span className="text-red-500">Not Enough Stock!</span>}
                        </label>
                        <input 
                          type="number" 
                          step="any"
                          className={`w-full p-3 pr-16 rounded-xl bg-slate-50 border outline-none transition-all font-bold ${isStockInsufficient ? 'border-red-400 focus:border-red-500 text-red-600' : 'border-slate-100 focus:border-orange-500'}`}
                          required
                          placeholder="Qty"
                          value={log.quantity}
                          onChange={(e) => {
                            const newLogs = [...manualLogs];
                            newLogs[index].quantity = e.target.value;
                            setManualLogs(newLogs);
                          }}
                        />
                        <div className={`absolute right-3 bottom-3 text-[10px] font-black uppercase pointer-events-none truncate max-w-[50px] ${isStockInsufficient ? 'text-red-400' : 'text-slate-400'}`}>
                            {selectedIngredient?.unit || 'Unit'}
                        </div>
                      </div>
                      <div className="sm:col-span-1 flex justify-end mt-4 sm:mt-0">
                         <button 
                            type="button"
                            onClick={() => {
                              if (manualLogs.length === 1) return;
                              setManualLogs(manualLogs.filter((_, i) => i !== index));
                            }}
                            className="p-3 text-slate-400 hover:text-red-500 hover:bg-red-50 bg-white border border-slate-200 rounded-xl transition-colors shadow-sm mt-5"
                         >
                            <Trash2 size={18} />
                         </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 pt-4 border-t border-slate-100">
                <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Usage Note</label>
                <textarea 
                  className="w-full p-4 rounded-2xl bg-white border border-slate-100 outline-none focus:border-orange-500 transition-all shadow-sm"
                  rows="2"
                  placeholder="e.g. Lunch Rush, Used extra sugar across batches because..."
                  value={globalNote}
                  onChange={(e) => setGlobalNote(e.target.value)}
                ></textarea>
              </div>

              <div className="pt-6 flex flex-col sm:flex-row gap-4 sm:gap-6">
                <button type="button" onClick={() => setView('dashboard')} className="w-full sm:flex-1 py-4 font-black text-slate-400 uppercase tracking-widest text-sm hover:text-slate-600 transition-colors">Cancel</button>
                <button type="submit" className={`w-full sm:flex-1 py-4 rounded-2xl text-white font-black uppercase tracking-widest shadow-xl transition-all active:scale-95 bg-orange-600 hover:bg-orange-700`}>
                  Review and Confirm
                </button>
              </div>
              </>
            )}

            {/* --- RECIPE QUEUE WORKFLOW --- */}
            {mode === 'production-recipe' && (
              <div className="space-y-6">
                
                {/* --- QUEUE SEARCH BAR --- */}
                <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Add Recipe to Production Queue</label>
                  <SearchableSelect 
                    options={recipes.map(r => ({ value: r.id, label: r.name, subLabel: `Yields ${r.servings} portions` }))}
                    placeholder="-- Search recipe to add --"
                    onChange={(id) => addToQueue(id)}
                    buttonClassName="w-full p-4 bg-slate-50 rounded-2xl border-transparent focus:border-orange-500 transition-all"
                  />
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                   <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Active Production Queue ({recipeLogs.length})</label>
                </div>

                {recipeLogs.length === 0 ? (
                    <div className="p-12 text-center bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200">
                      <Search className="mx-auto text-slate-300 mb-2" size={32} />
                      <p className="text-slate-400 font-bold">Queue is empty. Search a recipe or use Yield Planner.</p>
                    </div>
                ) : (
                  recipeLogs.map((batch, batchIndex) => {
                      const isExpanded = expandedLogId === batch.id;
                      let stagedBatchCost = 0;
                      batch.items.forEach(item => {
                          if (item.ingredientId && item.displayAmount) {
                              if (item.type === 'prepared') {
                                  const subFG = finishedGoods.find(fg => fg.recipeId === item.ingredientId || fg.id === item.ingredientId);
                                  const subRecipe = recipes.find(r => r.id === item.ingredientId);
                                  const subQty = parseFloat(item.displayAmount);
                                  if (subFG || subRecipe) {
                                      const defaultCost = subRecipe ? (calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1)) : 0;
                                      const costPerServing = subFG?.unitCost !== undefined ? subFG.unitCost : defaultCost;
                                      stagedBatchCost += (subQty * costPerServing);
                                  }
                              } else {
                                  const ing = ingredients.find(i => i.id === item.ingredientId);
                                  if (ing) {
                                      const baseQty = convertToBase(item.displayAmount, item.displayUnit, ing.unit, customConversions);
                                      stagedBatchCost += (baseQty * ing.unitCost);
                                  }
                              }
                          }
                      });
                      const stagedCostPerServing = stagedBatchCost / (parseFloat(batch.portions) || 1);

                      return (
                        <div key={batch.id} className={`rounded-3xl border transition-all overflow-hidden ${isExpanded ? 'bg-slate-50 border-slate-300 shadow-md' : 'bg-white border-slate-200 shadow-sm hover:border-orange-300'}`}>
                          
                          {/* --- CONDENSED QUEUE CARD --- */}
                          <div 
                              onClick={() => setExpandedLogId(isExpanded ? null : batch.id)}
                              className="p-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 cursor-pointer"
                          >
                              <div className="flex items-center gap-4 min-w-0">
                                  <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                                      <ChefHat size={24} />
                                  </div>
                                  <div className="min-w-0">
                                      <h3 className="font-black text-slate-800 text-lg leading-tight truncate">{batch.recipe?.name}</h3>
                                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{batch.recipe?.category}</p>
                                      <div className="flex items-center gap-1.5 mt-1">
                                          <span className="text-[10px] font-black text-orange-600 uppercase tracking-widest bg-orange-50 px-2 py-0.5 rounded-full border border-orange-100">
                                            {batch.portions} Portions Planned
                                          </span>
                                          <span className="text-[9px] font-bold text-slate-400 flex items-center gap-1">
                                            • {isExpanded ? 'Hide' : 'View'} Details {isExpanded ? <ChevronUp size={10}/> : <ChevronDown size={10}/>}
                                          </span>
                                      </div>
                                  </div>
                              </div>
                              <div className="flex items-center gap-6 w-full sm:w-auto border-t sm:border-t-0 pt-4 sm:pt-0">
                                  <div className="text-right flex-1 sm:flex-none">
                                      <p className="text-[10px] font-black text-slate-300 uppercase">Cost Summary</p>
                                      <p className="text-[11px] font-bold text-slate-700">{formatPHP(stagedBatchCost)} total • {formatPHP(stagedCostPerServing)}/ea</p>
                                  </div>
                                  <div className="text-slate-300">
                                      {isExpanded ? <ChevronUp size={20}/> : <ChevronDown size={20}/>}
                                  </div>
                              </div>
                          </div>

                          {/* --- EXPANDED EDIT MODE --- */}
                          {isExpanded && (
                            <div className="p-6 pt-0 space-y-6 animate-in slide-in-from-top-2">
                              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm relative">
                                  <div className="absolute top-0 left-0 w-1.5 h-full bg-orange-400 rounded-l-2xl"></div>
                                  
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                      <div className="space-y-2">
                                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest text-orange-600">Target Portions (Yield)</label>
                                          <input 
                                              type="number" 
                                              step="any"
                                              min="0.1"
                                              required
                                              className="w-full p-4 rounded-2xl bg-slate-50 border-2 border-orange-200 outline-none focus:border-orange-500 focus:bg-white transition-all font-black text-xl text-slate-800"
                                              value={batch.portions}
                                              onChange={(e) => handleStagingPortionsChange(batchIndex, e.target.value)}
                                          />
                                      </div>
                                  </div>

                                  <div className="space-y-3 pt-4">
                                      <div className="flex justify-between items-end">
                                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Required Ingredients</label>
                                          <button 
                                              type="button"
                                              onClick={() => {
                                                  const newLogs = [...recipeLogs];
                                                  newLogs[batchIndex].items.push({ id: Date.now() + Math.random(), type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' });
                                                  setRecipeLogs(newLogs);
                                              }}
                                              className="text-[10px] font-black text-blue-600 uppercase tracking-widest flex items-center gap-1 hover:bg-blue-50 px-2 py-1 rounded transition-colors"
                                          >
                                              <PlusCircle size={12}/> Substitute
                                          </button>
                                      </div>
                                      
                                      <div className="space-y-2 max-h-[350px] overflow-y-auto pr-2 pb-40 custom-scrollbar">
                                          {batch.items.map((item, itemIndex) => {
                                              let isStockInsufficient = false;
                                              let availableUnits = [];
                                              
                                              if (item.type === 'prepared') {
                                                  const subFG = finishedGoods.find(fg => fg.recipeId === item.ingredientId || fg.id === item.ingredientId);
                                                  isStockInsufficient = (subFG?.stock || 0) < parseFloat(item.displayAmount || 0);
                                              } else {
                                                  const selectedIngredient = ingredients.find(i => i.id === item.ingredientId);
                                                  availableUnits = selectedIngredient ? getAvailableUnits(selectedIngredient.unit, customConversions) : [];
                                                  const baseQtyRequired = (selectedIngredient && item.displayAmount) ? convertToBase(item.displayAmount, item.displayUnit, selectedIngredient.unit, customConversions) : 0;
                                                  isStockInsufficient = selectedIngredient && (selectedIngredient.stock || 0) < baseQtyRequired;
                                              }

                                              return (
                                                  <div 
                                                      key={item.id} 
                                                      style={{ zIndex: 50 - itemIndex }}
                                                      className={`flex flex-col gap-2 sm:flex-row p-2 rounded-lg border relative group transition-all items-start sm:items-center ${isStockInsufficient ? 'bg-red-50/50 border-red-200' : 'bg-slate-50 border-slate-200'}`}
                                                  >
                                                      {/* --- NEW: RAW VS PREP TOGGLE --- */}
                                                      <div className="flex p-1 bg-slate-100 rounded-lg shrink-0 w-full sm:w-auto">
                                                          <button 
                                                              type="button"
                                                              className={`flex-1 sm:flex-none px-3 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${item.type === 'raw' ? 'bg-white text-orange-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                                              onClick={() => {
                                                                  const newLogs = [...recipeLogs];
                                                                  newLogs[batchIndex].items[itemIndex] = { ...item, type: 'raw', ingredientId: '', displayAmount: '', displayUnit: '' };
                                                                  setRecipeLogs(newLogs);
                                                              }}
                                                          >
                                                              Raw
                                                          </button>
                                                          <button 
                                                              type="button"
                                                              className={`flex-1 sm:flex-none px-3 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all ${item.type === 'prepared' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                                              onClick={() => {
                                                                  const newLogs = [...recipeLogs];
                                                                  newLogs[batchIndex].items[itemIndex] = { ...item, type: 'prepared', ingredientId: '', displayAmount: '', displayUnit: 'Portions' };
                                                                  setRecipeLogs(newLogs);
                                                              }}
                                                          >
                                                              Prep
                                                          </button>
                                                      </div>

                                                      <div className="flex-1 min-w-0 z-20 w-full sm:w-auto">
                                                          <SearchableSelect 
                                                              required
                                                              buttonClassName={`w-full p-2.5 rounded-md bg-white border outline-none text-xs font-bold ${isStockInsufficient ? 'border-red-300 focus:border-red-500' : 'border-slate-200 focus:border-orange-500'}`}
                                                              value={item.ingredientId}
                                                              options={item.type === 'prepared' 
                                                                ? recipes.filter(r => r.id !== batch.recipeId).map(r => ({ value: r.id, label: r.name, subLabel: `Yields ${r.servings} Portions` }))
                                                                : ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `${i.stock} ${i.unit} avail.` }))
                                                              }
                                                              placeholder={item.type === 'prepared' ? "Search Sub-Recipe..." : "Search Ingredient..."}
                                                              onChange={(newVal) => {
                                                                  const newLogs = [...recipeLogs];
                                                                  newLogs[batchIndex].items[itemIndex].ingredientId = newVal;
                                                                  if (item.type === 'raw') {
                                                                      const ing = ingredients.find(i => i.id === newVal);
                                                                      newLogs[batchIndex].items[itemIndex].displayUnit = ing ? getDefaultRecipeUnit(ing.unit) : '';
                                                                  } else {
                                                                      newLogs[batchIndex].items[itemIndex].displayUnit = 'Portions';
                                                                  }
                                                                  setRecipeLogs(newLogs);
                                                              }}
                                                          />
                                                      </div>
                                                      
                                                      <div className="flex gap-2 w-full sm:w-auto items-center z-10">
                                                          <input 
                                                              type="number"
                                                              step="any"
                                                              required
                                                              className={`w-full sm:w-20 p-2.5 rounded-md bg-white border outline-none text-xs font-bold text-center ${isStockInsufficient ? 'border-red-400 text-red-600' : 'border-slate-200'}`}
                                                              value={item.displayAmount}
                                                              onChange={e => {
                                                                  const newLogs = [...recipeLogs];
                                                                  newLogs[batchIndex].items[itemIndex].displayAmount = e.target.value;
                                                                  setRecipeLogs(newLogs);
                                                              }}
                                                          />
                                                          {item.type === 'prepared' ? (
                                                              <div className="w-full sm:w-24 p-2.5 rounded-md bg-slate-100 border border-slate-100 text-slate-400 text-[10px] font-black text-center uppercase tracking-widest flex items-center justify-center">
                                                                  Portions
                                                              </div>
                                                          ) : (
                                                              <select
                                                                  required
                                                                  className="w-full sm:w-24 p-2.5 rounded-md bg-white border border-slate-200 outline-none text-xs font-bold"
                                                                  value={item.displayUnit}
                                                                  disabled={!item.ingredientId}
                                                                  onChange={e => {
                                                                      const newLogs = [...recipeLogs];
                                                                      newLogs[batchIndex].items[itemIndex].displayUnit = e.target.value;
                                                                      setRecipeLogs(newLogs);
                                                                  }}
                                                              >
                                                                  {item.ingredientId ? availableUnits.map(u => <option key={u} value={u}>{u}</option>) : <option value="">Unit</option>}
                                                              </select>
                                                          )}
                                                          <button 
                                                              type="button"
                                                              onClick={() => {
                                                                const newLogs = [...recipeLogs];
                                                                newLogs[batchIndex].items = newLogs[batchIndex].items.filter((_, i) => i !== itemIndex);
                                                                setRecipeLogs(newLogs);
                                                              }}
                                                              className="p-2 text-slate-300 hover:text-red-500 transition-colors"
                                                          >
                                                              <Trash2 size={14}/>
                                                          </button>
                                                      </div>
                                                  </div>
                                              );
                                          })}
                                      </div>
                                  </div>
                                  
                                  <div className="pt-4 flex justify-between items-center">
                                     <button 
                                        type="button"
                                        onClick={() => setRecipeLogs(recipeLogs.filter(b => b.id !== batch.id))}
                                        className="text-[10px] font-black text-red-500 uppercase tracking-widest flex items-center gap-1.5 hover:bg-red-50 px-3 py-2 rounded-xl transition-all"
                                     >
                                        <Trash2 size={14}/> Remove Batch
                                     </button>
                                     <button 
                                        type="button"
                                        onClick={() => setExpandedLogId(null)}
                                        className="text-[10px] font-black text-slate-500 uppercase tracking-widest hover:bg-slate-100 px-3 py-2 rounded-xl transition-all"
                                     >
                                        Collapse Details
                                     </button>
                                  </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                  })
                )}
              </div>
            )}
          </form>
        )}

      {/* --- FLOATING QUEUE BAR --- */}
      {(mode === 'production-recipe' || mode === 'production-planner') && recipeLogs.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-lg bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 p-4 z-[60] flex justify-between items-center animate-in slide-in-from-bottom-10">
            <div className="flex items-center gap-4 px-2">
                <button 
                  onClick={() => { if(window.confirm("Clear all items in the production queue?")) setRecipeLogs([]); }}
                  className="w-10 h-10 bg-slate-800 text-slate-400 hover:text-red-500 rounded-full flex items-center justify-center transition-colors"
                  title="Clear Queue"
                >
                    <Trash2 size={18} />
                </button>
                <div>
                    <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">Production Queue</p>
                    <p className="text-lg font-black text-white leading-none">{recipeLogs.length} Batches Planned</p>
                </div>
            </div>
            {mode === 'production-planner' ? (
                <button 
                    onClick={() => setMode('production-recipe')}
                    className="bg-white text-slate-900 px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-orange-50 transition-all active:scale-95 flex items-center gap-2"
                >
                    Go to Production
                </button>
            ) : (
                <button 
                    onClick={handleReviewClick}
                    className="bg-white text-slate-900 px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-orange-50 transition-all active:scale-95 flex items-center gap-2"
                >
                    Confirm All <CheckCircle size={18} />
                </button>
            )}
        </div>
      )}

      {/* --- REVIEW MODAL --- */}
      {showReviewModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl flex flex-col max-h-[90vh]">
            <h3 className="text-xl sm:text-2xl font-black text-slate-800 mb-2">Review Summary</h3>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-6 border-b border-slate-100 pb-4">
               {mode === 'production-recipe' ? 'Recipe Batch Production' : 'Manual Stock Usage'}
            </p>

            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-3 mb-6">
               {mode === 'production-recipe' ? (
                  recipeLogs.filter(b => b.recipe && parseFloat(b.portions) > 0).map(batch => {
                     let stagedBatchCost = 0;
                     const stockIssues = []; // ENUMERATE ISSUES

                     batch.items.forEach(item => {
                         if (item.ingredientId && item.displayAmount) {
                             if (item.type === 'prepared') {
                                 const subFG = finishedGoods.find(fg => fg.recipeId === item.ingredientId || fg.id === item.ingredientId);
                                 const subRecipe = recipes.find(r => r.id === item.ingredientId);
                                 const subQty = parseFloat(item.displayAmount);
                                 if (subFG || subRecipe) {
                                     const defaultCost = subRecipe ? (calculateRecipeCost(subRecipe.ingredients) / (subRecipe.servings || 1)) : 0;
                                     const costPerServing = subFG?.unitCost !== undefined ? subFG.unitCost : defaultCost;
                                     stagedBatchCost += (subQty * costPerServing);
                                     
                                     if (subQty > (subFG?.stock || 0)) {
                                         stockIssues.push(`${subFG?.name || subRecipe?.name} (Need ${subQty} Portions, Avail ${subFG?.stock || 0} Portions)`);
                                     }
                                 }
                             } else {
                                 const ing = ingredients.find(i => i.id === item.ingredientId);
                                 if (ing) {
                                     const baseQty = convertToBase(item.displayAmount, item.displayUnit, ing.unit, customConversions);
                                     stagedBatchCost += (baseQty * ing.unitCost);

                                     // CHECK STOCK INSIGHTS
                                     if (baseQty > (ing.stock || 0)) {
                                         stockIssues.push(`${ing.name} (Need ${item.displayAmount}${item.displayUnit}, Avail ${ing.stock}${ing.unit})`);
                                     }
                                 }
                             }
                         }
                     });
                     return (
                        <div 
                            key={batch.id} 
                            onClick={() => {
                                setShowReviewModal(false);
                                setMode('production-recipe');
                                setExpandedLogId(batch.id);
                            }}
                            className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 cursor-pointer hover:bg-slate-100 hover:border-orange-300 transition-colors"
                        >
                           <div className="flex justify-between items-start">
                              <span className="font-black text-slate-700 text-lg">{batch.recipe.name}</span>
                              <span className="text-xs font-bold text-orange-600 bg-orange-50 px-2 py-1 rounded-md">Yield: {batch.portions}</span>
                           </div>
                           <div className="flex justify-between items-center text-sm border-b border-slate-100 pb-2">
                              <span className="text-slate-500 font-medium">Est. Batch Cost</span>
                              <span className="font-bold text-slate-700">{formatPHP(stagedBatchCost)}</span>
                           </div>

                           {/* STOCK WARNINGS */}
                           {stockIssues.length > 0 && (
                               <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs space-y-1">
                                   <p className="font-bold flex items-center gap-1.5"><AlertCircle size={14}/> Not enough stock for ingredients:</p>
                                   <ul className="list-disc list-inside pl-1 space-y-0.5 font-medium opacity-90">
                                       {stockIssues.map((issue, idx) => <li key={idx}>{issue}</li>)}
                                   </ul>
                               </div>
                           )}
                        </div>
                     )
                  })
               ) : (
                  manualLogs.filter(log => log.ingredientId && parseFloat(log.quantity) > 0).map(log => {
                     const ing = ingredients.find(i => i.id === log.ingredientId);
                     return (
                        <div key={log.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex justify-between items-center">
                           <span className="font-black text-slate-700">{ing?.name || 'Unknown Item'}</span>
                           <span className="text-sm font-bold text-red-500 bg-red-50 px-2 py-1 rounded-md">- {log.quantity} {ing?.unit}</span>
                        </div>
                     )
                  })
               )}
               {globalNote && (
                  <div className="mt-4 p-4 bg-blue-50 border border-blue-100 rounded-2xl">
                     <span className="text-[10px] font-black text-blue-400 uppercase block mb-1">Global Note</span>
                     <p className="text-sm text-blue-800 font-medium">{globalNote}</p>
                  </div>
               )}
            </div>

            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
               <button type="button" disabled={isSubmitting} onClick={() => setShowReviewModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs disabled:opacity-50">Cancel</button>
               <button type="button" disabled={isSubmitting} onClick={handleConfirmTransaction} className={`flex-1 py-4 font-black text-white rounded-2xl transition-all uppercase tracking-widest text-xs active:scale-95 ${isSubmitting ? 'bg-slate-400 cursor-not-allowed' : 'bg-orange-600 hover:bg-orange-700 shadow-lg'}`}>
                  {isSubmitting ? 'Processing...' : (mode === 'production-recipe' ? 'Cook Meals' : 'Use Stocks')}
               </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Production;