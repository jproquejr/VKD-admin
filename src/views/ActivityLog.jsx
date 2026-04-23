import React, { useState, useMemo } from 'react';
import { Trash2, ShoppingCart, ChefHat, CheckSquare, TrendingUp, Ban, ArrowRight, Download, Calendar, DollarSign, PieChart, Activity, X, ChevronDown, ChevronUp } from 'lucide-react';
import { doc, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP } from '../utils/formatters';

const ActivityLog = () => {
  const { logs } = useInventory();
  // Default tab to 'sales' and timeframe to 'Today'
  const [activeTab, setActiveTab] = useState('sales'); 
  const [timeFilter, setTimeFilter] = useState('Today');

  // --- STATE FOR CUSTOM DATE RANGE ---
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // --- STATE FOR EXPANDABLE BATCHES ---
  const [expandedBatches, setExpandedBatches] = useState({});

  const handleClearLogs = async () => {
    if(!window.confirm("Are you sure you want to delete all logs? This cannot be undone.")) return;
    try {
      for (const log of logs) {
        await deleteDoc(doc(db, 'logs', log.id));
      }
    } catch(e) { 
      console.error(e); 
    }
  };

  // --- HELPER: Extract numbers from text notes if primary field is missing ---
  const extractFromNote = (note, regex) => {
    const match = note?.match(regex);
    if (match && match[1]) {
      return parseFloat(match[1].replace('₱', '').replace(/,/g, '')) || 0;
    }
    return 0;
  };

  const displayedLogs = logs.filter(log => {
    // 1. Filter by Category Tab
    let tabMatch = false;
    if (activeTab === 'sales') tabMatch = log.type === 'sold' || log.type === 'combo-sold';
    else if (activeTab === 'wasted-meals') tabMatch = log.type === 'waste-meal';
    else if (activeTab === 'wasted-stock') tabMatch = log.type === 'waste-ingredient';
    else if (activeTab === 'procurement') tabMatch = log.type === 'procurement';
    else if (activeTab === 'production') tabMatch = log.type.startsWith('production') || log.type === 'manual-usage';
    else if (activeTab === 'audit') tabMatch = log.type.startsWith('audit');
    else tabMatch = true;

    if (!tabMatch) return false;

    // 2. Filter by Time
    const logDate = log.createdAt ? new Date(log.createdAt) : new Date(log.timestamp);
    const now = new Date();

    if (timeFilter === 'All Time') return true;

    if (timeFilter === 'Today') {
      return logDate.toDateString() === now.toDateString();
    }
    
    if (timeFilter === 'This Week') {
      const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return logDate >= oneWeekAgo;
    }
    
    if (timeFilter === 'This Month') {
      const oneMonthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      return logDate >= oneMonthAgo;
    }

    if (timeFilter === 'Custom' && customStartDate && customEndDate) {
        const start = new Date(customStartDate);
        start.setHours(0, 0, 0, 0);
        const end = new Date(customEndDate);
        end.setHours(23, 59, 59, 999);
        return logDate >= start && logDate <= end;
    }

    if (timeFilter === 'Custom') return true; 

    return true;
  });

  // --- GROUPING LOGIC FOR PRODUCTION BATCHES ---
  const groupedProduction = useMemo(() => {
     if (activeTab !== 'production') return [];
     
     const batchLogs = displayedLogs.filter(l => l.type === 'production-recipe');
     const ingredientLogs = displayedLogs.filter(l => l.type !== 'production-recipe' && l.type !== 'manual-usage');
     const manualLogs = displayedLogs.filter(l => l.type === 'manual-usage');
     
     const finalArr = [];
     const assignedIngredientIds = new Set();
     
     batchLogs.forEach(batchLog => {
         const batchTime = batchLog.createdAt || new Date(batchLog.timestamp).getTime();
         const batchName = batchLog.itemName; // Get the specific recipe name for this batch
         
         const subLogs = ingredientLogs.filter(l => {
             if (assignedIngredientIds.has(l.id)) return false;
             const lTime = l.createdAt || new Date(l.timestamp).getTime();
             
             // Check 1: Must be within 15 seconds
             const isTimeMatch = Math.abs(lTime - batchTime) <= 15000;
             
             // Check 2: MUST strictly match the recipe name in its saved note
             const isNameMatch = l.note && l.note.includes(`Used for batch of ${batchName} `);
             
             return isTimeMatch && isNameMatch; 
         });
         
         subLogs.forEach(l => assignedIngredientIds.add(l.id));
         
         finalArr.push({ type: 'batchGroup', key: batchLog.id, batchLog, subLogs });
     });
     
     // Any unassigned ingredient logs become standalone
     ingredientLogs.forEach(l => {
         if (!assignedIngredientIds.has(l.id)) {
             finalArr.push({ type: 'standalone', log: l });
         }
     });
     
     manualLogs.forEach(l => finalArr.push({ type: 'standalone', log: l }));
     
     // Re-sort finalArr by timestamp descending (newest first)
     finalArr.sort((a, b) => {
         const timeA = a.type === 'batchGroup' ? (a.batchLog.createdAt || new Date(a.batchLog.timestamp).getTime()) : (a.log.createdAt || new Date(a.log.timestamp).getTime());
         const timeB = b.type === 'batchGroup' ? (b.batchLog.createdAt || new Date(b.batchLog.timestamp).getTime()) : (b.log.createdAt || new Date(b.log.timestamp).getTime());
         return timeB - timeA;
     });
     
     return finalArr;
  }, [displayedLogs, activeTab]);

  const toggleBatch = (key) => setExpandedBatches(prev => ({...prev, [key]: !prev[key]}));

  // --- SUMMARY CALCULATIONS WITH EXTRACTION FALLBACK ---
  const totals = useMemo(() => {
    let salesRev = 0, salesCogs = 0;
    let prodCost = 0;
    let procurCost = 0;
    let wasteMealsCost = 0;
    let wasteStockCost = 0;

    displayedLogs.forEach(log => {
      if (log.type === 'sold' || log.type === 'combo-sold') {
        salesRev += (log.revenueValue || 0);
        salesCogs += (log.cogsValue || 0);
      } else if (log.type.startsWith('production') || log.type === 'manual-usage') {
        // Look for property, then try extraction
        const val = log.cogsValue || extractFromNote(log.note, /Batch Cost: (₱[\d,.]+)/) || extractFromNote(log.note, /\(₱([\d,.]+)\)/);
        prodCost += val;
      } else if (log.type === 'procurement') {
        // Look for property, then try extraction
        const val = log.purchasePrice || extractFromNote(log.note, /for (₱[\d,.]+)/);
        procurCost += val;
      } else if (log.type === 'waste-meal') {
        wasteMealsCost += (log.cogsValue || extractFromNote(log.note, /COGS: (₱[\d,.]+)/) || 0);
      } else if (log.type === 'waste-ingredient') {
        wasteStockCost += (log.cogsValue || extractFromNote(log.note, /Value: (₱[\d,.]+)/) || 0);
      }
    });

    return { salesRev, salesCogs, prodCost, procurCost, wasteMealsCost, wasteStockCost };
  }, [displayedLogs]);

  // --- CSV EXPORT FUNCTION ---
  const handleExportCSV = () => {
    if (displayedLogs.length === 0) {
      alert("There are no logs to export for this category and timeframe.");
      return;
    }

    const headers = ['Timestamp', 'Item Affected', 'Action Type', 'Adjustment Qty', 'Unit', 'Revenue (PHP)', 'Est. COGS (PHP)', 'Details / Note'];

    const rows = displayedLogs.map(log => {
      const isNegative = log.type.startsWith('waste') || log.type === 'sold' || log.type === 'combo-sold' || log.type === 'audit-down' || log.type === 'manual-usage' || log.type.startsWith('production-ingredient');
      const adjustmentStr = isNegative ? `-${log.quantity}` : `+${log.quantity}`;
      const cleanNote = log.note ? `"${log.note.replace(/"/g, '""')}"` : '""';

      return [
        `"${log.timestamp}"`,
        `"${log.itemName}"`,
        `"${log.type.replace('-', ' ').toUpperCase()}"`,
        adjustmentStr,
        `"${log.unit}"`,
        log.revenueValue || 0,
        log.cogsValue || 0,
        cleanNote
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    
    link.setAttribute('href', url);
    const timeFileFormat = timeFilter.replace(' ', '_').toUpperCase();
    link.setAttribute('download', `Vince_Kitchen_${activeTab.replace('-', '_').toUpperCase()}_${timeFileFormat}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const TabButton = ({ id, label, icon: Icon, colorClass }) => (
    <button 
        type="button"
        onClick={() => setActiveTab(id)}
        className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-[11px] lg:text-xs font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 sm:gap-2 shrink-0 ${activeTab === id ? `bg-white shadow-md ${colorClass}` : 'text-slate-500 hover:text-slate-700'}`}
    >
        <Icon size={18} className="hidden sm:block" /> {label}
    </button>
  );

  const SummaryCard = ({ label, value, icon: Icon, colorClass }) => (
    <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex items-center gap-4 flex-1 min-w-[200px]">
        <div className={`p-3 rounded-xl ${colorClass.replace('text', 'bg')}/10 ${colorClass}`}>
            <Icon size={20} />
        </div>
        <div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{label}</p>
            <p className="text-lg font-black text-slate-800">{formatPHP(value)}</p>
        </div>
    </div>
  );

  return (
    <div className="overflow-hidden max-w-7xl mx-auto mb-12">
      <div className="px-6 pb-6 sm:px-8 sm:pb-8"> {/* Adjusted padding to remove top space */}
        
        {/* --- CATEGORY TABS (MOVED TO TOP) --- */}
        <div className="flex bg-slate-200 p-1 sm:p-1.5 rounded-xl sm:rounded-2xl mb-6 shrink-0 w-full shadow-inner border border-slate-300 overflow-x-auto">
            <TabButton id="sales" label="Sales History" icon={TrendingUp} colorClass="text-green-600" />
            <TabButton id="production" label="Production" icon={ChefHat} colorClass="text-orange-600" />
            <TabButton id="procurement" label="Procurement" icon={ShoppingCart} colorClass="text-blue-700" />
            <TabButton id="wasted-meals" label="Wasted Meals" icon={Ban} colorClass="text-red-500" />
            <TabButton id="wasted-stock" label="Wasted Stocks" icon={Trash2} colorClass="text-red-700" />
            <TabButton id="audit" label="Stock Audits" icon={CheckSquare} colorClass="text-teal-700" />
        </div>

        {/* --- FILTERS & ACTIONS (MOVED BELOW) --- */}
        <div className="mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex bg-slate-100 p-1.5 rounded-xl shrink-0 w-full lg:w-fit overflow-x-auto scrollbar-hide border border-slate-200">
                {['Today', 'This Week', 'This Month', 'All Time', 'Custom'].map(tf => (
                    <button
                        key={tf}
                        onClick={() => setTimeFilter(tf)}
                        className={`flex-1 sm:flex-none px-5 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all whitespace-nowrap ${timeFilter === tf ? 'bg-white text-slate-800 shadow-md' : 'text-slate-400 hover:text-slate-600'}`}
                    >
                        {tf}
                    </button>
                ))}
            </div>

            {/* CUSTOM DATE INPUTS & ACTION BUTTONS */}
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full lg:w-auto">
                {timeFilter === 'Custom' && (
                    <div className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-2 bg-blue-50 border border-blue-100 p-2 rounded-2xl animate-in slide-in-from-left-2">
                        <input 
                            type="date" 
                            value={customStartDate} 
                            onChange={(e) => setCustomStartDate(e.target.value)}
                            className="bg-white border border-blue-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-blue-500 w-full sm:w-auto"
                        />
                        <span className="text-[10px] font-black text-blue-300">TO</span>
                        <input 
                            type="date" 
                            value={customEndDate} 
                            onChange={(e) => setCustomEndDate(e.target.value)}
                            className="bg-white border border-blue-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-blue-500 w-full sm:w-auto"
                        />
                        <button onClick={() => {setCustomStartDate(''); setCustomEndDate('');}} className="p-1.5 text-blue-400 hover:text-blue-600"><X size={14}/></button>
                    </div>
                )}
                
                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <button 
                      onClick={handleExportCSV} 
                      className="flex-1 sm:flex-none text-slate-600 hover:text-blue-700 hover:bg-blue-50 bg-white px-5 py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 font-black text-xs uppercase tracking-widest border border-slate-200 shadow-sm"
                    >
                      <Download size={16} /> Export CSV
                    </button>
                    <button 
                      onClick={handleClearLogs} 
                      className="flex-1 sm:flex-none text-red-600 hover:text-white hover:bg-red-600 bg-red-50 px-5 py-2.5 rounded-xl transition-all flex items-center justify-center gap-2 font-black text-xs uppercase tracking-widest border border-red-100 shadow-sm shrink-0"
                    >
                      <Trash2 size={16} /> Clear
                    </button>
                </div>
            </div>
        </div>

        {/* --- SUMMARY BLOCKS --- */}
        {(activeTab === 'sales' || activeTab === 'production' || activeTab === 'procurement' || activeTab === 'wasted-meals' || activeTab === 'wasted-stock') && (
            <div className="flex flex-wrap gap-4 mb-6 mt-4">
                {activeTab === 'sales' && (
                    <>
                        <SummaryCard label="Total Revenue" value={totals.salesRev} icon={DollarSign} colorClass="text-green-600" />
                        <SummaryCard label="Total COGS" value={totals.salesCogs} icon={PieChart} colorClass="text-red-500" />
                        <SummaryCard label="Gross Profit" value={totals.salesRev - totals.salesCogs} icon={TrendingUp} colorClass="text-blue-600" />
                    </>
                )}
                {activeTab === 'production' && (
                    <SummaryCard label="Total Production Cost" value={totals.prodCost} icon={Activity} colorClass="text-orange-600" />
                )}
                {activeTab === 'procurement' && (
                    <SummaryCard label="Total Purchase Value" value={totals.procurCost} icon={ShoppingCart} colorClass="text-blue-700" />
                )}
                {activeTab === 'wasted-meals' && (
                    <SummaryCard label="Total Meal Waste Cost" value={totals.wasteMealsCost} icon={Ban} colorClass="text-red-500" />
                )}
                {activeTab === 'wasted-stock' && (
                    <SummaryCard label="Total Stock Waste Cost" value={totals.wasteStockCost} icon={Trash2} colorClass="text-red-700" />
                )}
            </div>
        )}

        {/* --- MOBILE CARD VIEW --- */}
        <div className="md:hidden space-y-4 mt-4">
          {displayedLogs.length === 0 ? (
            <div className="p-12 text-center text-slate-400 italic bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              No logs found for this criteria.
            </div>
          ) : activeTab === 'production' ? (
              groupedProduction.map((item, idx) => {
                  if (item.type === 'batchGroup') {
                      const log = item.batchLog;
                      const currentCost = log.cogsValue || extractFromNote(log.note, /Batch Cost: (₱[\d,.]+)/) || extractFromNote(log.note, /\(₱([\d,.]+)\)/);
                      const isExpanded = expandedBatches[item.key];
                      return (
                          <div key={`batch-${item.key}-${idx}`} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                              <div className="p-4 cursor-pointer" onClick={() => toggleBatch(item.key)}>
                                  <div className="flex justify-between items-start mb-2">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">{log.timestamp}</span>
                                    <span className="text-xs font-black text-green-600">+{log.quantity} {log.unit}</span>
                                  </div>
                                  <div className="mb-2 flex items-start justify-between gap-2">
                                    <h4 className="font-black text-slate-800 leading-tight">{log.itemName}</h4>
                                    <div className="text-slate-400 bg-slate-100 p-1 rounded-lg">
                                        {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                    </div>
                                  </div>
                                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-2">
                                      <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider">
                                        <span className="text-slate-400">Total Cost:</span>
                                        <span className="text-slate-700 font-black">{formatPHP(currentCost)}</span>
                                      </div>
                                  </div>
                              </div>
                              {isExpanded && item.subLogs.length > 0 && (
                                  <div className="bg-slate-50/80 p-3 border-t border-slate-100 space-y-2">
                                      <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest px-1">Ingredients Used</p>
                                      {item.subLogs.map(subLog => (
                                          <div key={subLog.id} className="flex justify-between items-center text-xs bg-white p-2 rounded-lg border border-slate-100">
                                              <div className="flex flex-col">
                                                <span className="text-slate-600 font-bold">{subLog.itemName}</span>
                                                <span className="text-slate-400 font-medium text-[10px]">{formatPHP(subLog.cogsValue || extractFromNote(subLog.note, /\(₱([\d,.]+)\)/) || 0)}</span>
                                              </div>
                                              <span className="text-red-400 font-black">-{subLog.quantity} {subLog.unit}</span>
                                          </div>
                                      ))}
                                  </div>
                              )}
                          </div>
                      );
                  } else {
                      const log = item.log;
                      const isManual = log.type === 'manual-usage';
                      const currentCost = log.cogsValue || extractFromNote(log.note, /Batch Cost: (₱[\d,.]+)/) || extractFromNote(log.note, /\(₱([\d,.]+)\)/);
                      return (
                          <div key={log.id} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                              <div className="flex justify-between items-start mb-2">
                                <span className="text-[10px] font-bold text-slate-400 uppercase">{log.timestamp}</span>
                                <span className="text-xs font-black text-red-500">-{log.quantity} {log.unit}</span>
                              </div>
                              <div className="mb-2">
                                <h4 className="font-black text-slate-800 leading-tight">{log.itemName}</h4>
                                <span className={`px-2 py-0.5 mt-1 inline-block rounded text-[8px] font-black uppercase tracking-widest ${isManual ? 'bg-slate-100 text-slate-600' : 'bg-orange-50 text-orange-400 border border-orange-200'}`}>
                                  {isManual ? 'Manual Usage' : 'Ingredient Used'}
                                </span>
                              </div>
                              <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-2 mt-2">
                                  <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider">
                                    <span className="text-slate-400">Total Cost:</span>
                                    <span className="text-slate-700 font-black">{formatPHP(currentCost)}</span>
                                  </div>
                              </div>
                          </div>
                      );
                  }
              })
          ) : (
            displayedLogs.map(log => {
              const currentCost = (activeTab === 'procurement')
                ? (log.purchasePrice || extractFromNote(log.note, /for (₱[\d,.]+)/))
                : 0;

              return (
                <div key={log.id} className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                  <div className="flex justify-between items-start mb-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase">{log.timestamp}</span>
                    {activeTab === 'procurement' && <span className="text-xs font-black text-blue-600">+{log.quantity} {log.unit}</span>}
                    {activeTab === 'audit' && <span className={`text-xs font-black ${log.type === 'audit-up' ? 'text-teal-600' : 'text-red-500'}`}>{log.type === 'audit-up' ? '+' : '-'}{log.quantity} {log.unit}</span>}
                    {(activeTab === 'wasted-meals' || activeTab === 'wasted-stock') && <span className="text-xs font-black text-red-600">-{log.quantity} {log.unit}</span>}
                    {activeTab === 'sales' && <span className="text-sm font-black text-green-600">{formatPHP(log.revenueValue)}</span>}
                  </div>
                  
                  <div className="mb-2">
                    <h4 className="font-black text-slate-800 leading-tight">{log.itemName}</h4>
                    {activeTab === 'sales' && <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">{log.quantity} {log.unit}</p>}
                  </div>

                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-100 space-y-2">
                    {activeTab === 'procurement' && (
                      <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider">
                        <span className="text-slate-400">Unit Cost:</span>
                        <span className="text-slate-700">{log.note?.match(/\((₱[\d,.]+)\/ea\)/)?.[1] || formatPHP(currentCost / (log.quantity || 1))}</span>
                      </div>
                    )}
                    {activeTab === 'sales' && (
                      <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider">
                        <span className="text-slate-400">Gross Profit:</span>
                        <span className="text-slate-800 font-black">{formatPHP((log.revenueValue || 0) - (log.cogsValue || 0))}</span>
                      </div>
                    )}
                    {(activeTab !== 'procurement' && activeTab !== 'audit') && (
                        <p className="text-[11px] text-slate-500 italic leading-relaxed">{log.note}</p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* --- DESKTOP TABLE VIEW --- */}
        <div className="hidden md:block overflow-x-auto border border-slate-100 rounded-2xl shadow-sm bg-white mt-4">
          
          {/* PROCUREMENT TABLE */}
          {activeTab === 'procurement' && (
            <table className="w-full text-left whitespace-nowrap min-w-[900px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Item Received</th>
                  <th className="px-6 py-5 text-right">Qty Added</th>
                  <th className="px-6 py-5 text-right">Unit Price</th>
                  <th className="px-6 py-5 text-right">Total Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLogs.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-20 text-center text-slate-400 italic font-medium">No procurement recorded for this timeframe.</td></tr>
                ) : (
                  displayedLogs.map(log => {
                    const totalCost = log.purchasePrice || extractFromNote(log.note, /for (₱[\d,.]+)/);
                    const unitMatch = log.note?.match(/\((₱[\d,.]+)\/ea\)/);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors group">
                        <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                        <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                        <td className="px-6 py-4 text-right font-black text-blue-600">+{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span></td>
                        <td className="px-6 py-4 text-right font-bold text-slate-500">{unitMatch ? unitMatch[1] : formatPHP(totalCost / (log.quantity || 1))}</td>
                        <td className="px-6 py-4 text-right font-black text-slate-700">{formatPHP(totalCost)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {/* PRODUCTION TABLE (GROUPED WITH SUB-LOGS) */}
          {activeTab === 'production' && (
            <table className="w-full text-left whitespace-nowrap min-w-[900px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5 w-10"></th> {/* Expand icon column */}
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Item Affected</th>
                  <th className="px-6 py-5 text-center">Action Type</th>
                  <th className="px-6 py-5 text-right">Adjustment</th>
                  <th className="px-6 py-5 text-right">Cost Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {groupedProduction.length === 0 ? (
                  <tr><td colSpan="6" className="px-6 py-20 text-center text-slate-400 italic font-medium">No production recorded for this timeframe.</td></tr>
                ) : (
                  groupedProduction.map((item, index) => {
                    if (item.type === 'batchGroup') {
                        const log = item.batchLog;
                        const isExpanded = expandedBatches[item.key];
                        const cost = log.cogsValue || extractFromNote(log.note, /Batch Cost: (₱[\d,.]+)/) || extractFromNote(log.note, /\(₱([\d,.]+)\)/);

                        return (
                          <React.Fragment key={`group-${item.key}-${index}`}>
                            <tr onClick={() => toggleBatch(item.key)} className="hover:bg-slate-50 transition-colors group cursor-pointer">
                              <td className="px-6 py-4 text-slate-400">
                                {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              </td>
                              <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                              <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                              <td className="px-6 py-4 text-center">
                                <span className="px-2.5 py-1 rounded text-[9px] font-black uppercase tracking-widest bg-orange-100 text-orange-700">
                                  Batch Produced
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right font-black text-green-600">
                                +{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span>
                              </td>
                              <td className="px-6 py-4 text-right font-black text-slate-700">
                                 {formatPHP(cost)}
                              </td>
                            </tr>
                            {isExpanded && item.subLogs.map(subLog => (
                              <tr key={subLog.id} className="bg-slate-50/50 hover:bg-slate-100 transition-colors">
                                <td className="px-6 py-3"></td>
                                <td className="px-6 py-3 text-[10px] text-slate-400 font-medium">{subLog.timestamp}</td>
                                <td className="px-6 py-3 text-sm font-bold text-slate-600 flex items-center gap-2">
                                  <div className="w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                                  {subLog.itemName}
                                </td>
                                <td className="px-6 py-3 text-center">
                                  <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest bg-orange-50 text-orange-400 border border-orange-200">
                                    Ingredient Used
                                  </span>
                                </td>
                                <td className="px-6 py-3 text-right font-black text-red-400">
                                  -{subLog.quantity} <span className="text-[9px] font-normal text-slate-400 uppercase">{subLog.unit}</span>
                                </td>
                                <td className="px-6 py-3 text-right font-black text-slate-500">
                                  {formatPHP(subLog.cogsValue || extractFromNote(subLog.note, /\(₱([\d,.]+)\)/) || 0)}
                                </td>
                              </tr>
                            ))}
                          </React.Fragment>
                        );
                    } else {
                        const log = item.log;
                        const isManual = log.type === 'manual-usage';
                        const cost = log.cogsValue || extractFromNote(log.note, /Batch Cost: (₱[\d,.]+)/) || extractFromNote(log.note, /\(₱([\d,.]+)\)/);

                        return (
                          <tr key={log.id} className="hover:bg-slate-50 transition-colors group">
                            <td className="px-6 py-4"></td>
                            <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                            <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                            <td className="px-6 py-4 text-center">
                              <span className={`px-2.5 py-1 rounded text-[9px] font-black uppercase tracking-widest ${isManual ? 'bg-slate-100 text-slate-600' : 'bg-orange-50 text-orange-400 border border-orange-200'}`}>
                                {isManual ? 'Manual Usage' : 'Ingredient Used'}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-right font-black text-red-500">
                              -{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span>
                            </td>
                            <td className="px-6 py-4 text-right font-black text-slate-700">
                               {formatPHP(cost)}
                            </td>
                          </tr>
                        );
                    }
                  })
                )}
              </tbody>
            </table>
          )}

          {/* SALES HISTORY TABLE */}
          {activeTab === 'sales' && (
            <table className="w-full text-left whitespace-nowrap min-w-[900px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Order Summary</th>
                  <th className="px-6 py-5 text-right">Revenue</th>
                  <th className="px-6 py-5 text-right">Est. COGS</th>
                  <th className="px-6 py-5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLogs.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-20 text-center text-slate-400 italic font-medium">No sales recorded for this timeframe.</td></tr>
                ) : (
                  displayedLogs.map(log => {
                    const rev = log.revenueValue || 0;
                    const cogs = log.cogsValue || 0;
                    const profit = rev - cogs;
                    const margin = rev > 0 ? (profit / rev) * 100 : 0;

                    return (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors group">
                        <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                        <td className="px-6 py-4">
                           <div className="flex flex-col">
                               <p className="font-black text-slate-700">{log.itemName} <span className="text-xs text-slate-400 font-bold ml-1">({log.quantity} {log.unit})</span></p>
                               <p className="text-[10px] text-slate-500 mt-1 max-w-xs truncate" title={log.note}>{log.note}</p>
                           </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                           <p className="font-black text-green-600">{formatPHP(rev)}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                           <p className="font-bold text-red-400">{formatPHP(cogs)}</p>
                        </td>
                        <td className="px-6 py-4 text-right">
                           <p className={`font-black ${profit >= 0 ? 'text-slate-800' : 'text-red-500'}`}>{formatPHP(profit)}</p>
                           <p className={`text-[10px] font-black uppercase tracking-widest mt-0.5 ${margin >= 30 ? 'text-green-500' : 'text-orange-400'}`}>
                             {margin.toFixed(1)}% Margin
                           </p>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {/* WASTED MEALS TABLE */}
          {activeTab === 'wasted-meals' && (
            <table className="w-full text-left whitespace-nowrap min-w-[800px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Meal Wasted</th>
                  <th className="px-6 py-5 text-center">Type</th>
                  <th className="px-6 py-5 text-right">Qty Lost</th>
                  <th className="px-6 py-5">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLogs.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-20 text-center text-slate-400 italic font-medium">No meal waste recorded for this timeframe.</td></tr>
                ) : (
                  displayedLogs.map(log => (
                    <tr key={log.id} className="hover:bg-red-50/50 transition-colors group">
                      <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                      <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-widest bg-red-100 text-red-700">
                          Meal
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right font-black text-red-600">
                        -{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span>
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-500 font-medium">{log.note}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* WASTED STOCKS TABLE */}
          {activeTab === 'wasted-stock' && (
            <table className="w-full text-left whitespace-nowrap min-w-[800px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Stock Wasted</th>
                  <th className="px-6 py-5 text-center">Type</th>
                  <th className="px-6 py-5 text-right">Qty Lost</th>
                  <th className="px-6 py-5">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLogs.length === 0 ? (
                  <tr><td colSpan="5" className="px-6 py-20 text-center text-slate-400 italic font-medium">No stock waste recorded for this timeframe.</td></tr>
                ) : (
                  displayedLogs.map(log => (
                    <tr key={log.id} className="hover:bg-red-50/50 transition-colors group">
                      <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                      <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                      <td className="px-6 py-4 text-center">
                        <span className="px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-widest bg-red-100 text-red-700">
                          Ingredient
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right font-black text-red-600">
                        -{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span>
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-500 font-medium">{log.note}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* AUDIT TABLE */}
          {activeTab === 'audit' && (
            <table className="w-full text-left whitespace-nowrap min-w-[900px]">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                <tr>
                  <th className="px-6 py-5">Timestamp</th>
                  <th className="px-6 py-5">Item Audited</th>
                  <th className="px-6 py-5">System vs Actual</th>
                  <th className="px-6 py-5 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedLogs.length === 0 ? (
                  <tr><td colSpan="4" className="px-6 py-20 text-center text-slate-400 italic font-medium">No audits recorded for this timeframe.</td></tr>
                ) : (
                  displayedLogs.map(log => {
                    const expectedMatch = log.note?.match(/Expected (\d+(\.\d+)?)/);
                    const countedMatch = log.note?.match(/counted (\d+(\.\d+)?)/);
                    const isPositive = log.type === 'audit-up';

                    return (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors group">
                        <td className="px-6 py-4 text-[11px] font-bold text-slate-400 group-hover:text-slate-600">{log.timestamp}</td>
                        <td className="px-6 py-4 font-black text-slate-700">{log.itemName}</td>
                        <td className="px-6 py-4">
                           {expectedMatch && countedMatch ? (
                                <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg w-fit shadow-sm">
                                    <div className="flex flex-col">
                                        <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest">Expected</span>
                                        <span className="text-xs font-bold text-slate-500 line-through">{expectedMatch[1]}</span>
                                    </div>
                                    <ArrowRight size={12} className="text-slate-300"/>
                                    <div className="flex flex-col">
                                        <span className="text-[8px] font-black text-teal-600 uppercase tracking-widest">Counted</span>
                                        <span className="text-sm font-black text-teal-700">{countedMatch[1]}</span>
                                    </div>
                                </div>
                            ) : '-'}
                        </td>
                        <td className={`px-6 py-4 text-right font-black ${isPositive ? 'text-teal-600' : 'text-red-500'}`}>
                          {isPositive ? '+' : '-'}{log.quantity} <span className="text-[10px] font-normal text-slate-400 uppercase">{log.unit}</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

        </div>
      </div>
    </div>
  );
};

export default ActivityLog;