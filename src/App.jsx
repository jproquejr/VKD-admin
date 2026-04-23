import React, { useState } from 'react';
import { Menu } from 'lucide-react';
import { InventoryProvider, useInventory } from './context/InventoryContext';
import Sidebar from './components/Sidebar';
import Login from './views/Login';
import Dashboard from './views/Dashboard';
import StockLevels from './views/StockLevels';
import ActivityLog from './views/ActivityLog';
import PreparedMeals from './views/PreparedMeals';
import Procurement from './views/Procurement';
import Production from './views/Production';
import WasteLog from './views/WasteLog';
import StockAudit from './views/StockAudit';
import ManageSupplies from './views/ManageSupplies';
import RecipeBook from './views/RecipeBook';
import SystemSetup from './views/SystemSetup';
import ManageCombos from './views/ManageCombos';
import OrderManagement from './views/OrderManagement';
import CustomerOrdering from './views/CustomerOrdering';

// --- MAIN LAYOUT COMPONENT ---
const MainLayout = () => {
  const { isAuthenticated } = useInventory();
  const [view, setView] = useState('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  
  // Shared state for prefilling forms when navigating across views
  const [procurementPrefill, setProcurementPrefill] = useState(null);
  const [recipeSearchPrefill, setRecipeSearchPrefill] = useState(''); 
  const [preparedMealsStockPrefill, setPreparedMealsStockPrefill] = useState(null); 
  const [productionPrefill, setProductionPrefill] = useState(null); 
  const [wastePrefill, setWastePrefill] = useState(null); 

  if (!isAuthenticated) return <Login />;

  // The Traffic Cop: Decides which view to load
  const renderView = () => {
    switch(view) {
      case 'dashboard':
        return <Dashboard 
                 setView={setView} 
                 setProcurementPrefill={setProcurementPrefill} 
                 setRecipeSearchPrefill={setRecipeSearchPrefill}
                 setPreparedMealsStockPrefill={setPreparedMealsStockPrefill} 
               />;
      
      case 'inventory':
        return <StockLevels 
                 setView={setView}
                 setProcurementPrefill={setProcurementPrefill}
               />;
      case 'orders':
        return <OrderManagement />;
      case 'customer-ordering':
        return <CustomerOrdering />;
      case 'prepared-meals':
        return <PreparedMeals 
                 setView={setView} 
                 preparedMealsStockPrefill={preparedMealsStockPrefill}
                 setPreparedMealsStockPrefill={setPreparedMealsStockPrefill}
                 setProductionPrefill={setProductionPrefill}
                 setWastePrefill={setWastePrefill}
               />;
      case 'manage-combos':
        return <ManageCombos />;
      case 'procurement':
        return <Procurement 
                 setView={setView} 
                 procurementPrefill={procurementPrefill} 
                 setProcurementPrefill={setProcurementPrefill} 
               />;
      case 'production':
        return <Production 
                 setView={setView} 
                 productionPrefill={productionPrefill}
                 setProductionPrefill={setProductionPrefill}
               />;
      case 'waste':
        return <WasteLog 
                 setView={setView} 
                 wastePrefill={wastePrefill}
                 setWastePrefill={setWastePrefill}
               />;
      case 'audit':
        return <StockAudit setView={setView} />;
      case 'history':
        return <ActivityLog />;
      case 'manage-ingredients':
        return <ManageSupplies />;
      case 'recipes':
      case 'recipe-book': 
        return <RecipeBook 
                 recipeSearchPrefill={recipeSearchPrefill} 
                 setRecipeSearchPrefill={setRecipeSearchPrefill} 
               />;
      case 'setup':
        return <SystemSetup />;
      
      default:
        return <Dashboard 
                 setView={setView} 
                 setProcurementPrefill={setProcurementPrefill} 
                 setRecipeSearchPrefill={setRecipeSearchPrefill}
                 setPreparedMealsStockPrefill={setPreparedMealsStockPrefill} 
               />;
    }
  };

  // --- UI DICTIONARY ---
  const viewTitles = {
    'dashboard': 'Dashboard',
    'inventory': 'Stock Levels',
    'procurement': 'Receive Deliveries',
    'audit': 'Stock Audit',
    'production': 'Prep & Cook Batch',
    'prepared-meals': 'Ready to Sell Items',
    'history': 'Activity History and Logs',
    'waste': 'Waste Log',
    'manage-ingredients': 'Supply Catalog',
    'recipes': 'Recipe Masterlist',
    'recipe-book': 'Recipe Masterlist',
    'manage-combos': 'Manage Assembles and Bundles',
    'setup': 'System Setup',
    'orders': 'Orders and POS (Beta)',
    'customer-ordering': 'Self-Service Kiosk'
  };

  return (
    <div className="flex h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden relative">
      <Sidebar 
        view={view} 
        setView={setView} 
        isMobileMenuOpen={isMobileMenuOpen} 
        setIsMobileMenuOpen={setIsMobileMenuOpen} 
      />
      
      <main className="flex-1 overflow-y-auto p-4 lg:p-8">
        
        <header className="mb-6 lg:mb-8 flex items-center justify-center relative bg-[#0047AB] rounded-2xl p-4 lg:p-6 shadow-md">
          <button 
            onClick={() => setIsMobileMenuOpen(true)} 
            className="lg:hidden absolute left-4 p-2 bg-white rounded-xl border border-slate-200 shadow-sm text-[#0047AB] hover:bg-slate-50 shrink-0 transition-colors z-10"
          >
            <Menu size={22} />
          </button>
          
          <h2 className="text-xl sm:text-2xl lg:text-4xl font-black capitalize text-white truncate text-center w-full px-14 lg:px-0">
            {viewTitles[view] || view.replace('-', ' ')}
          </h2>
        </header>

        {renderView()}
      </main>
    </div>
  );
};

const App = () => {
  return (
    <InventoryProvider>
      <MainLayout />
    </InventoryProvider>
  );
};

export default App;