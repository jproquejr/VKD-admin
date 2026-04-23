import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard, Package, Utensils, ShoppingCart, 
  TrendingDown, Ban, CheckSquare, History, 
  ClipboardList, BookOpen, Settings, ChefHat, X,
  Layers, ShoppingBag
} from 'lucide-react';
import { BRAND_COLORS } from '../utils/constants';

// FIX: Added whitespace-nowrap and shrink-0 to prevent text wrapping and flexbox shifting
const SidebarItem = ({ id, label, icon: Icon, extraClass = '', view, setView, setIsMobileMenuOpen }) => (
  <button
    onClick={() => {
      setView(id);
      setIsMobileMenuOpen(false); // Close menu on click for mobile
    }}
    className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors font-bold ${extraClass} ${
      view.startsWith(id) 
        ? 'bg-[#FFC107] text-slate-900 shadow-md' 
        : 'text-white hover:bg-[#FFC107] hover:text-slate-900'
    }`}
  >
    <Icon size={20} className="shrink-0" />
    <span className="whitespace-nowrap truncate">{label}</span>
  </button>
);

const Sidebar = ({ view, setView, isMobileMenuOpen, setIsMobileMenuOpen }) => {
  const [sidebarMode, setSidebarMode] = useState('front-desk'); // 'front-desk' | 'kitchen'
  
  // --- NEW: AUTO-SYNC SLIDER WITH ACTIVE VIEW ---
  useEffect(() => {
    const kitchenViews = ['production', 'waste', 'inventory', 'procurement', 'manage-ingredients', 'recipes', 'manage-combos', 'setup'];
    const frontDeskViews = ['orders', 'prepared-meals'];

    // We use startsWith to perfectly match how your SidebarItem highlights active tabs
    if (kitchenViews.some(v => view.startsWith(v))) {
      setSidebarMode('kitchen');
    } else if (frontDeskViews.some(v => view.startsWith(v))) {
      setSidebarMode('front-desk');
    }
    // Note: 'dashboard' and 'history' are shared, so they won't force a slider switch.
  }, [view]);

  // Helper to keep the navigation menu clean and pass the required state down
  const renderItem = (id, label, icon, extraClass = '') => (
    <SidebarItem 
      key={id}
      id={id} 
      label={label} 
      icon={icon} 
      extraClass={extraClass}
      view={view} 
      setView={setView} 
      setIsMobileMenuOpen={setIsMobileMenuOpen} 
    />
  );

  return (
    <>
      {/* Mobile Menu Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        ></div>
      )}

      {/* Sidebar Container: CHANGED w-64 to w-72 for a wider, locked layout */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-72 flex flex-col p-4 shrink-0 overflow-y-auto transform transition-transform duration-300 ease-in-out lg:relative lg:translate-x-0 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`} style={{ backgroundColor: BRAND_COLORS.primary }}>
        
        {/* Mobile Close Button */}
        <div className="flex justify-end lg:hidden mb-2">
          <button onClick={() => setIsMobileMenuOpen(false)} className="text-blue-200 hover:text-white bg-white/10 p-1.5 rounded-lg">
            <X size={20} />
          </button>
        </div>

        <div className="flex flex-col items-center mb-8 md:pt-4">
          <div className="w-16 h-16 mb-2 rounded-full flex items-center justify-center bg-orange-50 border-2 border-orange-200 shadow-sm shrink-0">
             <ChefHat size={32} color={BRAND_COLORS.secondary} />
          </div>
          <h1 className="text-xl font-bold text-white text-center leading-tight whitespace-nowrap">Vince Kitchen Delights</h1>
          <p className="text-[10px] text-blue-200 mt-1 uppercase tracking-[0.1em] font-bold text-center whitespace-nowrap">Kitchen Operations System</p>
        </div>

        {/* --- NAVIGATION --- */}
        <nav className="flex-1 space-y-1">
          
          {/* --- FRONT DESK / KITCHEN TOGGLE SLIDER --- */}
          <div className="mb-4 mt-2 mx-2 flex bg-white/10 p-1 rounded-xl shadow-inner shrink-0">
              <button 
                onClick={() => setSidebarMode('front-desk')}
                className={`flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all whitespace-nowrap ${sidebarMode === 'front-desk' ? 'bg-[#FFC107] text-slate-900 shadow-md' : 'text-slate-300 hover:text-white'}`}
              >
                Front Desk
              </button>
              <button 
                onClick={() => setSidebarMode('kitchen')}
                className={`flex-1 py-2 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all whitespace-nowrap ${sidebarMode === 'kitchen' ? 'bg-[#FFC107] text-slate-900 shadow-md' : 'text-slate-300 hover:text-white'}`}
              >
                Kitchen
              </button>
          </div>

          {renderItem('dashboard', 'Dashboard', LayoutDashboard)}

          {/* --- DYNAMIC SECTION: FRONT DESK --- */}
          {sidebarMode === 'front-desk' && (
            <>
              <div className="h-2"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">Point of Sale & Orders</p>
              {renderItem('orders', 'Orders and POS', CheckSquare)}
              {renderItem('prepared-meals', 'Ready to Sell', Utensils)}
              {renderItem('customer-ordering', 'Self-Service Kiosk', ShoppingBag)}

              <div className="h-4"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">Reports & Logs</p>
              {renderItem('history', 'Activity History', History)}
            </>
          )}

          {/* --- DYNAMIC SECTION: KITCHEN --- */}
          {sidebarMode === 'kitchen' && (
            <>
              <div className="h-2"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">Production</p>
              {renderItem('production', 'Prep & Cook Batch', ChefHat)}
              {renderItem('waste', 'Log Waste', Ban, view === 'waste' ? '!bg-red-500 !text-white' : 'text-red-300 hover:!bg-red-500 hover:!text-white')}

              <div className="h-4"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">Inventory & Receiving</p>
              {renderItem('inventory', 'Stock Levels', Package)}
              {renderItem('procurement', 'Receive Deliveries', ShoppingCart)}

              <div className="h-4"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">Reports & Logs</p>
              {renderItem('history', 'Activity History', History)}

              <div className="h-4"></div>
              <p className="px-4 text-[10px] font-bold text-blue-300 uppercase mb-2 whitespace-nowrap">System Configuration</p>
              {renderItem('manage-ingredients', 'Supply Catalog', ClipboardList)}
              {renderItem('recipes', 'Recipe Masterlist', BookOpen)}
              {renderItem('manage-combos', 'Assembled Meals', Layers)}
              {renderItem('setup', 'System Setup', Settings)}
            </>
          )}

        </nav>
      </aside>
    </>
  );
};

export default Sidebar;