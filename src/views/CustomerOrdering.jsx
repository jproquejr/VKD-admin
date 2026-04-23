import React, { useState, useMemo } from 'react';
import { Search, ShoppingBag, Plus, Minus, Trash2, ArrowRight, Utensils, Layers, CheckCircle } from 'lucide-react';
import { addDoc, collection } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP } from '../utils/formatters';

const CustomerOrdering = () => {
  const { finishedGoods, recipes, ingredients, comboMeals, recipeCategories, comboCategories } = useInventory();

  const [searchTerm, setSearchTerm] = useState('');
  const [menuTab, setMenuTab] = useState('Individual Meals'); // 'Individual Meals' | 'Combo Meals'
  const [categoryFilter, setCategoryFilter] = useState('All');
  
  // Cart State
  const [cart, setCart] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderSuccess, setOrderSuccess] = useState(false);

  // --- STOCK & PRICE HELPERS (Mirrored exactly from PreparedMeals) ---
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

  // --- MENU DATA PREPARATION ---
  // Only show items that actually have stock > 0 and a valid selling price
  const availableMenu = useMemo(() => {
    if (menuTab === 'Individual Meals') {
        return finishedGoods
            .filter(fg => fg.stock > 0)
            .map(fg => {
                const recipe = recipes.find(r => r.id === fg.recipeId);
                return {
                    id: fg.id,
                    type: 'individual',
                    name: fg.name,
                    category: fg.category,
                    price: recipe?.sellingPrice || 0,
                    maxStock: fg.stock,
                    recipeId: fg.recipeId
                };
            })
            .filter(item => item.price > 0 && (categoryFilter === 'All' || item.category === categoryFilter))
            .filter(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()));
    } else {
        return comboMeals
            .map(combo => {
                const stock = getComboMaxCombinations(combo);
                return {
                    id: combo.id,
                    type: 'combo',
                    name: combo.name,
                    category: combo.category,
                    price: combo.sellingPrice || 0,
                    maxStock: stock,
                    comboData: combo
                };
            })
            .filter(item => item.maxStock > 0 && item.price > 0 && (categoryFilter === 'All' || item.category === categoryFilter))
            .filter(item => item.name.toLowerCase().includes(searchTerm.toLowerCase()));
    }
  }, [finishedGoods, recipes, comboMeals, ingredients, menuTab, categoryFilter, searchTerm]);

  // --- CART LOGIC ---
  const addToCart = (item) => {
      setCart(prev => {
          const existing = prev.find(cartItem => cartItem.id === item.id);
          if (existing) {
              if (existing.quantity >= item.maxStock) return prev; // Prevent adding more than available stock
              return prev.map(cartItem => 
                  cartItem.id === item.id ? { ...cartItem, quantity: cartItem.quantity + 1 } : cartItem
              );
          }
          return [...prev, { ...item, quantity: 1 }];
      });
  };

  const updateQuantity = (id, delta) => {
      setCart(prev => prev.map(item => {
          if (item.id === id) {
              const newQty = item.quantity + delta;
              if (newQty <= 0) return null; // Flag for removal
              if (newQty > item.maxStock) return item; // Cap at max stock
              return { ...item, quantity: newQty };
          }
          return item;
      }).filter(Boolean));
  };

  const cartTotal = cart.reduce((total, item) => total + (item.price * item.quantity), 0);

  // --- CHECKOUT LOGIC ---
  const handleCheckout = async () => {
      if (cart.length === 0) return;
      setIsProcessing(true);
      try {
          const orderPayload = {
              date: new Date().toISOString(),
              status: 'pending', // Sends to Kitchen/Unpaid queue
              source: 'customer_kiosk',
              items: cart.map(item => ({
                  itemId: item.id,
                  type: item.type,
                  name: item.name,
                  price: item.price,
                  quantity: item.quantity
              })),
              totalRevenue: cartTotal,
              note: 'Order placed via Customer Kiosk'
          };
          
          await addDoc(collection(db, 'orders'), orderPayload);
          
          setOrderSuccess(true);
          setCart([]);
          setTimeout(() => setOrderSuccess(false), 4000);
      } catch (error) {
          console.error("Error placing order:", error);
          alert("Failed to process order. Please try again.");
      } finally {
          setIsProcessing(false);
      }
  };

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-80px)] overflow-hidden gap-6 pb-6 max-w-7xl mx-auto">
        
        {/* =========================================================
            LEFT PANEL: MENU DISPLAY
            ========================================================= */}
        <div className="flex-1 flex flex-col h-full overflow-hidden bg-white rounded-3xl border border-slate-200 shadow-sm">
            
            {/* Header & Search */}
            <div className="p-6 border-b border-slate-100 space-y-4">
                <div className="flex justify-between items-center">
                    <div>
                        <h2 className="text-2xl font-black text-slate-800">Our Menu</h2>
                        <p className="text-sm font-bold text-slate-400 mt-1">Order fresh, available meals directly.</p>
                    </div>
                </div>

                <div className="relative w-full">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                    <input 
                        type="text" 
                        placeholder="What are you craving?" 
                        className="w-full pl-12 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none focus:border-blue-500 focus:bg-white transition-all shadow-sm font-medium text-slate-800 text-lg"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>

            {/* Menu Tabs & Categories */}
            <div className="px-6 py-4 border-b border-slate-100 space-y-4 shrink-0 bg-slate-50/50">
                <div className="flex bg-slate-200 p-1.5 rounded-2xl shadow-inner border border-slate-300 overflow-x-auto w-full sm:w-fit shrink-0">
                    <button
                        onClick={() => { setMenuTab('Individual Meals'); setCategoryFilter('All'); }}
                        className={`flex-1 min-w-[140px] px-5 py-2.5 text-xs font-black uppercase tracking-widest rounded-xl transition-all whitespace-nowrap flex items-center justify-center gap-2 ${
                            menuTab === 'Individual Meals' ? 'bg-white text-slate-800 shadow-md' : 'text-slate-500 hover:text-slate-700'
                        }`}
                    >
                        <Utensils size={16} /> Signature Dishes
                    </button>
                    <button
                        onClick={() => { setMenuTab('Combo Meals'); setCategoryFilter('All'); }}
                        className={`flex-1 min-w-[140px] px-5 py-2.5 text-xs font-black uppercase tracking-widest rounded-xl transition-all whitespace-nowrap flex items-center justify-center gap-2 ${
                            menuTab === 'Combo Meals' ? 'bg-white text-slate-800 shadow-md' : 'text-slate-500 hover:text-slate-700'
                        }`}
                    >
                        <Layers size={16} /> Meal Combos
                    </button>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
                    {['All', ...(menuTab === 'Individual Meals' ? recipeCategories : comboCategories)].map(cat => (
                        <button
                            key={cat}
                            onClick={() => setCategoryFilter(cat)}
                            className={`px-5 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                                categoryFilter === cat 
                                    ? 'bg-slate-800 text-white shadow-sm' 
                                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                            }`}
                        >
                            {cat}
                        </button>
                    ))}
                </div>
            </div>

            {/* Menu Grid */}
            <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
                {availableMenu.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-slate-400">
                        <ShoppingBag size={48} className="mb-4 opacity-20" />
                        <p className="font-bold text-lg">No items available right now.</p>
                        <p className="text-sm">Try changing your category or search.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {availableMenu.map(item => {
                            const cartItem = cart.find(c => c.id === item.id);
                            const cartQty = cartItem ? cartItem.quantity : 0;
                            const isMaxed = cartQty >= item.maxStock;

                            return (
                                <div key={item.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col h-full hover:shadow-md transition-shadow relative overflow-hidden group">
                                    <div className="flex justify-between items-start mb-4">
                                        <div className="pr-4">
                                            <h3 className="font-black text-slate-800 text-lg leading-tight">{item.name}</h3>
                                            <span className="text-[9px] px-2 py-0.5 mt-2 inline-block bg-slate-100 text-slate-500 rounded font-black uppercase tracking-wider">{item.category}</span>
                                        </div>
                                        <p className="font-black text-xl text-blue-700">{formatPHP(item.price)}</p>
                                    </div>
                                    
                                    <div className="mt-auto pt-4 border-t border-slate-100 flex items-center justify-between">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{item.maxStock} Left</p>
                                        
                                        {cartQty > 0 ? (
                                            <div className="flex items-center gap-3 bg-slate-100 rounded-xl p-1 border border-slate-200">
                                                <button onClick={() => updateQuantity(item.id, -1)} className="w-8 h-8 flex items-center justify-center bg-white rounded-lg text-red-500 hover:text-white hover:bg-red-500 transition-colors shadow-sm">
                                                    {cartQty === 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                                                </button>
                                                <span className="font-black w-4 text-center text-slate-800">{cartQty}</span>
                                                <button 
                                                    onClick={() => updateQuantity(item.id, 1)} 
                                                    disabled={isMaxed}
                                                    className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors shadow-sm ${isMaxed ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
                                                >
                                                    <Plus size={14} />
                                                </button>
                                            </div>
                                        ) : (
                                            <button 
                                                onClick={() => addToCart(item)}
                                                className="px-5 py-2.5 bg-blue-50 text-blue-700 hover:bg-blue-600 hover:text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all flex items-center gap-2"
                                            >
                                                <Plus size={14} /> Add
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>

        {/* =========================================================
            RIGHT PANEL: ORDER SUMMARY / CART
            ========================================================= */}
        <div className="w-full lg:w-96 flex flex-col h-full bg-slate-900 rounded-3xl shadow-2xl overflow-hidden shrink-0 relative">
            
            {orderSuccess && (
                <div className="absolute inset-0 bg-green-600 z-50 flex flex-col items-center justify-center text-white animate-in fade-in duration-300">
                    <CheckCircle size={64} className="mb-4" />
                    <h2 className="text-3xl font-black">Order Placed!</h2>
                    <p className="font-bold opacity-80 mt-2">Sending to the kitchen...</p>
                </div>
            )}

            <div className="p-6 border-b border-slate-800 shrink-0">
                <h2 className="text-xl font-black text-white flex items-center gap-3">
                    <ShoppingBag className="text-orange-500" /> Your Order
                </h2>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {cart.length === 0 ? (
                    <div className="text-center text-slate-500 mt-10">
                        <ShoppingBag size={40} className="mx-auto mb-3 opacity-20" />
                        <p className="font-bold text-sm uppercase tracking-widest">Cart is empty</p>
                    </div>
                ) : (
                    cart.map(item => (
                        <div key={item.id} className="flex gap-3 bg-slate-800/50 p-4 rounded-2xl border border-slate-700/50">
                            <div className="flex-1">
                                <h4 className="font-bold text-white leading-tight">{item.name}</h4>
                                <p className="text-blue-400 font-black mt-1 text-sm">{formatPHP(item.price)}</p>
                            </div>
                            <div className="flex flex-col items-end justify-between">
                                <p className="font-black text-white">{formatPHP(item.price * item.quantity)}</p>
                                <div className="flex items-center gap-3 mt-2 bg-slate-900 rounded-lg p-1 border border-slate-700">
                                    <button onClick={() => updateQuantity(item.id, -1)} className="p-1 text-slate-400 hover:text-red-400 transition-colors">
                                        <Minus size={14} />
                                    </button>
                                    <span className="font-black text-xs text-white w-2 text-center">{item.quantity}</span>
                                    <button onClick={() => updateQuantity(item.id, 1)} disabled={item.quantity >= item.maxStock} className="p-1 text-slate-400 hover:text-green-400 disabled:opacity-30 transition-colors">
                                        <Plus size={14} />
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))
                )}
            </div>

            <div className="p-6 bg-slate-800 border-t border-slate-700 shrink-0">
                <div className="flex justify-between items-center mb-6">
                    <span className="text-slate-400 font-bold uppercase tracking-widest text-xs">Total Amount</span>
                    <span className="text-3xl font-black text-white">{formatPHP(cartTotal)}</span>
                </div>
                
                <button 
                    onClick={handleCheckout}
                    disabled={cart.length === 0 || isProcessing}
                    className="w-full py-4 bg-orange-600 hover:bg-orange-500 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-2xl font-black uppercase tracking-widest transition-all flex items-center justify-center gap-2 shadow-lg active:scale-95"
                >
                    {isProcessing ? 'Processing...' : 'Complete Order'} <ArrowRight size={18} />
                </button>
            </div>
        </div>
    </div>
  );
};

export default CustomerOrdering;