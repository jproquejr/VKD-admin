import React, { useState, useEffect } from 'react';
import { ShoppingCart, PlusCircle, Trash2, TrendingUp, TrendingDown, Equal, AlertTriangle, Search, CheckCircle, Ban, List, LayoutGrid } from 'lucide-react';
import { doc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload, roundTo2 } from '../utils/formatters';
import SearchableSelect from '../components/SearchableSelect';

const Procurement = ({ setView, procurementPrefill, setProcurementPrefill }) => {
  const { ingredients } = useInventory();
  
  // Tab States
  const [activeTab, setActiveTab] = useState('needs-attention'); // 'needs-attention' | 'receive-stocks'
  const [attentionSubTab, setAttentionSubTab] = useState('oos'); // 'oos' | 'low'
  const [receiveViewMode, setReceiveViewMode] = useState('cards'); // 'spreadsheet' | 'cards'

  const [procurementForm, setProcurementForm] = useState({ 
    items: [{ ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }], 
    note: '' 
  });

  // Automatically load the prefilled items if passed from the Dashboard
  useEffect(() => {
    if (procurementPrefill) {
      setActiveTab('receive-stocks');
      // Support both the new array format and fallback to single object format
      const itemsToLoad = Array.isArray(procurementPrefill) ? procurementPrefill : [procurementPrefill];
      
      if (itemsToLoad.length > 0) {
        const newFormItems = itemsToLoad.map(item => ({
          ingredientId: item.id, 
          quantity: '', 
          purchasePrice: '', 
          expiryDate: '' 
        }));

        setProcurementForm({ 
          items: newFormItems, 
          note: '' 
        });
      }
      
      // Clear it out so it doesn't get stuck when returning to this view later
      setProcurementPrefill(null);
    }
  }, [procurementPrefill, setProcurementPrefill]);

  const handleBatchProcurement = async (e) => {
    e.preventDefault();
    const validItems = procurementForm.items.filter(item => item.ingredientId && item.quantity > 0 && item.purchasePrice >= 0);
    if (validItems.length === 0) return;

    try {
      for (const req of validItems) {
        const qty = parseFloat(req.quantity);
        const totalPrice = parseFloat(req.purchasePrice) || 0;
        const targetIngredient = ingredients.find(i => i.id === req.ingredientId);
        
        if (targetIngredient) {
          const currentStock = targetIngredient.stock || 0;
          const currentUnitCost = targetIngredient.unitCost || 0;
          const yieldMultiplier = targetIngredient.yieldPerPack || 1;
          
          const baseUnitQtyToAdd = qty * yieldMultiplier;
          
          let newUnitCost = currentUnitCost;
          if (currentStock + baseUnitQtyToAdd > 0) {
            newUnitCost = ((currentStock * currentUnitCost) + totalPrice) / (currentStock + baseUnitQtyToAdd);
          }

          // --- NEW EXPIRY DATE LOGIC ---
          let finalExpiryDate = req.expiryDate;
          if (!finalExpiryDate && targetIngredient.shelfLife) {
              const expDate = new Date();
              expDate.setDate(expDate.getDate() + parseInt(targetIngredient.shelfLife));
              finalExpiryDate = expDate.toISOString().split('T')[0];
          }

          await updateDoc(doc(db, 'ingredients', targetIngredient.id), cleanPayload({
            stock: currentStock + baseUnitQtyToAdd,
            unitCost: newUnitCost,
            expiryDate: finalExpiryDate || ''
          }));
          
          const purUnit = targetIngredient.purchasingUnit || targetIngredient.unit;
          const unitPrice = totalPrice / qty;

          await addDoc(collection(db, 'logs'), cleanPayload({
            createdAt: Date.now(),
            timestamp: new Date().toLocaleString(),
            itemName: targetIngredient.name,
            type: 'procurement',
            quantity: baseUnitQtyToAdd,
            unit: targetIngredient.unit,
            purchasePrice: totalPrice, // DATA INJECTION: Explicitly added for ActivityLog summary blocks
            note: req.expiryDate 
              ? `Bought ${qty} ${purUnit} for ${formatPHP(totalPrice)} (${formatPHP(unitPrice)}/ea). Added ${baseUnitQtyToAdd} ${targetIngredient.unit}. ${procurementForm.note || ''} (Expiry: ${req.expiryDate})` 
              : `Bought ${qty} ${purUnit} for ${formatPHP(totalPrice)} (${formatPHP(unitPrice)}/ea). Added ${baseUnitQtyToAdd} ${targetIngredient.unit}. ${procurementForm.note || ''}`
          }));
        }
      }
      setProcurementForm({ items: [{ ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }], note: '' });
      setView('history');
    } catch (error) {
      console.error("Error during procurement:", error);
    }
  };

  // Helper to toggle items in the Needs Attention list
  const toggleAttentionItemInQueue = (ing) => {
    setProcurementForm(prev => {
        const isCurrentlyQueued = prev.items.some(item => item.ingredientId === ing.id);
        
        if (isCurrentlyQueued) {
            // Remove from queue
            const newItems = prev.items.filter(item => item.ingredientId !== ing.id);
            return {
                ...prev,
                // Ensure at least one empty row remains if the queue is completely emptied
                items: newItems.length > 0 ? newItems : [{ ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }]
            };
        } else {
            // Add to queue
            const isFirstItemEmpty = prev.items.length === 1 && !prev.items[0].ingredientId;
            const newItem = { ingredientId: ing.id, quantity: '', purchasePrice: '', expiryDate: '' };
            return {
                ...prev,
                items: isFirstItemEmpty ? [newItem] : [...prev.items, newItem]
            };
        }
    });
  };

  const isIngredientInQueue = (id) => {
      return procurementForm.items.some(item => item.ingredientId === id);
  };

  const outOfStockItems = ingredients.filter(i => (i.stock || 0) <= 0);
  const runningLowItems = ingredients.filter(i => (i.stock || 0) > 0 && (i.stock || 0) <= (i.minLevel || 0));

  const itemsInQueueCount = procurementForm.items.filter(i => i.ingredientId).length;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-24">
      

      {/* --- UNIFIED TAB NAVIGATION --- */}
      <div className="max-w-4xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
          <div className="flex p-1.5 bg-slate-50 border-b border-slate-100">
              <button 
                type="button"
                className={`flex-1 py-3 text-[10px] sm:text-xs font-black uppercase tracking-widest rounded-xl transition-all ${activeTab === 'needs-attention' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-400 hover:text-slate-600'}`}
                onClick={() => setActiveTab('needs-attention')}
              >
                Needs Attention 
                {(outOfStockItems.length + runningLowItems.length) > 0 && <span className="ml-2 bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full text-[9px]">{outOfStockItems.length + runningLowItems.length}</span>}
              </button>
              <button 
                type="button"
                className={`flex-1 py-3 text-[10px] sm:text-xs font-black uppercase tracking-widest rounded-xl transition-all flex justify-center items-center gap-2 ${activeTab === 'receive-stocks' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-400 hover:text-slate-600'}`}
                onClick={() => setActiveTab('receive-stocks')}
              >
                Receive Stocks
                {itemsInQueueCount > 0 && <span className="bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded-full text-[9px]">{itemsInQueueCount} Queued</span>}
              </button>
          </div>

          {activeTab === 'needs-attention' && (
              <div className="flex items-center px-4 py-3 gap-2 overflow-x-auto bg-white">
                  <button
                      onClick={() => setAttentionSubTab('oos')}
                      className={`px-4 py-2 flex items-center gap-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap ${attentionSubTab === 'oos' ? 'bg-red-50 text-red-600' : 'text-slate-500 hover:bg-slate-50'}`}
                  >
                      Out of stock
                      <span className={`px-2 py-0.5 rounded-md text-[10px] ${attentionSubTab === 'oos' ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-500'}`}>{outOfStockItems.length}</span>
                  </button>
                  <button
                      onClick={() => setAttentionSubTab('low')}
                      className={`px-4 py-2 flex items-center gap-2 text-sm font-bold rounded-lg transition-all whitespace-nowrap ${attentionSubTab === 'low' ? 'bg-orange-50 text-orange-600' : 'text-slate-500 hover:bg-slate-50'}`}
                  >
                      Running low
                      <span className={`px-2 py-0.5 rounded-md text-[10px] ${attentionSubTab === 'low' ? 'bg-orange-100 text-orange-600' : 'bg-slate-100 text-slate-500'}`}>{runningLowItems.length}</span>
                  </button>
              </div>
          )}

          {activeTab === 'receive-stocks' && (
              <div className="flex justify-between items-center px-4 py-3 bg-white">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2 hidden sm:block">View Mode</span>
                  <div className="flex bg-slate-100 p-1 rounded-lg w-full sm:w-auto">
                    <button
                        onClick={() => setReceiveViewMode('cards')}
                        className={`flex-1 sm:flex-none px-4 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all flex items-center justify-center gap-1.5 ${receiveViewMode === 'cards' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <LayoutGrid size={14}/> Cards
                    </button>
                    <button
                        onClick={() => setReceiveViewMode('spreadsheet')}
                        className={`flex-1 sm:flex-none px-4 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-md transition-all flex items-center justify-center gap-1.5 ${receiveViewMode === 'spreadsheet' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <List size={14}/> Spreadsheet
                    </button>
                 </div>
              </div>
          )}
      </div>

      {/* =========================================================================
          TAB 1: NEEDS ATTENTION (QUEUE BUILDER)
         ========================================================================= */}
      {activeTab === 'needs-attention' && (
          <div className="max-w-4xl mx-auto space-y-6">
             <div className="space-y-3">
                {(attentionSubTab === 'oos' ? outOfStockItems : runningLowItems).length === 0 ? (
                    <div className="p-12 text-center bg-slate-50 rounded-3xl border-2 border-dashed border-slate-200">
                      <CheckCircle className="mx-auto text-emerald-400 mb-2" size={32} />
                      <p className="text-slate-500 font-bold text-sm">All good! No items found in this category.</p>
                    </div>
                ) : (
                    (attentionSubTab === 'oos' ? outOfStockItems : runningLowItems).map(item => {
                        const inQueue = isIngredientInQueue(item.id);
                        const uiStock = roundTo2((item.stock || 0) / (item.yieldPerPack || 1));
                        const dispUnit = item.purchasingUnit || item.unit;

                        return (
                           <div key={item.id} className={`p-4 rounded-2xl border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-all ${inQueue ? 'bg-blue-50 border-blue-200 opacity-60' : 'bg-white border-slate-200 shadow-sm hover:border-blue-300'}`}>
                              <div className="flex-1 min-w-0">
                                  <h5 className={`font-black text-lg truncate ${inQueue ? 'text-blue-800' : 'text-slate-800'}`}>{item.name}</h5>
                                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">{item.category}</p>
                              </div>
                              <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end">
                                  <div className="flex flex-col items-start sm:items-end">
                                      <span className={`text-xl font-black leading-none ${attentionSubTab === 'oos' ? 'text-red-500' : 'text-orange-500'}`}>
                                          {uiStock} <span className="text-[10px] font-bold opacity-50 uppercase tracking-widest">{dispUnit}</span>
                                      </span>
                                      <span className="text-[10px] font-bold text-slate-400 uppercase">Min Level: {item.minLevel || 0}</span>
                                  </div>
                                  <button 
                                      onClick={() => toggleAttentionItemInQueue(item)}
                                      className={`px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shrink-0 flex items-center gap-1.5 shadow-sm active:scale-95 group ${inQueue ? 'bg-blue-50 border border-blue-200 text-blue-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200' : 'bg-white border border-slate-200 text-blue-600 hover:bg-blue-50'}`}
                                  >
                                      {inQueue ? <Trash2 size={14} className="hidden group-hover:block"/> : <PlusCircle size={14}/>}
                                      {inQueue ? <CheckCircle size={14} className="group-hover:hidden"/> : null}
                                      
                                      <span className="group-hover:hidden">{inQueue ? 'Queued' : 'Add to Procure'}</span>
                                      <span className="hidden group-hover:block">{inQueue ? 'Remove' : 'Add to Procure'}</span>
                                  </button>
                              </div>
                           </div>
                        )
                    })
                )}
             </div>
          </div>
      )}

      {/* --- FLOATING QUEUE BAR (Visible only in Needs Attention Tab) --- */}
      {activeTab === 'needs-attention' && itemsInQueueCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-lg bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 p-4 z-40 flex justify-between items-center animate-in slide-in-from-bottom-10">
            <div className="flex items-center gap-4 px-2">
                <button 
                  onClick={() => { if(window.confirm("Clear all items in the procurement queue?")) setProcurementForm(prev => ({ ...prev, items: [{ ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }] })); }}
                  className="w-10 h-10 bg-slate-800 text-slate-400 hover:text-red-500 rounded-full flex items-center justify-center transition-colors"
                  title="Clear Queue"
                >
                    <Trash2 size={18} />
                </button>
                <div>
                    <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">Procurement Queue</p>
                    <p className="text-lg font-black text-white leading-none">{itemsInQueueCount} Items Selected</p>
                </div>
            </div>
            <button 
                onClick={() => setActiveTab('receive-stocks')}
                className="bg-blue-600 text-white px-6 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-blue-700 transition-all active:scale-95 flex items-center gap-2"
            >
                Proceed to Form
            </button>
        </div>
      )}

      {/* =========================================================================
          TAB 2: RECEIVE STOCKS (SPREADSHEET OR FORM)
         ========================================================================= */}
      {activeTab === 'receive-stocks' && (
          <div className="max-w-4xl mx-auto space-y-6">
              <form onSubmit={handleBatchProcurement} className="space-y-6">
                  
                  {/* --- SPREADSHEET VIEW --- */}
                  {receiveViewMode === 'spreadsheet' && (
                      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                          <div className="overflow-x-auto overflow-y-auto max-h-[600px] custom-scrollbar">
                              <table className="w-full text-left border-collapse min-w-[800px]">
                                  <thead className="bg-slate-100 sticky top-0 z-10 text-[10px] uppercase text-slate-500 font-black tracking-widest border-b border-slate-200 shadow-sm">
                                      <tr>
                                          <th className="p-3 border-r border-slate-200 w-12 text-center text-slate-400">#</th>
                                          <th className="p-3 border-r border-slate-200 w-64">Item</th>
                                          <th className="p-3 border-r border-slate-200 w-32">Purchased Qty</th>
                                          <th className="p-3 border-r border-slate-200 w-40">Total Price (₱)</th>
                                          <th className="p-3 border-r border-slate-200 w-40">Expiry (Optional)</th>
                                          <th className="p-3 text-center w-16">Action</th>
                                      </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 bg-white text-sm">
                                      {procurementForm.items.map((item, index) => {
                                          const selectedIngredient = ingredients.find(i => i.id === item.ingredientId);
                                          const purUnit = selectedIngredient ? (selectedIngredient.purchasingUnit || selectedIngredient.unit) : 'Unit';

                                          return (
                                              <tr key={index} className="hover:bg-blue-50/30 transition-colors group">
                                                  <td className="p-2 border-r border-slate-100 text-center text-xs font-bold text-slate-300 group-hover:text-blue-400">{index + 1}</td>
                                                  
                                                  <td className="p-0 border-r border-slate-100 align-top">
                                                      <SearchableSelect 
                                                          required
                                                          buttonClassName="w-full min-h-[48px] p-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 font-bold text-slate-800 text-sm border-none rounded-none"
                                                          value={item.ingredientId}
                                                          options={ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `Stock: ${roundTo2((i.stock || 0) / (i.yieldPerPack || 1))} ${i.purchasingUnit || i.unit}` }))}
                                                          placeholder="Search Item..."
                                                          onChange={(newVal) => {
                                                              const newItems = [...procurementForm.items];
                                                              newItems[index].ingredientId = newVal;
                                                              setProcurementForm({...procurementForm, items: newItems});
                                                          }}
                                                      />
                                                  </td>
                                                  
                                                  <td className="p-0 border-r border-slate-100 align-top relative">
                                                      <input 
                                                          type="number" 
                                                          step="1"
                                                          required
                                                          placeholder="Qty"
                                                          className="w-full min-h-[48px] p-3 pr-12 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 font-bold text-slate-800 text-right"
                                                          value={item.quantity}
                                                          onChange={(e) => {
                                                              const newItems = [...procurementForm.items];
                                                              newItems[index].quantity = e.target.value;
                                                              setProcurementForm({...procurementForm, items: newItems});
                                                          }}
                                                      />
                                                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none uppercase">
                                                          {purUnit}
                                                      </span>
                                                  </td>
                                                  
                                                  <td className="p-0 border-r border-slate-100 align-top relative">
                                                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">₱</span>
                                                      <input 
                                                          type="number" 
                                                          step="1"
                                                          required
                                                          placeholder="0.00"
                                                          className="w-full min-h-[48px] p-3 pl-8 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 font-black text-blue-600 text-right"
                                                          value={item.purchasePrice}
                                                          onChange={(e) => {
                                                              const newItems = [...procurementForm.items];
                                                              newItems[index].purchasePrice = e.target.value;
                                                              setProcurementForm({...procurementForm, items: newItems});
                                                          }}
                                                      />
                                                  </td>
                                                  
                                                  <td className="p-0 border-r border-slate-100 align-top">
                                                      <input 
                                                          type="date"
                                                          className="w-full min-h-[48px] p-3 outline-none bg-transparent focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-600 text-center"
                                                          value={item.expiryDate || ''}
                                                          onChange={(e) => {
                                                              const newItems = [...procurementForm.items];
                                                              newItems[index].expiryDate = e.target.value;
                                                              setProcurementForm({...procurementForm, items: newItems});
                                                          }}
                                                      />
                                                  </td>
                                                  
                                                  <td className="p-0 align-top">
                                                      <button 
                                                          type="button"
                                                          onClick={() => {
                                                              if (procurementForm.items.length === 1) return;
                                                              setProcurementForm({...procurementForm, items: procurementForm.items.filter((_, i) => i !== index)});
                                                          }}
                                                          className="w-full min-h-[48px] flex items-center justify-center text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                                                      >
                                                          <Trash2 size={16} />
                                                      </button>
                                                  </td>
                                              </tr>
                                          )
                                      })}
                                  </tbody>
                              </table>
                          </div>
                          <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
                              <button 
                                  type="button"
                                  onClick={() => setProcurementForm({...procurementForm, items: [...procurementForm.items, { ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }]})}
                                  className="text-xs font-black text-blue-600 flex items-center gap-1.5 hover:bg-blue-100 px-4 py-2.5 rounded-xl transition-all border border-blue-200 bg-white"
                              >
                                  <PlusCircle size={14} /> Add Row
                              </button>
                          </div>
                      </div>
                  )}

                  {/* --- CARDS VIEW (EXISTING LOGIC) --- */}
                  {receiveViewMode === 'cards' && (
                    <div className="space-y-4">
                        <div className="flex justify-between items-start sm:items-center flex-col sm:flex-row gap-2 pb-2">
                          <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Received Items</label>
                          <button 
                            type="button"
                            onClick={() => setProcurementForm({...procurementForm, items: [...procurementForm.items, { ingredientId: '', quantity: '', purchasePrice: '', expiryDate: '' }]})}
                            className="text-xs font-black text-blue-600 flex items-center gap-1 hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-all"
                          >
                            <PlusCircle size={14} /> Add Item Card
                          </button>
                        </div>
                        
                        <div className="space-y-3">
                          {procurementForm.items.map((item, index) => {
                            const selectedIngredient = ingredients.find(i => i.id === item.ingredientId);
                            return (
                              <div key={index} className="flex flex-col gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                                  <div className="flex justify-between items-center gap-3">
                                    <div className="flex-1 min-w-0">
                                      <SearchableSelect 
                                        required
                                        buttonClassName="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 outline-none shadow-sm text-sm font-bold"
                                        value={item.ingredientId}
                                        options={ingredients.map(i => ({ value: i.id, label: i.name, subLabel: `Stock: ${roundTo2((i.stock || 0) / (i.yieldPerPack || 1))} ${i.purchasingUnit || i.unit}` }))}
                                        placeholder="Search Item..."
                                        onChange={(newVal) => {
                                          const newItems = [...procurementForm.items];
                                          newItems[index].ingredientId = newVal;
                                          setProcurementForm({...procurementForm, items: newItems});
                                        }}
                                      />
                                    </div>
                                    <button 
                                      type="button"
                                      onClick={() => {
                                        if (procurementForm.items.length === 1) return;
                                        setProcurementForm({...procurementForm, items: procurementForm.items.filter((_, i) => i !== index)});
                                      }}
                                      className="p-3 text-slate-400 hover:text-red-500 hover:bg-red-50 bg-slate-50 border border-slate-200 rounded-xl transition-colors shrink-0 flex justify-center items-center"
                                    >
                                      <Trash2 size={20} />
                                    </button>
                                  </div>
                                  
                                  {/* Mobile layout changed: 2 cols on mobile, 3 cols on desktop */}
                                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                    <div className="relative w-full">
                                      <input 
                                        type="number" 
                                        step="1"
                                        required
                                        placeholder="Qty"
                                        className="w-full p-3 pr-12 md:pr-16 rounded-xl bg-slate-50 border border-slate-200 outline-none shadow-sm transition-all focus:bg-white focus:border-blue-500 font-bold"
                                        value={item.quantity}
                                        onChange={(e) => {
                                          const newItems = [...procurementForm.items];
                                          newItems[index].quantity = e.target.value;
                                          setProcurementForm({...procurementForm, items: newItems});
                                        }}
                                      />
                                      <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none truncate max-w-[50px] uppercase">
                                        {selectedIngredient ? (selectedIngredient.purchasingUnit || selectedIngredient.unit) : 'Unit'}
                                      </div>
                                    </div>
                                    
                                    <div className="relative w-full">
                                      <input 
                                        type="number" 
                                        step="1"
                                        required
                                        placeholder="Total Price"
                                        className="w-full p-3 pl-8 rounded-xl bg-slate-50 border border-slate-200 outline-none shadow-sm transition-all focus:bg-white focus:border-blue-500 font-black text-blue-600"
                                        value={item.purchasePrice}
                                        onChange={(e) => {
                                          const newItems = [...procurementForm.items];
                                          newItems[index].purchasePrice = e.target.value;
                                          setProcurementForm({...procurementForm, items: newItems});
                                        }}
                                      />
                                      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 pointer-events-none">
                                        ₱
                                      </div>
                                    </div>

                                    <div className="col-span-2 md:col-span-1 flex items-center w-full bg-slate-50 border border-slate-200 rounded-xl px-3 shadow-sm focus-within:bg-white focus-within:border-blue-500 transition-all overflow-hidden">
                                      <span className="text-[10px] font-bold text-slate-400 uppercase mr-2 whitespace-nowrap shrink-0">Expiry (Optional)</span>
                                      <input 
                                        type="date"
                                        className="w-full py-3 bg-transparent outline-none text-sm font-bold text-slate-700 min-w-0"
                                        value={item.expiryDate || ''}
                                        onChange={(e) => {
                                          const newItems = [...procurementForm.items];
                                          newItems[index].expiryDate = e.target.value;
                                          setProcurementForm({...procurementForm, items: newItems});
                                        }}
                                      />
                                    </div>
                                  </div>
                                  
                                  {/* Visual Helper: Current Cost vs Calculated New Cost */}
                                  {selectedIngredient && (
                                    <div className={`flex flex-col sm:flex-row justify-between w-full pt-3 border-t border-slate-100 mt-2 gap-3`}>
                                       
                                       {(() => {
                                          const currentCostPerPurUnit = (selectedIngredient.unitCost || 0) * (selectedIngredient.yieldPerPack || 1);
                                          const newCostPerPurUnit = (item.quantity && item.purchasePrice) ? ((parseFloat(item.purchasePrice) || 0) / (parseFloat(item.quantity) || 1)) : null;
                                          
                                          let priceIndicator = null;
                                          if (newCostPerPurUnit !== null && currentCostPerPurUnit > 0) {
                                              if (newCostPerPurUnit > currentCostPerPurUnit) {
                                                  priceIndicator = <span className="flex items-center gap-0.5 text-red-500 bg-red-50 px-1.5 py-0.5 rounded font-black text-[9px]"><TrendingUp size={10}/> {(((newCostPerPurUnit - currentCostPerPurUnit) / currentCostPerPurUnit) * 100).toFixed(1)}%</span>;
                                              } else if (newCostPerPurUnit < currentCostPerPurUnit) {
                                                  priceIndicator = <span className="flex items-center gap-0.5 text-green-600 bg-green-50 px-1.5 py-0.5 rounded font-black text-[9px]"><TrendingDown size={10}/> {Math.abs(((newCostPerPurUnit - currentCostPerPurUnit) / currentCostPerPurUnit) * 100).toFixed(1)}%</span>;
                                              } else {
                                                  priceIndicator = <span className="flex items-center gap-0.5 text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded font-black text-[9px]"><Equal size={10}/> No Change</span>;
                                              }
                                          }

                                          return (
                                            <>
                                              <div className="flex flex-col">
                                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-0.5">Current System Cost</span>
                                                <span className="text-sm font-bold text-slate-600">{formatPHP(currentCostPerPurUnit)} <span className="text-[10px] font-medium text-slate-400">/ {selectedIngredient.purchasingUnit || selectedIngredient.unit}</span></span>
                                              </div>
                                              
                                              {(item.quantity && item.purchasePrice) && (
                                                <div className="flex flex-col sm:items-end sm:text-right">
                                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2 mb-0.5">
                                                    Calculated New Cost {priceIndicator}
                                                  </span>
                                                  <span className="text-sm font-black text-blue-600">{formatPHP(newCostPerPurUnit)} <span className="text-[10px] font-medium text-blue-400">/ {selectedIngredient.purchasingUnit || selectedIngredient.unit}</span></span>
                                                </div>
                                              )}
                                            </>
                                          );
                                       })()}
                                    </div>
                                  )}
                              </div>
                            );
                          })}
                        </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Global Batch Note</label>
                    <textarea 
                      className="w-full p-4 rounded-2xl bg-white border border-slate-200 outline-none focus:border-blue-500 transition-all shadow-sm"
                      rows="2"
                      placeholder="e.g. Weekly delivery from Supplier Y. Paid via GCash."
                      value={procurementForm.note}
                      onChange={(e) => setProcurementForm({...procurementForm, note: e.target.value})}
                    ></textarea>
                  </div>

                  <div className="pt-4 flex flex-col sm:flex-row gap-4 sm:gap-6 border-t border-slate-200">
                    <button type="button" onClick={() => setView('dashboard')} className="w-full sm:flex-1 py-4 font-black text-slate-400 uppercase tracking-widest text-sm hover:text-slate-600 transition-colors bg-white rounded-2xl shadow-sm border border-slate-200">Cancel</button>
                    <button type="submit" className="w-full sm:flex-1 py-4 rounded-2xl text-white font-black uppercase tracking-widest shadow-xl transition-all active:scale-95 bg-blue-600 hover:bg-blue-700">
                      Confirm Procurement
                    </button>
                  </div>
              </form>
          </div>
      )}
    </div>
  );
};

export default Procurement;