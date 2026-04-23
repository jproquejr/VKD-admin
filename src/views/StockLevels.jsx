import React, { useState, useMemo } from 'react';
import { Search, Download, Filter, Clock, ShoppingCart, X, CheckSquare, Square, CheckCircle, RefreshCw, PackageSearch, ChevronDown, Layers } from 'lucide-react';
import { doc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload, roundTo2 } from '../utils/formatters';

const StockLevels = ({ setView, setProcurementPrefill }) => {
  const { ingredients, ingredientCategories } = useInventory();
  
  // Local state for this view
  const [searchTerm, setSearchTerm] = useState('');
  const [inventoryTab, setInventoryTab] = useState('Available'); 
  const [inventoryCategory, setInventoryCategory] = useState('All');
  
  // Bulk Actions Dropdown
  const [isBulkDropdownOpen, setIsBulkDropdownOpen] = useState(false);

  // Multi-Audit States
  const [isMultiAuditMode, setIsMultiAuditMode] = useState(false);
  const [selectedForAudit, setSelectedForAudit] = useState([]);
  
  // Multi-Restock States
  const [isMultiRestockMode, setIsMultiRestockMode] = useState(false);
  const [selectedForRestock, setSelectedForRestock] = useState([]);

  // Shared Modal State for Auditing (Single & Multi)
  const [showMultiAuditModal, setShowMultiAuditModal] = useState(false);
  const [multiAuditValues, setMultiAuditValues] = useState({});
  const [isAuditing, setIsAuditing] = useState(false);

  // --- DYNAMIC FILTER LOGIC & BADGE COUNTS ---
  const stockCounts = useMemo(() => {
    const counts = { avail: 0, low: 0, oos: 0, all: 0 };
    (ingredients || []).forEach(item => {
      if (!item.name.toLowerCase().includes(searchTerm.toLowerCase())) return;
      if (inventoryCategory !== 'All' && item.category !== inventoryCategory) return;

      const currentStock = item.stock || 0;
      if (currentStock <= 0) counts.oos++;
      else if (currentStock <= (item.minLevel || 0)) counts.low++;
      else counts.avail++;

      counts.all++;
    });
    return counts;
  }, [ingredients, searchTerm, inventoryCategory]);

  const categoryCounts = useMemo(() => {
    const counts = { All: 0 };
    ingredientCategories.forEach(c => counts[c] = 0);

    (ingredients || []).forEach(item => {
      if (!item.name.toLowerCase().includes(searchTerm.toLowerCase())) return;

      const currentStock = item.stock || 0;
      const minLevel = item.minLevel || 0;
      let matchStock = false;

      if (inventoryTab === 'Available' && currentStock > minLevel) matchStock = true;
      if (inventoryTab === 'Running low' && currentStock > 0 && currentStock <= minLevel) matchStock = true;
      if (inventoryTab === 'Out of stock' && currentStock <= 0) matchStock = true;
      if (inventoryTab === 'All stock') matchStock = true;

      if (matchStock) {
        counts.All++;
        const cat = item.category || 'Uncategorized';
        if (counts[cat] !== undefined) counts[cat]++;
      }
    });
    return counts;
  }, [ingredients, searchTerm, inventoryTab, ingredientCategories]);

  // Fully filtered items for the table/cards
  const filteredIngredients = useMemo(() => {
    return (ingredients || []).filter(item => {
        if (!item.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        if (inventoryCategory !== 'All' && item.category !== inventoryCategory) return false;

        const currentStock = item.stock || 0;
        const minLevel = item.minLevel || 0;

        if (inventoryTab === 'Available' && currentStock <= minLevel) return false;
        if (inventoryTab === 'Running low' && (currentStock <= 0 || currentStock > minLevel)) return false;
        if (inventoryTab === 'Out of stock' && currentStock > 0) return false;

        return true;
    });
  }, [ingredients, searchTerm, inventoryCategory, inventoryTab]);

  // --- MODE TOGGLES ---
  const toggleMultiAuditMode = () => {
      setIsMultiAuditMode(true);
      setIsMultiRestockMode(false); 
      setSelectedForAudit([]);
      setSelectedForRestock([]);
  };

  const toggleMultiRestockMode = () => {
      setIsMultiRestockMode(true);
      setIsMultiAuditMode(false); 
      setSelectedForRestock([]);
      setSelectedForAudit([]);
  };

  const cancelMultiMode = () => {
      setIsMultiAuditMode(false);
      setIsMultiRestockMode(false);
      setSelectedForAudit([]);
      setSelectedForRestock([]);
  }

  // --- RESTOCK FUNCTIONS ---
  const handleRestock = (item) => {
      if(setProcurementPrefill) setProcurementPrefill([item]);
      if(setView) setView('procurement');
  };

  const handleBatchRestock = () => {
      const itemsToRestock = selectedForRestock.map(id => ingredients.find(i => i.id === id)).filter(Boolean);
      if(setProcurementPrefill) setProcurementPrefill(itemsToRestock);
      if(setView) setView('procurement');
  };

  // --- AUDIT & SELECTION FUNCTIONS ---
  const toggleSelection = (id) => {
      if (isMultiAuditMode) {
          setSelectedForAudit(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
      } else if (isMultiRestockMode) {
          setSelectedForRestock(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
      }
  };

  const isAllSelected = filteredIngredients.length > 0 && filteredIngredients.every(item => 
      isMultiAuditMode ? selectedForAudit.includes(item.id) : selectedForRestock.includes(item.id)
  );

  const toggleSelectAll = () => {
      const visibleIds = filteredIngredients.map(i => i.id);
      if (isMultiAuditMode) {
          if (isAllSelected) {
              setSelectedForAudit(prev => prev.filter(id => !visibleIds.includes(id)));
          } else {
              const newSelections = new Set([...selectedForAudit, ...visibleIds]);
              setSelectedForAudit(Array.from(newSelections));
          }
      } else if (isMultiRestockMode) {
          if (isAllSelected) {
              setSelectedForRestock(prev => prev.filter(id => !visibleIds.includes(id)));
          } else {
              const newSelections = new Set([...selectedForRestock, ...visibleIds]);
              setSelectedForRestock(Array.from(newSelections));
          }
      }
  };

  const handleQuickAudit = (id) => {
      setSelectedForAudit([id]);
      const item = ingredients.find(i => i.id === id);
      const yieldVal = item?.yieldPerPack || 1;
      const initialVals = { [id]: roundTo2((item?.stock || 0) / yieldVal) };
      setMultiAuditValues(initialVals);
      setShowMultiAuditModal(true);
  };

  const openMultiAuditModal = () => {
      const initialVals = {};
      selectedForAudit.forEach(id => {
          const item = ingredients.find(i => i.id === id);
          const yieldVal = item?.yieldPerPack || 1;
          initialVals[id] = roundTo2((item?.stock || 0) / yieldVal);
      });
      setMultiAuditValues(initialVals);
      setShowMultiAuditModal(true);
  };

  const handleSaveMultiAudit = async () => {
    setIsAuditing(true);
    let successCount = 0;

    try {
      await Promise.all(selectedForAudit.map(async (id) => {
        const item = ingredients.find(i => i.id === id);
        if (!item) return;

        const valPurchasing = parseFloat(multiAuditValues[id]);
        if (isNaN(valPurchasing) || valPurchasing < 0) return;
        
        const yieldVal = item.yieldPerPack || 1;
        const valBase = roundTo2(valPurchasing * yieldVal);
        
        const currentStock = item.stock || 0;
        const diff = valBase - currentStock;
        if (diff === 0) return; 

        await updateDoc(doc(db, 'ingredients', item.id), cleanPayload({ stock: valBase }));
        await addDoc(collection(db, 'logs'), cleanPayload({
            createdAt: Date.now(),
            timestamp: new Date().toLocaleString(),
            itemName: item.name,
            type: diff > 0 ? 'audit-up' : 'audit-down',
            quantity: Math.abs(diff),
            unit: item.unit,
            note: `Multi-Audit: Expected ${currentStock} ${item.unit}, counted ${valBase} ${item.unit}`
        }));
        successCount++;
      }));

      setShowMultiAuditModal(false);
      setSelectedForAudit([]);
      setIsMultiAuditMode(false);
      if (successCount > 0) alert(`Successfully audited ${successCount} items!`);
    } catch (error) {
      console.error("Error saving multi-audit:", error);
      alert("An error occurred during audit saving.");
    } finally {
      setIsAuditing(false);
    }
  };

  const handleExportCSV = () => {
    const headers = ['Item Name', 'Category', 'Current Stock (Purchasing Unit)', 'Min Level (Purchasing Unit)', 'Purchasing Unit', 'Unit Cost (PHP)', 'Status'];
    const csvRows = [headers.join(',')];

    filteredIngredients.forEach(item => {
      const currentStock = item.stock || 0;
      const yieldVal = item.yieldPerPack || 1;
      const uiStock = roundTo2(currentStock / yieldVal);
      const uiMinLevel = roundTo2((item.minLevel || 0) / yieldVal);

      let status = 'Available';
      if (currentStock <= 0) status = 'Out of Stock';
      else if (currentStock <= (item.minLevel || 0)) status = 'Running Low';

      const row = [
        `"${item.name}"`, `"${item.category}"`, uiStock, uiMinLevel, `"${item.purchasingUnit || item.unit}"`, item.unitCost || 0, `"${status}"`
      ];
      csvRows.push(row.join(','));
    });

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Stock_Levels_Report_${new Date().toLocaleDateString().replace(/\//g, '-')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderEmptyState = () => {
      if ((ingredients || []).length === 0) {
          return (
              <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
                  <PackageSearch size={48} className="text-slate-300 mb-4" />
                  <p className="text-slate-600 font-black text-lg mb-1">Your supply catalog is empty.</p>
                  <p className="text-sm text-slate-500 mb-6">You need to add items to your masterlist before you can track stock.</p>
                  <button onClick={() => setView && setView('manage-ingredients')} className="px-6 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-colors shadow-sm">
                      Go to Supply Catalog
                  </button>
              </div>
          );
      }
      if (searchTerm) {
          return (
              <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
                  <Search size={48} className="text-slate-300 mb-4" />
                  <p className="text-slate-600 font-black text-lg mb-1">No results for "{searchTerm}".</p>
                  <p className="text-sm text-slate-500 mb-6">Check your spelling or clear the search to see all items.</p>
                  <button onClick={() => setSearchTerm('')} className="px-6 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors">
                      Clear Search
                  </button>
              </div>
          );
      }
      return (
          <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center">
              <CheckCircle size={48} className="text-slate-300 mb-4" />
              <p className="text-slate-600 font-black text-lg mb-1">No items are currently {inventoryTab.toLowerCase()}.</p>
              <p className="text-sm text-slate-500 mb-6">Try switching your stock filter to see the rest of your inventory.</p>
              <button onClick={() => setInventoryTab('All stock')} className="px-6 py-3 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors">
                  View All Stock
              </button>
          </div>
      );
  };

  const isMultiMode = isMultiAuditMode || isMultiRestockMode;

  return (
    <>
      {/* Multi-Audit Modal Overlay */}
      {showMultiAuditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
            <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200">
                <div className="p-6 sm:p-8 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-3xl">
                  <div>
                    <h3 className="text-xl sm:text-2xl font-black text-slate-800">{selectedForAudit.length > 1 ? 'Batch Stock Audit' : 'Quick Audit'}</h3>
                    <p className="text-xs text-slate-500 font-bold uppercase tracking-widest mt-1">Updating {selectedForAudit.length} items</p>
                  </div>
                  <button onClick={() => setShowMultiAuditModal(false)} className="text-slate-400 hover:text-red-500 bg-white p-2 rounded-full transition-colors shadow-sm border border-slate-100"><X size={18}/></button>
                </div>
                
                <div className="overflow-y-auto p-6 sm:p-8 space-y-4 custom-scrollbar bg-slate-50/50">
                    {selectedForAudit.map(id => {
                        const item = ingredients.find(i => i.id === id);
                        if(!item) return null;
                        
                        const yieldVal = item.yieldPerPack || 1;
                        const dispUnit = item.purchasingUnit || item.unit;
                        const uiExpected = roundTo2((item.stock || 0) / yieldVal);

                        return (
                            <div key={id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                                <div className="flex-1">
                                    <p className="font-bold text-slate-800 text-sm truncate">{item.name}</p>
                                    <p className="text-[10px] text-slate-400 uppercase font-bold mt-1">Expected: {uiExpected} {dispUnit}</p>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Actual:</label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            step="0.01"
                                            className="w-24 p-2 pr-10 rounded-lg bg-slate-50 border border-slate-200 outline-none focus:border-blue-500 transition-all font-black text-slate-800 text-center"
                                            value={multiAuditValues[id]}
                                            onChange={e => setMultiAuditValues({...multiAuditValues, [id]: e.target.value})}
                                        />
                                        <div className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-black text-slate-400 uppercase pointer-events-none">
                                            {dispUnit}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )
                    })}
                </div>
                
                <div className="p-6 border-t border-slate-100 flex gap-4 bg-white rounded-b-3xl">
                    <button onClick={() => setShowMultiAuditModal(false)} className="flex-1 py-4 text-xs font-black text-slate-500 uppercase tracking-widest hover:bg-slate-50 rounded-2xl transition-colors border border-slate-200">Cancel</button>
                    <button onClick={handleSaveMultiAudit} disabled={isAuditing} className="flex-[2] py-4 text-xs font-black text-white uppercase tracking-widest bg-blue-600 rounded-2xl hover:bg-blue-700 shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2">
                        {isAuditing ? <RefreshCw className="animate-spin" size={16}/> : <CheckCircle size={16}/>}
                        {isAuditing ? 'Saving Audit...' : 'Confirm Counts'}
                    </button>
                </div>
            </div>
        </div>
      )}

      {/* Main Stock Levels View */}
      <div className="space-y-6 pb-24"> 
        
        {/* Header Search & Actions */}
        <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-4 rounded-xl border border-slate-200 shadow-sm gap-4">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Search by name..." 
              className="w-full pl-10 pr-4 py-2 bg-slate-50 rounded-lg outline-none border border-transparent focus:border-blue-500 transition-all"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto z-20">
              
              {/* Unified Bulk Actions Dropdown */}
              <div className="relative flex-1 sm:flex-none">
                  <button 
                      onClick={() => setIsBulkDropdownOpen(!isBulkDropdownOpen)}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg font-bold shadow-sm hover:bg-slate-50 transition-all shrink-0 whitespace-nowrap"
                  >
                      <Layers size={18} className="text-purple-500 hidden sm:block" /> Bulk Actions <ChevronDown size={14} className={`transition-transform ${isBulkDropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isBulkDropdownOpen && (
                      <>
                          <div className="fixed inset-0 z-10" onClick={() => setIsBulkDropdownOpen(false)}></div>
                          <div className="absolute right-0 top-full mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg z-30 py-2 animate-in fade-in slide-in-from-top-2">
                              <button 
                                  onClick={() => { toggleMultiRestockMode(); setIsBulkDropdownOpen(false); }}
                                  className="w-full text-left px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-orange-50 hover:text-orange-600 flex items-center gap-2 transition-colors"
                              >
                                  <ShoppingCart size={16} /> Select to Restock
                              </button>
                              <button 
                                  onClick={() => { toggleMultiAuditMode(); setIsBulkDropdownOpen(false); }}
                                  className="w-full text-left px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-600 flex items-center gap-2 transition-colors"
                              >
                                  <CheckSquare size={16} /> Select to Audit
                              </button>
                          </div>
                      </>
                  )}
              </div>

              <button onClick={handleExportCSV} className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg font-bold shadow-md hover:bg-green-700 transition-all shrink-0 whitespace-nowrap">
                <Download size={18} className="hidden sm:block" /> Export
              </button>
          </div>
        </div>

        {/* --- UNIFIED FILTER HEADER --- */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
            
            {/* 1. Stock Status Row - Updated for Mobile Horizontal Scroll */}
            <div className="flex flex-row items-center px-6 py-4 border-b border-slate-100 gap-3 sm:gap-6">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest w-auto sm:w-24 shrink-0">Stock</span>
                <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-3 py-1 scrollbar-hide">
                    
                    <button onClick={() => setInventoryTab('Available')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryTab === 'Available' ? 'bg-green-100/70 border-green-300 text-green-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                       <span className={`w-2 h-2 rounded-full ${inventoryTab === 'Available' ? 'bg-green-600' : 'bg-green-500'}`}></span>
                       Available
                       <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryTab === 'Available' ? 'bg-green-200/70' : 'bg-slate-100 text-slate-500'}`}>{stockCounts.avail}</span>
                    </button>

                    <button onClick={() => setInventoryTab('Running low')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryTab === 'Running low' ? 'bg-orange-100/70 border-orange-300 text-orange-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                       <span className={`w-2 h-2 rounded-full ${inventoryTab === 'Running low' ? 'bg-orange-600' : 'bg-orange-500'}`}></span>
                       Running low
                       <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryTab === 'Running low' ? 'bg-orange-200/70' : 'bg-slate-100 text-slate-500'}`}>{stockCounts.low}</span>
                    </button>

                    <button onClick={() => setInventoryTab('Out of stock')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryTab === 'Out of stock' ? 'bg-red-50 border-red-200 text-red-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                       <span className={`w-2 h-2 rounded-full ${inventoryTab === 'Out of stock' ? 'bg-red-600' : 'bg-red-500'}`}></span>
                       Out of stock
                       <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryTab === 'Out of stock' ? 'bg-red-200' : 'bg-slate-100 text-slate-500'}`}>{stockCounts.oos}</span>
                    </button>

                    <button onClick={() => setInventoryTab('All stock')} className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryTab === 'All stock' ? 'bg-white border-slate-300 text-slate-800 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                       All stock
                       <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryTab === 'All stock' ? 'bg-slate-200' : 'bg-slate-100 text-slate-500'}`}>{stockCounts.all}</span>
                    </button>
                    
                </div>
            </div>

            {/* 2. Category Row - Updated for Mobile Horizontal Scroll */}
            <div className="flex flex-row items-center px-6 py-4 gap-3 sm:gap-6">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest w-auto sm:w-24 shrink-0">Category</span>
                <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap items-center gap-2 py-1 scrollbar-hide">
                    <button
                       onClick={() => setInventoryCategory('All')}
                       className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryCategory === 'All' ? 'bg-slate-800 text-white border-slate-800 shadow-sm' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                    >
                        All
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryCategory === 'All' ? 'bg-slate-700' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts['All']}</span>
                    </button>
                    {ingredientCategories.map(cat => (
                      <button
                        key={cat}
                        onClick={() => setInventoryCategory(cat)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${inventoryCategory === cat ? 'bg-slate-800 text-white border-slate-800 shadow-sm' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                      >
                        {cat}
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${inventoryCategory === cat ? 'bg-slate-700' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts[cat] || 0}</span>
                      </button>
                    ))}
                </div>
            </div>
        </div>

        {/* --- INLINE MODE INDICATOR --- */}
        {isMultiMode && (
          <div className={`px-6 py-4 rounded-xl border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in zoom-in-95 ${
              isMultiRestockMode ? 'bg-orange-50 border-orange-200' : 'bg-blue-50 border-blue-200'
          }`}>
             <div className="flex items-center gap-4">
                 <div className={`p-3 rounded-full ${isMultiRestockMode ? 'bg-orange-100 text-orange-600' : 'bg-blue-100 text-blue-600'}`}>
                     {isMultiRestockMode ? <ShoppingCart size={24} /> : <CheckSquare size={24} />}
                 </div>
                 <div>
                     <p className={`font-black text-lg ${isMultiRestockMode ? 'text-orange-900' : 'text-blue-900'}`}>
                         {isMultiRestockMode ? 'Batch Restock Mode Active' : 'Batch Audit Mode Active'}
                     </p>
                     <p className={`text-sm font-medium ${isMultiRestockMode ? 'text-orange-700' : 'text-blue-700'}`}>
                         Tap the rows below to select items for {isMultiRestockMode ? 'restocking' : 'auditing'}.
                     </p>
                 </div>
             </div>
             <button 
                 onClick={cancelMultiMode}
                 className={`px-5 py-2.5 rounded-lg text-sm font-bold shadow-sm transition-all whitespace-nowrap ${
                     isMultiRestockMode ? 'bg-orange-200 text-orange-900 hover:bg-orange-300' : 'bg-blue-200 text-blue-900 hover:bg-blue-300'
                 }`}
             >
                 Cancel Selection
             </button>
          </div>
        )}

        {/* 1. TABLE VIEW: Hidden on Mobile Portrait, Visible on Desktop/Landscape */}
        <div className="hidden md:block bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-left whitespace-nowrap min-w-max sm:min-w-[600px]">
            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-widest border-b border-slate-100">
              <tr>
                {isMultiMode && (
                    <th 
                        className="px-4 py-4 w-12 text-center sticky-left z-20 cursor-pointer hover:bg-slate-100 transition-colors"
                        onClick={toggleSelectAll}
                        title="Select All Visible"
                    >
                        {isAllSelected 
                            ? <CheckSquare className={`${isMultiRestockMode ? 'text-orange-600' : 'text-blue-600'} mx-auto`} size={18}/> 
                            : <Square className="text-slate-300 hover:text-slate-500 mx-auto transition-colors" size={18}/>
                        }
                    </th>
                )}
                <th className={`px-4 sm:px-6 py-4 sticky-left ${isMultiMode ? 'left-12' : ''}`}>Ingredient Info</th>
                <th className="px-4 sm:px-6 py-4 text-right">Unit Cost</th>
                <th className="px-4 sm:px-6 py-4 text-right">In Stock</th>
                <th className="px-4 sm:px-6 py-4 text-right">Total Value</th>
                <th className="px-4 sm:px-6 py-4 text-center">Status</th>
                <th className="px-4 sm:px-6 py-4 text-center sticky-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredIngredients.length === 0 ? (
                  <tr>
                    <td colSpan={isMultiMode ? "7" : "6"}>
                        {renderEmptyState()}
                    </td>
                  </tr>
                ) : (
                filteredIngredients.map(item => {
                    const currentStock = item.stock || 0;
                    const yieldVal = item.yieldPerPack || 1;
                    const uiStock = roundTo2(currentStock / yieldVal);
                    const uiMinLevel = roundTo2((item.minLevel || 0) / yieldVal);
                    const dispUnit = item.purchasingUnit || item.unit;

                    const isSelected = isMultiAuditMode ? selectedForAudit.includes(item.id) : selectedForRestock.includes(item.id);
                    
                    return (
                        <tr key={item.id} className={`hover:bg-slate-50 group cursor-pointer transition-colors ${isSelected ? (isMultiRestockMode ? 'bg-orange-50/50' : 'bg-blue-50/30') : ''}`} onClick={() => isMultiMode && toggleSelection(item.id)}>
                            
                            {isMultiMode && (
                                <td className="px-4 py-4 sticky-left z-10 bg-white group-hover:bg-slate-50 text-center">
                                    {isSelected 
                                        ? <CheckSquare className={`${isMultiRestockMode ? 'text-orange-600' : 'text-blue-600'} mx-auto`} size={18}/> 
                                        : <Square className="text-slate-300 mx-auto group-hover:text-blue-300 transition-colors" size={18}/>
                                    }
                                </td>
                            )}

                            <td className={`px-4 sm:px-6 py-4 sticky-left group-hover:bg-slate-50 transition-colors ${isMultiMode ? 'left-12' : ''}`}>
                                <p className="font-bold text-slate-800">{item.name}</p>
                                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                    <span className="text-[9px] px-1.5 py-0.5 bg-slate-200 rounded text-slate-700 font-bold tracking-wide uppercase">{item.category}</span>
                                    <span className="text-[9px] px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-bold tracking-wide uppercase">
                                        Min: {uiMinLevel} {dispUnit}
                                    </span>
                                </div>
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right">
                                <span className="text-slate-600 font-medium">{formatPHP(item.unitCost)}</span>
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right">
                                <p className="font-black text-blue-800 text-lg">{uiStock} <span className="text-[10px] text-slate-400 font-normal uppercase">{dispUnit}</span></p>
                                {(item.purchasingUnit && item.purchasingUnit !== item.unit) && (
                                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">({currentStock} {item.unit})</p>
                                )}
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right">
                                <p className="font-black text-slate-800">{formatPHP(currentStock * (item.unitCost || 0))}</p>
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-center">
                                {currentStock <= 0 ? (
                                    <span className="px-2 py-1 bg-red-100 text-red-700 text-[10px] font-black uppercase rounded shadow-sm">Out of Stock</span>
                                ) : currentStock <= (item.minLevel || 0) ? (
                                    <span className="px-2 py-1 bg-orange-100 text-orange-700 text-[10px] font-black uppercase rounded shadow-sm">Running Low</span>
                                ) : (
                                    <span className="px-2 py-1 bg-green-100 text-green-700 text-[10px] font-black uppercase rounded shadow-sm">Available</span>
                                )}
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-center sticky-right group-hover:bg-slate-50 transition-colors" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-2">
                                    <button 
                                      onClick={() => handleRestock(item)}
                                      disabled={isMultiMode}
                                      className={`px-3 py-2 text-[10px] font-black uppercase tracking-widest transition-all rounded-lg flex items-center justify-center gap-1.5 ${isMultiMode ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : 'bg-white text-orange-600 hover:bg-orange-600 hover:text-white shadow-sm border border-slate-200 hover:border-transparent'}`}
                                      title="Restock Item"
                                    >
                                      <ShoppingCart size={14} /> Restock
                                    </button>
                                    <button 
                                      onClick={() => handleQuickAudit(item.id)}
                                      disabled={isMultiMode}
                                      className={`px-3 py-2 text-[10px] font-black uppercase tracking-widest transition-all rounded-lg flex items-center justify-center gap-1.5 ${isMultiMode ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-800 shadow-sm border border-slate-200'}`}
                                      title="Quick Audit"
                                    >
                                      <CheckSquare size={14} /> Quick Audit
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

        {/* 2. CARD VIEW: Visible ONLY on Mobile Portrait - Updated for tighter spacing & contrast */}
        <div className="md:hidden flex flex-col gap-3">
          
          {/* Mobile Select All Header */}
          {isMultiMode && filteredIngredients.length > 0 && (
             <div 
                onClick={toggleSelectAll}
                className={`mx-4 p-4 rounded-2xl border shadow-sm flex items-center justify-between transition-colors cursor-pointer ${isAllSelected ? (isMultiRestockMode ? 'bg-orange-100 border-orange-300' : 'bg-blue-100 border-blue-300') : 'bg-white border-slate-200'}`}
             >
                <span className="text-sm font-bold text-slate-700">Select All {filteredIngredients.length} Items</span>
                {isAllSelected 
                    ? <CheckSquare className={isMultiRestockMode ? "text-orange-600" : "text-blue-600"} size={20}/> 
                    : <Square className="text-slate-300" size={20}/>
                }
             </div>
          )}

          {filteredIngredients.length === 0 ? (
              <div className="mx-4">{renderEmptyState()}</div>
            ) : (
            filteredIngredients.map(item => {
                const currentStock = item.stock || 0;
                const yieldVal = item.yieldPerPack || 1;
                const uiStock = roundTo2(currentStock / yieldVal);
                const uiMinLevel = roundTo2((item.minLevel || 0) / yieldVal);
                const dispUnit = item.purchasingUnit || item.unit;
                
                const isSelected = isMultiAuditMode ? selectedForAudit.includes(item.id) : selectedForRestock.includes(item.id);

                return (
                    <div 
                        key={item.id} 
                        onClick={() => isMultiMode && toggleSelection(item.id)}
                        className={`mx-4 p-3 rounded-2xl border shadow-sm flex flex-col gap-2 transition-colors ${isSelected ? (isMultiRestockMode ? 'bg-orange-50 border-orange-300' : 'bg-blue-50 border-blue-300') : 'bg-white border-slate-200'}`}
                    >
                        <div className="flex justify-between items-start">
                            <div className="min-w-0 pr-2 flex items-start gap-2.5">
                                {isMultiMode && (
                                    <div className="mt-1 shrink-0">
                                        {isSelected ? <CheckSquare className={isMultiRestockMode ? "text-orange-600" : "text-blue-600"} size={18}/> : <Square className="text-slate-300" size={18}/>}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <p className="font-black text-slate-800 text-base leading-tight truncate">{item.name}</p>
                                </div>
                            </div>
                            <div className="shrink-0">
                                {currentStock <= 0 ? (
                                    <span className="px-1.5 py-0.5 bg-red-100 text-red-700 text-[8px] font-black uppercase rounded shadow-sm">OOS</span>
                                ) : currentStock <= (item.minLevel || 0) ? (
                                    <span className="px-1.5 py-0.5 bg-orange-100 text-orange-700 text-[8px] font-black uppercase rounded shadow-sm">Low</span>
                                ) : (
                                    <span className="px-1.5 py-0.5 bg-green-100 text-green-700 text-[8px] font-black uppercase rounded shadow-sm">OK</span>
                                )}
                            </div>
                        </div>
                        
                        {/* Mobile Data Block - Vertical Divider & Contrast */}
                        <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 flex items-stretch mt-0.5">
                            <div className="flex-1 flex flex-col justify-center">
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Unit Cost</p>
                                <p className="text-sm font-black text-slate-700">{formatPHP(item.unitCost)}</p>
                                <p className="text-[9px] text-slate-500 font-bold mt-1">Total: {formatPHP(currentStock * (item.unitCost || 0))}</p>
                            </div>
                            <div className="w-px bg-slate-200 mx-3 my-1 shrink-0"></div>
                            <div className="flex-1 text-right flex flex-col justify-center">
                                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">In Stock</p>
                                <p className="text-xl font-black text-blue-800 leading-none">{uiStock} <span className="text-[10px] font-normal text-slate-400 uppercase">{dispUnit}</span></p>
                                {(item.purchasingUnit && item.purchasingUnit !== item.unit) && (
                                    <p className="text-[9px] text-slate-500 font-bold mt-1">({currentStock} {item.unit})</p>
                                )}
                                <p className="text-[9px] text-slate-500 font-bold mt-1 uppercase tracking-wide">Min: {uiMinLevel} {dispUnit}</p>
                            </div>
                        </div>

                        {!isMultiMode && (
                            <div className="flex gap-2 mt-0.5 pt-2 border-t border-slate-100">
                                <button 
                                    onClick={(e) => { e.stopPropagation(); handleRestock(item); }}
                                    className="flex-1 py-2.5 bg-white border border-slate-200 shadow-sm text-orange-600 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2"
                                >
                                    <ShoppingCart size={14} /> Restock
                                </button>
                                <button 
                                    onClick={(e) => { e.stopPropagation(); handleQuickAudit(item.id); }}
                                    className="flex-1 py-2.5 bg-slate-50 border border-slate-200 shadow-sm text-slate-600 rounded-xl text-xs font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2"
                                >
                                    <CheckSquare size={14} /> Audit
                                </button>
                            </div>
                        )}
                    </div>
                )
            })
          )}
        </div>
      </div>

      {/* --- FLOATING BARS --- */}
      {(isMultiAuditMode && selectedForAudit.length > 0) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[92%] max-w-xl bg-slate-900 text-white p-4 rounded-2xl flex justify-between items-center shadow-2xl z-[40] border border-slate-700 animate-in slide-in-from-bottom-5">
            <div className="flex items-center gap-3">
               <div className="w-10 h-10 bg-blue-500 rounded-full flex items-center justify-center relative shadow-inner">
                  <CheckSquare size={18} />
               </div>
               <div>
                   <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Audit List</p>
                   <p className="font-black text-lg leading-none text-white">{selectedForAudit.length} Items</p>
               </div>
            </div>
            <button 
                onClick={openMultiAuditModal}
                className="bg-white text-slate-900 hover:bg-blue-50 hover:text-blue-600 px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-colors flex items-center gap-2 active:scale-95"
            >
                Start Audit
            </button>
        </div>
      )}

      {(isMultiRestockMode && selectedForRestock.length > 0) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[92%] max-w-xl bg-slate-900 text-white p-4 rounded-2xl flex justify-between items-center shadow-2xl z-[40] border border-slate-700 animate-in slide-in-from-bottom-5">
            <div className="flex items-center gap-3">
               <div className="w-10 h-10 bg-orange-500 rounded-full flex items-center justify-center relative shadow-inner">
                  <ShoppingCart size={18} />
               </div>
               <div>
                   <p className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">Restock List</p>
                   <p className="font-black text-lg leading-none text-white">{selectedForRestock.length} Items</p>
               </div>
            </div>
            <button 
                onClick={handleBatchRestock}
                className="bg-white text-slate-900 hover:bg-orange-50 hover:text-orange-600 px-5 py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-colors flex items-center gap-2 active:scale-95"
            >
                Proceed
            </button>
        </div>
      )}
    </>
  );
};

export default StockLevels;