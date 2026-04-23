import React, { useState } from 'react';
import { CheckSquare, Filter, Search } from 'lucide-react';
import { doc, updateDoc, addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { cleanPayload } from '../utils/formatters';

const StockAudit = ({ setView }) => {
  const { ingredients, ingredientCategories } = useInventory();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [inventoryCategory, setInventoryCategory] = useState('All');
  const [auditItems, setAuditItems] = useState({});

  const handleSaveBulkAudit = async (e) => {
    e.preventDefault();
    try {
      const updates = [];
      for (const [id, newVal] of Object.entries(auditItems)) {
        if (newVal === '' || isNaN(newVal)) continue;
        const val = parseFloat(newVal);
        const item = ingredients.find(i => i.id === id);
        if (item && item.stock !== val && val >= 0) {
          const diff = val - (item.stock || 0);
          updates.push({
            item,
            val,
            diff,
            type: diff > 0 ? 'audit-up' : 'audit-down'
          });
        }
      }

      for (const update of updates) {
        await updateDoc(doc(db, 'ingredients', update.item.id), cleanPayload({ stock: update.val }));
        await addDoc(collection(db, 'logs'), cleanPayload({
          createdAt: Date.now(),
          timestamp: new Date().toLocaleString(),
          itemName: update.item.name,
          type: update.type,
          quantity: Math.abs(update.diff),
          unit: update.item.unit,
          note: `Bulk audit: Expected ${update.item.stock || 0}, counted ${update.val}`
        }));
      }
      setAuditItems({});
      setView('history');
    } catch (error) {
      console.error("Error saving bulk audit:", error);
    }
  };

  // Pre-filter the ingredients so we don't repeat the logic for both Table and Card views
  const filteredIngredients = ingredients
    .filter(i => (inventoryCategory === 'All' || i.category === inventoryCategory))
    .filter(i => i.name.toLowerCase().includes(searchTerm.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="p-6 sm:p-8 bg-teal-700 text-white rounded-3xl shadow-sm flex items-center justify-between">
        <div>
            <h3 className="text-2xl sm:text-3xl font-black flex items-center gap-3 sm:gap-4">
              <CheckSquare size={32} className="shrink-0" />
              Stock Audit
            </h3>
            <p className="opacity-90 mt-2 font-medium text-sm sm:text-base">
              Perform routine inventory counts. Discrepancies will be safely logged without affecting financial metrics.
            </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        {/* Search & Filter Header */}
        <div className="p-4 border-b border-slate-100 flex flex-col gap-4 bg-slate-50/50">
          
          {/* 1. Search Bar (Moved to top, full width) */}
          <div className="relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              type="text" 
              placeholder="Search inventory..." 
              className="w-full pl-10 pr-4 py-3 bg-white rounded-xl border border-slate-200 outline-none transition-all focus:border-teal-500 shadow-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          {/* 2. Categories Filter (Moved below search) */}
          <div className="flex items-center gap-2 overflow-x-auto w-full scrollbar-hide pb-1 sm:pb-0">
            <Filter size={16} className="text-slate-400 mr-2 shrink-0" />
            {['All', ...ingredientCategories].map(cat => (
              <button
                key={cat}
                onClick={() => setInventoryCategory(cat)}
                className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                  inventoryCategory === cat 
                    ? 'bg-teal-100 text-teal-700 shadow-sm' 
                    : 'bg-white text-slate-500 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

        </div>

        <form onSubmit={handleSaveBulkAudit} className="flex flex-col">
          
          {/* 1. TABLE VIEW: Hidden on Mobile Portrait, Visible on Desktop/Landscape */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left whitespace-nowrap min-w-[600px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold tracking-widest border-b border-slate-100">
                <tr>
                  <th className="px-6 py-4 sticky-left">Ingredient Info</th>
                  <th className="px-6 py-4 text-right">Expected Stock</th>
                  <th className="px-6 py-4 text-center sticky-right">Actual Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredIngredients.length === 0 ? (
                  <tr>
                    <td colSpan="3" className="px-6 py-12 text-center text-slate-400 italic">No ingredients found.</td>
                  </tr>
                ) : (
                  filteredIngredients.map(item => (
                    <tr key={item.id} className="hover:bg-slate-50 group">
                      <td className="px-6 py-4 sticky-left group-hover:bg-slate-50 transition-colors">
                        <p className="font-bold text-slate-800">{item.name}</p>
                        <span className="text-[9px] px-1.5 py-0.5 bg-slate-200 rounded text-slate-700 font-bold tracking-wide mt-1 inline-block">{item.category}</span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <p className="font-black text-slate-500">{item.stock} <span className="text-[10px] font-normal uppercase">{item.unit}</span></p>
                      </td>
                      <td className="px-6 py-4 flex justify-center sticky-right group-hover:bg-slate-50 transition-colors">
                          <div className="relative w-32">
                            <input 
                              type="number" 
                              step="any" 
                              placeholder="Count..."
                              className="w-full p-2 pr-10 rounded-lg border border-slate-200 outline-none text-right font-bold focus:border-teal-500 transition-colors bg-white"
                              value={auditItems[item.id] !== undefined ? auditItems[item.id] : ''}
                              onChange={(e) => setAuditItems({...auditItems, [item.id]: e.target.value})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 uppercase pointer-events-none">{item.unit}</span>
                          </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* 2. CARD VIEW: Visible ONLY on Mobile Portrait */}
          <div className="md:hidden flex flex-col gap-3 p-4 bg-slate-50/30">
            {filteredIngredients.length === 0 ? (
               <div className="p-8 text-center text-slate-400 italic bg-white rounded-xl border border-slate-200">No ingredients found.</div>
            ) : (
              filteredIngredients.map(item => (
                <div key={item.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-4">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0 pr-2">
                      <p className="font-black text-slate-800 text-lg leading-tight truncate">{item.name}</p>
                      <span className="text-[10px] px-2 py-0.5 bg-slate-100 rounded text-slate-600 font-bold tracking-wide mt-1.5 inline-block uppercase">{item.category}</span>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-0.5">Expected</p>
                      <p className="font-black text-slate-500 text-lg leading-none">{item.stock} <span className="text-[10px] font-normal uppercase">{item.unit}</span></p>
                    </div>
                  </div>
                  
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                    <label className="text-xs font-black text-slate-700 uppercase tracking-widest">Actual Count</label>
                    <div className="relative w-32 shrink-0">
                      <input 
                        type="number" 
                        step="any" 
                        placeholder="Count..."
                        className="w-full p-2.5 pr-10 rounded-xl border-2 border-slate-200 outline-none text-right font-black text-slate-800 focus:border-teal-500 transition-colors shadow-sm bg-slate-50 focus:bg-white"
                        value={auditItems[item.id] !== undefined ? auditItems[item.id] : ''}
                        onChange={(e) => setAuditItems({...auditItems, [item.id]: e.target.value})}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-400 uppercase pointer-events-none">{item.unit}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Bottom Action Bar */}
          <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row justify-end gap-3 sm:gap-4 mt-auto">
              <button type="button" onClick={() => setAuditItems({})} className="w-full sm:w-auto px-6 py-3.5 bg-white text-slate-500 border border-slate-200 rounded-xl font-bold hover:bg-slate-100 transition-all text-sm shadow-sm">
                Clear Entries
              </button>
              <button type="submit" className="w-full sm:w-auto px-8 py-3.5 bg-teal-600 text-white rounded-xl font-bold hover:bg-teal-700 shadow-md active:scale-95 transition-all text-sm uppercase tracking-widest">
                Submit Audit Adjustments
              </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default StockAudit;