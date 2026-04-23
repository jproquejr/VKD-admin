import React, { useState } from 'react';
import { Search, Filter, PlusCircle, Clock, Edit2, Trash2, ArrowLeft, ClipboardList, CheckCircle, RefreshCw, Plus, X, Save, Layers, ChevronDown } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload, roundTo2 } from '../utils/formatters';

const ManageSupplies = () => {
  const { ingredients, ingredientCategories, baseUnits, purchasingUnits } = useInventory();
  
  // Local toggle between List, Form, Bulk, and Batch Edit view
  const [localView, setLocalView] = useState('list'); // 'list' | 'form' | 'bulk' | 'batch-edit'
  
  const [searchTerm, setSearchTerm] = useState('');
  const [inventoryCategory, setInventoryCategory] = useState('All');
  
  // Single Form States
  const [ingredientForm, setIngredientForm] = useState({ id: null, name: '', category: '', unit: '', purchasingUnit: '', yieldPerPack: '', minLevel: '', shelfLife: '', unitCost: '' });
  const [isCostUnlocked, setIsCostUnlocked] = useState(false);
  const [costReference, setCostReference] = useState('base');

  // Bulk Import States
  const getEmptyRow = () => ({ name: '', category: '', unit: '', purchasingUnit: '', yieldPerPack: '', minLevel: '', shelfLife: '', unitCost: '' });
  const [bulkItems, setBulkItems] = useState(Array(15).fill(null).map(getEmptyRow));
  const [isUploading, setIsUploading] = useState(false);

  // Batch Edit States
  const [batchItems, setBatchItems] = useState([]);
  const [isBatchSaving, setIsBatchSaving] = useState(false);

  const handleCellChange = (index, field, value, isBatch = false) => {
    if (isBatch) {
        const newItems = [...batchItems];
        newItems[index][field] = value;
        setBatchItems(newItems);
    } else {
        const newItems = [...bulkItems];
        newItems[index][field] = value;
        setBulkItems(newItems);
    }
  };

  const handleGridPaste = (e, startingRowIndex) => {
    const text = e.clipboardData.getData('text');
    if (!text || !text.includes('\t')) return; 

    e.preventDefault();
    const rows = text.split('\n').filter(row => row.trim() !== '');
    
    if (rows[0] && (rows[0].toLowerCase().includes('name\t') || rows[0].toLowerCase().includes('item name'))) {
        rows.shift();
    }

    const newBulkItems = [...bulkItems];

    rows.forEach((row, i) => {
        const cols = row.split('\t').map(col => col.trim());
        const targetRow = startingRowIndex + i;

        if (!newBulkItems[targetRow]) newBulkItems.push(getEmptyRow());

        if (cols[0] !== undefined) newBulkItems[targetRow].name = cols[0];
        if (cols[1] !== undefined) newBulkItems[targetRow].category = cols[1];
        if (cols[2] !== undefined) newBulkItems[targetRow].unit = cols[2];
        if (cols[3] !== undefined) newBulkItems[targetRow].purchasingUnit = cols[3];
        if (cols[4] !== undefined) newBulkItems[targetRow].yieldPerPack = cols[4];
        if (cols[5] !== undefined) newBulkItems[targetRow].minLevel = cols[5]; // Expected in Purch Units
        if (cols[6] !== undefined) newBulkItems[targetRow].shelfLife = cols[6];
        if (cols[7] !== undefined) newBulkItems[targetRow].unitCost = cols[7].replace(/[^0-9.]/g, ''); 
    });

    setBulkItems(newBulkItems);
  };

  const saveBulkData = async () => {
    const validItems = bulkItems.filter(item => item.name.trim() !== '');
    if (validItems.length === 0) {
        alert("No valid items found. Please enter at least an Item Name.");
        return;
    }
    
    setIsUploading(true);
    try {
      await Promise.all(validItems.map(async (item) => {
        const cat = ingredientCategories.includes(item.category) ? item.category : ingredientCategories[0];
        const bUnit = baseUnits.includes(item.unit) ? item.unit : baseUnits[0] || 'kg';
        const yieldVal = parseFloat(item.yieldPerPack) || 1;
        const uiMinLevel = parseFloat(item.minLevel) || 0;
        
        const itemData = { 
          name: item.name.trim(),
          category: cat,
          unit: bUnit,
          purchasingUnit: item.purchasingUnit || bUnit,
          yieldPerPack: yieldVal,
          minLevel: uiMinLevel * yieldVal, // DB stores Base Units
          shelfLife: parseInt(item.shelfLife) || 30,
          unitCost: parseFloat(item.unitCost) || 0,
          stock: 0 
        };
        await addDoc(collection(db, 'ingredients'), cleanPayload(itemData));
      }));

      setBulkItems(Array(15).fill(null).map(getEmptyRow));
      setLocalView('list');
      alert(`Successfully imported ${validItems.length} items!`);
    } catch (error) {
      console.error("Error bulk uploading:", error);
      alert("An error occurred during bulk upload.");
    } finally {
      setIsUploading(false);
    }
  };

  const saveBatchData = async () => {
    setIsBatchSaving(true);
    try {
      await Promise.all(batchItems.map(async (item) => {
        const yieldVal = parseFloat(item.yieldPerPack) || 1;
        const uiMinLevel = parseFloat(item.minLevel) || 0;

        const itemData = { 
          name: item.name.trim(),
          category: item.category,
          unit: item.unit,
          purchasingUnit: item.purchasingUnit || item.unit,
          yieldPerPack: yieldVal,
          minLevel: uiMinLevel * yieldVal, // DB stores Base Units
          shelfLife: parseInt(item.shelfLife) || 30,
          unitCost: parseFloat(item.unitCost) || 0,
        };
        await updateDoc(doc(db, 'ingredients', item.id), cleanPayload(itemData));
      }));

      setLocalView('list');
      alert(`Successfully updated ${batchItems.length} items!`);
    } catch (error) {
      console.error("Error batch updating:", error);
      alert("An error occurred during batch update.");
    } finally {
      setIsBatchSaving(false);
    }
  };


  const openNewForm = () => {
    setIsCostUnlocked(true); 
    setCostReference('base'); 
    setIngredientForm({ id: null, name: '', category: ingredientCategories[0] || '', unit: baseUnits[0] || 'kg', purchasingUnit: '', yieldPerPack: 1, minLevel: 0, shelfLife: 30, unitCost: 0 }); 
    setLocalView('form');
  };

  const openEditForm = (item) => {
    setIsCostUnlocked(false);
    setCostReference('base');
    
    // Convert DB Base Unit minLevel to UI Purchasing Unit minLevel
    const yieldVal = item.yieldPerPack || 1;
    const uiMinLevel = item.minLevel ? roundTo2(item.minLevel / yieldVal) : 0;

    setIngredientForm({ 
      ...item, 
      purchasingUnit: item.purchasingUnit || '', 
      yieldPerPack: yieldVal,
      minLevel: uiMinLevel
    }); 
    setLocalView('form');
  };

  const handleAddIngredient = async (e) => {
    e.preventDefault();

    const yieldVal = parseFloat(ingredientForm.yieldPerPack) || 1;
    const uiMinLevel = parseFloat(ingredientForm.minLevel) || 0;

    let finalUnitCost = parseFloat(ingredientForm.unitCost) || 0;
    if (costReference === 'purchasing') {
       finalUnitCost = finalUnitCost / yieldVal;
    }

    const itemData = { 
      name: ingredientForm.name,
      category: ingredientForm.category,
      unit: ingredientForm.unit,
      purchasingUnit: ingredientForm.purchasingUnit || ingredientForm.unit,
      yieldPerPack: yieldVal,
      minLevel: uiMinLevel * yieldVal, // DB stores Base Units
      shelfLife: parseInt(ingredientForm.shelfLife) || 0,
      unitCost: finalUnitCost,
      stock: ingredientForm.id ? (ingredients.find(i => i.id === ingredientForm.id)?.stock || 0) : 0 
    };
    
    try {
      if (ingredientForm.id) {
        await updateDoc(doc(db, 'ingredients', ingredientForm.id), cleanPayload(itemData));
      } else {
        await addDoc(collection(db, 'ingredients'), cleanPayload(itemData));
      }
      setLocalView('list');
    } catch (error) {
      console.error("Error adding ingredient:", error);
    }
  };

  // ==========================================================
  // VIEW: SINGLE FORM
  // ==========================================================
  if (localView === 'form') {
    return (
      <div className="max-w-xl mx-auto bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="p-8 bg-slate-800 text-white flex items-center justify-between">
          <div>
              <h3 className="text-2xl font-black flex items-center gap-3">
                <PlusCircle />
                {ingredientForm.id ? 'Edit Supply Item' : 'New Supply Item'}
              </h3>
              <p className="opacity-70 mt-1 font-medium">Manage kitchen or bakery staples in the masterlist.</p>
          </div>
          <button onClick={() => setLocalView('list')} className="p-3 bg-white/10 hover:bg-white/20 rounded-full transition-colors text-white shrink-0 ml-4">
            <ArrowLeft size={24} />
          </button>
        </div>
        <form onSubmit={handleAddIngredient} className="p-6 sm:p-10 space-y-8">
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Item Name</label>
            <input 
              type="text" 
              className="w-full p-4 rounded-2xl bg-slate-50 outline-none focus:bg-white border border-transparent focus:border-slate-800 transition-all shadow-sm"
              placeholder="e.g. Calamansi"
              required
              value={ingredientForm.name}
              onChange={(e) => setIngredientForm({...ingredientForm, name: e.target.value})}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Category</label>
              <div className="relative">
                <select 
                  className="w-full p-4 pr-10 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm cursor-pointer appearance-none"
                  value={ingredientForm.category}
                  onChange={(e) => setIngredientForm({...ingredientForm, category: e.target.value})}
                  required
                >
                  <option value="" disabled>Select...</option>
                  {ingredientCategories.map(cat => <option key={cat}>{cat}</option>)}
                </select>
                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Base Unit</label>
              <div className="relative">
                <select 
                  className="w-full p-4 pr-10 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm cursor-pointer appearance-none"
                  value={ingredientForm.unit}
                  onChange={(e) => setIngredientForm({...ingredientForm, unit: e.target.value})}
                  required
                >
                  <option value="" disabled>Select...</option>
                  {baseUnits.map(bu => <option key={bu} value={bu}>{bu}</option>)}
                </select>
                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Purchasing Unit</label>
              <div className="relative">
                <select 
                  className="w-full p-4 pr-10 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm cursor-pointer appearance-none"
                  value={ingredientForm.purchasingUnit || ''}
                  onChange={(e) => setIngredientForm({...ingredientForm, purchasingUnit: e.target.value})}
                >
                  <option value="">-- Same as Base Unit --</option>
                  {purchasingUnits.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                </select>
                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={18} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Yield per Purchasing Unit</label>
              <input 
                type="number" 
                step="1"
                className="w-full p-4 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm"
                placeholder={`Amount of ${ingredientForm.unit || 'Base Unit'} in 1 ${ingredientForm.purchasingUnit || 'Unit'}`}
                value={ingredientForm.yieldPerPack === '' || isNaN(ingredientForm.yieldPerPack) ? '' : ingredientForm.yieldPerPack}
                onChange={(e) => setIngredientForm({...ingredientForm, yieldPerPack: e.target.value === '' ? '' : parseFloat(e.target.value)})}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">
                Min Level Alert ({ingredientForm.purchasingUnit || ingredientForm.unit || 'Unit'})
              </label>
              <input 
                type="number" 
                step="1"
                className="w-full p-4 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm"
                placeholder="Notify when low..."
                value={ingredientForm.minLevel === '' || isNaN(ingredientForm.minLevel) ? '' : ingredientForm.minLevel}
                onChange={(e) => setIngredientForm({...ingredientForm, minLevel: e.target.value === '' ? '' : parseFloat(e.target.value)})}
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Shelf Life (Days)</label>
              <input 
                type="number" 
                step="1"
                className="w-full p-4 rounded-2xl bg-slate-50 outline-none focus:bg-white shadow-sm"
                placeholder="e.g. 30"
                value={ingredientForm.shelfLife === '' || isNaN(ingredientForm.shelfLife) ? '' : ingredientForm.shelfLife}
                onChange={(e) => setIngredientForm({...ingredientForm, shelfLife: e.target.value === '' ? '' : parseInt(e.target.value)})}
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
                <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Initial / Current Average Cost (₱)</label>
                {ingredientForm.id && (
                  <button
                    type="button"
                    onClick={() => setIsCostUnlocked(!isCostUnlocked)}
                    className="text-[10px] font-bold text-blue-600 hover:bg-blue-50 px-2 py-1 rounded transition-colors uppercase tracking-wider"
                  >
                    {isCostUnlocked ? 'Lock' : 'Unlock to Edit'}
                  </button>
                )}
            </div>
            
            <div className="flex p-1.5 bg-slate-100 rounded-2xl w-full">
              <button 
                type="button"
                disabled={ingredientForm.id && !isCostUnlocked}
                className={`flex-1 py-2 text-[10px] sm:text-xs font-black uppercase tracking-widest rounded-xl transition-all ${costReference === 'base' ? 'bg-white text-blue-700 shadow-md' : 'text-slate-400 hover:text-slate-600'}`}
                onClick={() => {
                  if (costReference !== 'base') {
                    setCostReference('base');
                    const yieldVal = parseFloat(ingredientForm.yieldPerPack) || 1;
                    setIngredientForm(prev => ({...prev, unitCost: prev.unitCost ? roundTo2(parseFloat(prev.unitCost) / yieldVal) : ''}));
                  }
                }}
              >
                Per Base Unit ({ingredientForm.unit || '?'})
              </button>
              <button 
                type="button"
                disabled={(!ingredientForm.purchasingUnit || ingredientForm.purchasingUnit === ingredientForm.unit) || (ingredientForm.id && !isCostUnlocked)}
                className={`flex-1 py-2 text-[10px] sm:text-xs font-black uppercase tracking-widest rounded-xl transition-all ${costReference === 'purchasing' ? 'bg-white text-blue-700 shadow-md' : 'text-slate-400 hover:text-slate-600'} ${(!ingredientForm.purchasingUnit || ingredientForm.purchasingUnit === ingredientForm.unit) ? 'opacity-50 cursor-not-allowed' : ''}`}
                onClick={() => {
                  if (costReference !== 'purchasing' && ingredientForm.purchasingUnit && ingredientForm.purchasingUnit !== ingredientForm.unit) {
                    setCostReference('purchasing');
                    const yieldVal = parseFloat(ingredientForm.yieldPerPack) || 1;
                    setIngredientForm(prev => ({...prev, unitCost: prev.unitCost ? roundTo2(parseFloat(prev.unitCost) * yieldVal) : ''}));
                  }
                }}
              >
                Per Purchasing Unit ({ingredientForm.purchasingUnit || '-'})
              </button>
            </div>

            <input 
              type="number" 
              step="1"
              disabled={ingredientForm.id && !isCostUnlocked}
              className={`w-full p-4 rounded-2xl outline-none shadow-sm transition-all ${ingredientForm.id && !isCostUnlocked ? 'bg-slate-200 text-slate-500 cursor-not-allowed border border-slate-300' : 'bg-slate-50 focus:bg-white border border-transparent focus:border-slate-800'}`}
              placeholder={`Cost per ${costReference === 'base' ? (ingredientForm.unit || 'Unit') : ingredientForm.purchasingUnit}...`}
              required
              value={ingredientForm.unitCost === '' || isNaN(ingredientForm.unitCost) ? '' : ingredientForm.unitCost}
              onChange={(e) => setIngredientForm({...ingredientForm, unitCost: e.target.value === '' ? '' : parseFloat(e.target.value)})}
            />
            {ingredientForm.id && !isCostUnlocked && (
                <p className="text-[10px] text-slate-500 font-bold mt-1">
                    * To manually update the average cost safely, log a delivery in the <span className="text-blue-600">New Stock</span> tab.
                </p>
            )}
          </div>

          <div className="pt-6 flex flex-col sm:flex-row gap-4">
            <button type="button" onClick={() => setLocalView('list')} className="w-full sm:flex-1 py-4 font-black text-slate-400 uppercase tracking-widest text-sm">Cancel</button>
            <button type="submit" className="w-full sm:flex-1 py-4 font-black bg-slate-800 text-white rounded-2xl shadow-xl uppercase tracking-widest text-sm hover:bg-slate-900 transition-all">
              {ingredientForm.id ? 'Save Changes' : 'Add Item'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ==========================================================
  // VIEW: BULK SPREADSHEET GRID & BATCH EDIT GRID
  // ==========================================================
  if (localView === 'bulk' || localView === 'batch-edit') {
    const isBatch = localView === 'batch-edit';
    const gridData = isBatch ? batchItems : bulkItems;
    const saveFunc = isBatch ? saveBatchData : saveBulkData;
    const loadingState = isBatch ? isBatchSaving : isUploading;

    return (
      <div className="space-y-6 max-w-7xl mx-auto">
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
               <h3 className="text-xl sm:text-2xl font-black flex items-center gap-3 text-slate-800">
                  {isBatch ? <Layers className="text-blue-600" /> : <ClipboardList className="text-blue-600" />} 
                  {isBatch ? 'Batch Edit Supplies' : 'Spreadsheet Import'}
               </h3>
               <p className="opacity-70 mt-2 text-sm font-medium text-slate-500">
                  {isBatch ? `Mass updating ${gridData.length} items based on your active filters.` : 'Manually type items or click the first cell and press Ctrl + V to paste from Excel.'}
               </p>
            </div>
            <button onClick={() => { setLocalView('list'); setBulkItems(Array(15).fill(null).map(getEmptyRow)); }} className="p-3 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors text-slate-500 shrink-0 ml-4">
              <X size={20} />
            </button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            <div className="overflow-x-auto overflow-y-auto max-h-[600px] custom-scrollbar">
                <table className="w-full text-left border-collapse min-w-[1200px]">
                    <thead className="bg-slate-100 sticky top-0 z-10 text-[10px] uppercase text-slate-500 font-black tracking-widest border-b border-slate-200 shadow-sm">
                        <tr>
                            <th className="p-3 border-r border-slate-200 w-12 text-center text-slate-400">#</th>
                            <th className="p-3 border-r border-slate-200 min-w-[220px]">Item Name <span className="text-red-400">*</span></th>
                            <th className="p-3 border-r border-slate-200 min-w-[250px]">Category</th>
                            <th className="p-3 border-r border-slate-200 min-w-[140px]">Base Unit</th>
                            <th className="p-3 border-r border-slate-200 min-w-[160px]">Purch. Unit</th>
                            <th className="p-3 border-r border-slate-200 min-w-[80px]">Yield</th>
                            <th className="p-3 border-r border-slate-200 min-w-[100px]">Min Level<br/><span className="text-[8px] opacity-70">(Purch. Unit)</span></th>
                            <th className="p-3 border-r border-slate-200 min-w-[90px]">Shelf Life</th>
                            <th className="p-3 min-w-[120px]">Unit Cost (₱)</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white text-sm">
                        {gridData.map((row, idx) => (
                            <tr key={idx} className="hover:bg-blue-50/30 transition-colors group">
                                <td className="p-2 border-r border-slate-100 text-center text-xs font-bold text-slate-300 group-hover:text-blue-400">{idx + 1}</td>
                                
                                <td className="p-0 border-r border-slate-100 align-top">
                                    <input 
                                        type="text" 
                                        value={row.name}
                                        onPaste={(e) => !isBatch && handleGridPaste(e, idx)}
                                        onChange={(e) => handleCellChange(idx, 'name', e.target.value, isBatch)}
                                        disabled={isBatch}
                                        className={`w-full min-h-[48px] p-3 outline-none font-bold ${isBatch ? 'bg-slate-50 text-slate-500 cursor-not-allowed' : 'bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-800 placeholder:font-normal placeholder:text-slate-300'}`}
                                        placeholder={isBatch ? '' : "Paste here..."}
                                    />
                                </td>
                                
                                <td className="p-0 border-r border-slate-100 align-top relative">
                                    <select 
                                        value={row.category}
                                        onChange={(e) => handleCellChange(idx, 'category', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] pl-3 pr-10 py-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 cursor-pointer appearance-none truncate"
                                    >
                                        <option value="" disabled>Select...</option>
                                        {ingredientCategories.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={14} />
                                </td>
                                
                                <td className="p-0 border-r border-slate-100 align-top relative">
                                    <select 
                                        value={row.unit}
                                        onChange={(e) => handleCellChange(idx, 'unit', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] pl-3 pr-10 py-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 cursor-pointer appearance-none truncate"
                                    >
                                        <option value="" disabled>Select...</option>
                                        {baseUnits.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={14} />
                                </td>
                                
                                <td className="p-0 border-r border-slate-100 align-top relative">
                                    <select 
                                        value={row.purchasingUnit}
                                        onChange={(e) => handleCellChange(idx, 'purchasingUnit', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] pl-3 pr-10 py-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 cursor-pointer appearance-none truncate"
                                    >
                                        <option value="">Same as Base</option>
                                        {purchasingUnits.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" size={14} />
                                </td>

                                <td className="p-0 border-r border-slate-100 align-top">
                                    <input 
                                        type="number" 
                                        step="1"
                                        value={row.yieldPerPack}
                                        onChange={(e) => handleCellChange(idx, 'yieldPerPack', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] p-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 text-center"
                                    />
                                </td>
                                
                                <td className="p-0 border-r border-slate-100 align-top">
                                    <input 
                                        type="number" 
                                        step="1"
                                        value={row.minLevel}
                                        onChange={(e) => handleCellChange(idx, 'minLevel', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] p-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 text-center"
                                    />
                                </td>
                                
                                <td className="p-0 border-r border-slate-100 align-top">
                                    <input 
                                        type="number"
                                        step="1" 
                                        value={row.shelfLife}
                                        onChange={(e) => handleCellChange(idx, 'shelfLife', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] p-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 text-center"
                                    />
                                </td>
                                
                                <td className="p-0 relative align-top bg-slate-50/50 group-hover:bg-blue-50/50 transition-colors">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">₱</span>
                                    <input 
                                        type="number" 
                                        step="1"
                                        value={row.unitCost}
                                        onChange={(e) => handleCellChange(idx, 'unitCost', e.target.value, isBatch)}
                                        className="w-full min-h-[48px] p-3 pl-8 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 font-bold text-slate-800 text-right"
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row justify-between items-center gap-4 bg-slate-50">
                <div className="flex gap-2 w-full sm:w-auto">
                    {!isBatch && (
                        <>
                            <button 
                                onClick={() => setBulkItems([...bulkItems, ...Array(5).fill(null).map(getEmptyRow)])} 
                                className="flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-blue-600 bg-blue-100 hover:bg-blue-200 rounded-xl transition-colors"
                            >
                                <Plus size={14}/> Add 5 Rows
                            </button>
                            <button 
                                onClick={() => { if(window.confirm("Clear all data in the grid?")) setBulkItems(Array(15).fill(null).map(getEmptyRow))}} 
                                className="flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-slate-500 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl transition-colors shadow-sm"
                            >
                                <Trash2 size={14}/> Clear Grid
                            </button>
                        </>
                    )}
                </div>
                <div className="flex gap-3 w-full sm:w-auto">
                    {isBatch && (
                        <button 
                            onClick={() => setLocalView('list')}
                            className="px-6 py-3 font-black text-slate-500 hover:bg-slate-200 rounded-xl transition-all uppercase tracking-widest text-xs"
                        >
                            Cancel
                        </button>
                    )}
                    <button 
                        onClick={saveFunc} 
                        disabled={loadingState}
                        className="w-full sm:w-auto px-8 py-3 font-black bg-blue-600 text-white rounded-xl shadow-lg uppercase tracking-widest text-xs hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
                    >
                        {loadingState ? <RefreshCw className="animate-spin" size={16} /> : <Save size={16} />}
                        {loadingState ? 'Saving...' : (isBatch ? 'Save Changes' : 'Save Valid Rows')}
                    </button>
                </div>
            </div>
        </div>
      </div>
    );
  }

  // ==========================================================
  // VIEW: LIST (DEFAULT)
  // ==========================================================
  const filteredIngredients = ingredients
    .filter(i => (inventoryCategory === 'All' || i.category === inventoryCategory))
    .filter(i => i.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Search masterlist..." 
              className="w-full pl-10 pr-4 py-2 bg-slate-50 rounded-lg outline-none border border-transparent focus:border-blue-500 transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex gap-2 w-full sm:w-auto">
              {/* NEW: Batch Edit Button */}
              <button 
                  onClick={() => { 
                      // Convert DB Base Unit minLevel to UI Purchasing Unit minLevel
                      const preparedBatchItems = filteredIngredients.map(i => {
                          const yieldVal = i.yieldPerPack || 1;
                          return {
                              ...i,
                              minLevel: i.minLevel ? roundTo2(i.minLevel / yieldVal) : 0
                          };
                      });
                      setBatchItems(preparedBatchItems); 
                      setLocalView('batch-edit'); 
                  }} 
                  disabled={filteredIngredients.length === 0}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg font-bold shadow-sm hover:bg-slate-50 transition-all shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Layers size={18} className="text-purple-500" /> Batch Edit
              </button>
              <button onClick={() => setLocalView('bulk')} className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg font-bold shadow-sm hover:bg-slate-50 transition-all shrink-0">
                <ClipboardList size={18} className="text-blue-500" /> Spreadsheet Import
              </button>
              <button onClick={openNewForm} className="flex-[2] sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg font-bold shadow-md hover:bg-blue-700 transition-all shrink-0">
                <PlusCircle size={18} /> New Item
              </button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto sm:flex-wrap pb-2 scrollbar-hide border-t border-slate-100 pt-4">
          <Filter size={16} className="text-slate-400 mr-2 shrink-0" />
          {['All', ...ingredientCategories].map(cat => (
            <button
              key={cat}
              onClick={() => setInventoryCategory(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                inventoryCategory === cat 
                  ? 'bg-blue-600 text-white shadow-sm' 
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
        <table className="w-full text-left whitespace-nowrap min-w-max sm:min-w-[600px]">
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-widest border-b border-slate-100">
            <tr>
              <th className="px-4 sm:px-6 py-4 sticky-left">Ingredient Info</th>
              <th className="px-4 sm:px-6 py-4">Base Unit</th>
              <th className="px-4 sm:px-6 py-4 text-right">Unit Cost</th>
              <th className="px-4 sm:px-6 py-4 text-right">Min Level</th>
              <th className="px-4 sm:px-6 py-4 text-center sticky-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredIngredients.length === 0 ? (
               <tr>
                 <td colSpan="5" className="px-6 py-12 text-center text-slate-400 italic">No supply items found.</td>
               </tr>
            ) : (
              filteredIngredients.map(item => {
                const yieldVal = item.yieldPerPack || 1;
                const uiMinLevel = item.minLevel ? roundTo2(item.minLevel / yieldVal) : 0;
                
                return (
                  <tr key={item.id} className="hover:bg-slate-50 group">
                    <td className="px-4 sm:px-6 py-4 sticky-left group-hover:bg-slate-50 transition-colors">
                      <p className="font-bold text-slate-800">{item.name}</p>
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <span className="text-[9px] px-1.5 py-0.5 bg-slate-200 rounded text-slate-700 font-bold tracking-wide uppercase">{item.category}</span>
                          <p className="text-[10px] text-slate-400 font-medium flex items-center gap-1"><Clock size={10} /> {item.shelfLife} Days</p>
                      </div>
                    </td>
                    <td className="px-4 sm:px-6 py-4">
                      <span className="text-slate-600 font-medium">{item.unit}</span>
                      {(item.purchasingUnit && item.purchasingUnit !== item.unit) && (
                        <p className="text-[10px] text-slate-400 mt-0.5">Bought per: {item.purchasingUnit} ({item.yieldPerPack} {item.unit})</p>
                      )}
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right">
                      <span className="text-slate-600 font-medium">{formatPHP(item.unitCost)}</span>
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-right">
                      <span className="text-slate-600 font-medium">{uiMinLevel} {item.purchasingUnit || item.unit}</span>
                      {(item.purchasingUnit && item.purchasingUnit !== item.unit) && (
                        <p className="text-[9px] text-slate-400 mt-0.5">({item.minLevel} {item.unit})</p>
                      )}
                    </td>
                    <td className="px-4 sm:px-6 py-4 text-center sticky-right group-hover:bg-slate-50 transition-colors">
                      <div className="flex gap-2 justify-center">
                          <button 
                            onClick={() => openEditForm(item)}
                            className="p-2 text-slate-400 hover:text-blue-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                          >
                            <Edit2 size={16}/>
                          </button>
                          <button 
                            onClick={async () => {
                              try { await deleteDoc(doc(db, 'ingredients', item.id)); }
                              catch(error) { console.error(error); }
                            }} 
                            className="p-2 text-slate-400 hover:text-red-600 transition-colors bg-white shadow-sm border border-slate-100 rounded-lg"
                          >
                            <Trash2 size={16}/>
                          </button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 2. CARD VIEW: Visible ONLY on Mobile Portrait */}
      <div className="md:hidden flex flex-col gap-4">
        {filteredIngredients.length === 0 ? (
          <div className="p-8 text-center text-slate-400 italic bg-white rounded-xl border border-slate-200 shadow-sm">No supply items found.</div>
        ) : (
          filteredIngredients.map(item => {
            const yieldVal = item.yieldPerPack || 1;
            const uiMinLevel = item.minLevel ? roundTo2(item.minLevel / yieldVal) : 0;

            return (
              <div key={item.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-3">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0 pr-2">
                      <p className="font-black text-slate-800 text-lg leading-tight truncate">{item.name}</p>
                      <div className="flex gap-2 mt-1.5 flex-wrap">
                        <span className="text-[10px] px-2 py-0.5 bg-slate-100 rounded text-slate-600 font-bold uppercase tracking-wider">{item.category}</span>
                        <span className="text-[10px] text-slate-500 font-bold flex items-center gap-1"><Clock size={10} /> {item.shelfLife} Days</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-0.5">Min Level</p>
                      <p className="font-black text-slate-500 text-lg leading-none">
                        {uiMinLevel} <span className="text-[10px] font-normal uppercase">{item.purchasingUnit || item.unit}</span>
                      </p>
                    </div>
                  </div>
                  
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex justify-between items-center mt-1">
                    <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Base Unit</p>
                        <p className="text-sm font-bold text-slate-700">{item.unit}</p>
                        {(item.purchasingUnit && item.purchasingUnit !== item.unit) && (
                          <p className="text-[9px] text-slate-400 mt-0.5">Per {item.purchasingUnit} ({item.yieldPerPack}{item.unit})</p>
                        )}
                    </div>
                    <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Unit Cost</p>
                        <p className="text-lg font-black text-slate-700 leading-none">{formatPHP(item.unitCost)}</p>
                    </div>
                  </div>

                  <div className="flex gap-2 mt-1 pt-3 border-t border-slate-100">
                    <button 
                      onClick={() => openEditForm(item)} 
                      className="flex-1 py-3 bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-600 rounded-xl text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
                    >
                      <Edit2 size={14}/> Edit
                    </button>
                    <button 
                      onClick={async () => {
                        try { await deleteDoc(doc(db, 'ingredients', item.id)); }
                        catch(error) { console.error(error); }
                      }} 
                      className="flex-1 py-3 bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 rounded-xl text-xs font-black uppercase tracking-widest transition-colors flex items-center justify-center gap-2"
                    >
                      <Trash2 size={14}/> Delete
                    </button>
                  </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  );
};

export default ManageSupplies;