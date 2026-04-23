import React, { useState, useMemo, useEffect } from 'react';
import { Search, ShoppingBag, ChefHat, Clock, CheckCircle, ArrowRight, ArrowLeft, X, Plus, Minus, Banknote, UtensilsCrossed, AlertCircle, Trash2, Package, Eye, History, Download, RefreshCcw } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, setDoc, onSnapshot, deleteDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload } from '../utils/formatters';
import { convertToBase } from '../utils/conversions';

const OrderManagement = () => {
  const { ingredients = [], finishedGoods = [], recipes = [], comboMeals = [], finances, recipeCategories = [], comboCategories = [], customConversions = [] } = useInventory();

  const [activeTab, setActiveTab] = useState('register'); // 'register' | 'unpaid' | 'kitchen' | 'history'
  
  // --- CASHIER STATE ---
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [showMobileCart, setShowMobileCart] = useState(false); // NEW: Mobile ticket state
  
  // --- NEW: FILTERING STATE ---
  const [searchTerm, setSearchTerm] = useState('');
  const [mealsTab, setMealsTab] = useState('Individual Meals');
  const [categoryFilter, setCategoryFilter] = useState('All');

  // --- NEW: ORDER TYPE STATE ---
  const [orderType, setOrderType] = useState('dine-in'); // 'dine-in' | 'takeout' | 'quick-sale'
  const [tableNumber, setTableNumber] = useState('');
  const [platform, setPlatform] = useState('Walk-in'); // 'Walk-in', 'GrabFood', 'FoodPanda', 'In-house Delivery'
  
  // --- NEW: PER-ITEM PACKAGING & QTY STATE ---
  const [selectedPackaging, setSelectedPackaging] = useState({});
  const [openPkgMenu, setOpenPkgMenu] = useState(null);
  const [posQuantities, setPosQuantities] = useState({});

  // --- KITCHEN STATE (Active Orders) ---
  const [liveOrders, setLiveOrders] = useState([]);
  const [viewingOrder, setViewingOrder] = useState(null); // Modal state
  
  // --- NETWORK PROTECTION ---
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);

  // --- NEW: PAYMENT & RECEIPT STATE ---
  const [showPreFireModal, setShowPreFireModal] = useState(false);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState(null); // 'cart' or group object
  
  const [discountType, setDiscountType] = useState('none'); // 'none' | 'percentage' | 'amount'
  const [discountValue, setDiscountValue] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptData, setReceiptData] = useState(null);

  // ============================================================================
  // HELPERS
  // ============================================================================
  const calculateRecipeCost = (recipeIngredients) => {
    if (!recipeIngredients || !Array.isArray(recipeIngredients)) return 0;
    return recipeIngredients.reduce((total, req) => {
      if (req.type === 'prepared') {
        const subRecipe = (recipes || []).find(r => r.id === req.ingredientId);
        if (subRecipe) {
          const subCost = calculateRecipeCost(subRecipe.ingredients) / (Number(subRecipe.servings) || 1);
          return total + ((Number(req.amount) || 0) * subCost);
        }
        return total;
      } else {
        const ing = (ingredients || []).find(i => i.id === req.ingredientId);
        if (ing) {
            const currentBaseAmt = convertToBase(req.displayAmount || req.amount, req.displayUnit || ing.unit, ing.unit, customConversions);
            return total + (currentBaseAmt * (Number(ing.unitCost) || 0));
        }
        return total;
      }
    }, 0);
  };

  const getComboMaxCombinations = (combo) => {
    if (!combo || !combo.items || !Array.isArray(combo.items) || combo.items.length === 0) return 0;
    let maxCombinations = Infinity;
    combo.items.forEach(item => {
       let available = 0;
       if (item.type === 'recipe') {
         const fgItem = (finishedGoods || []).find(fg => fg.recipeId === item.itemId);
         available = Number(fgItem?.stock) || 0;
       } else {
         const rawItem = (ingredients || []).find(i => i.id === item.itemId);
         available = Number(rawItem?.stock) || 0;
       }
       const reqQty = Number(item.quantity) || 1;
       const possible = Math.floor(available / reqQty);
       if (possible < maxCombinations) maxCombinations = possible;
    });
    return maxCombinations === Infinity ? 0 : maxCombinations;
  };

  const packagingItems = ingredients.filter(i => i.category?.toLowerCase().includes('packaging'));

  const togglePackaging = (rowId, pkgId) => {
    setSelectedPackaging(prev => {
      const currentList = prev[rowId] || [];
      if (currentList.includes(pkgId)) {
        return { ...prev, [rowId]: currentList.filter(id => id !== pkgId) };
      } else {
        return { ...prev, [rowId]: [...currentList, pkgId] };
      }
    });
  };

  // --- SYNC ORDERS WITH FIRESTORE ---
  useEffect(() => {
      const unsubscribe = onSnapshot(collection(db, 'orders'), (snapshot) => {
          const ordersData = snapshot.docs.map(doc => ({ firebaseId: doc.id, ...doc.data() }));
          // Sort by timestamp so older orders stay at the top
          setLiveOrders(ordersData.sort((a, b) => a.timestamp - b.timestamp));
      });
      return () => unsubscribe();
  }, []);

  // ============================================================================
  // UNPAID GROUPING LOGIC
  // ============================================================================
  const unpaidOrders = liveOrders.filter(o => o.paymentStatus === 'unpaid' && o.status !== 'cancelled' && o.status !== 'completed');
  const groupedUnpaid = unpaidOrders.reduce((acc, order) => {
      const key = order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : (order.customerName || 'Walk-in');
      if (!acc[key]) acc[key] = { groupKey: key, orders: [], totalBaseRevenue: 0, items: [] };
      acc[key].orders.push(order);
      acc[key].totalBaseRevenue += order.totalRevenue;
      acc[key].items = [...acc[key].items, ...order.items];
      return acc;
  }, {});

  // ============================================================================
  // CASHIER LOGIC (TAB 1)
  // ============================================================================
  const availableMenu = useMemo(() => {
      const meals = (finishedGoods || []).filter(fg => (Number(fg.stock) || 0) > 0).map(fg => ({ ...fg, menuType: 'individual' }));
      const combos = (comboMeals || []).map(c => ({ ...c, stock: getComboMaxCombinations(c), menuType: 'combo' })).filter(c => c.stock > 0);
      return [...meals, ...combos];
  }, [finishedGoods, comboMeals, ingredients]);

  const categoryCounts = useMemo(() => {
      const counts = { All: 0 };
      const currentCategories = mealsTab === 'Individual Meals' ? recipeCategories : comboCategories;
      currentCategories.forEach(c => counts[c] = 0);

      availableMenu.forEach(item => {
          const matchesTab = (mealsTab === 'Individual Meals' && item.menuType === 'individual') || 
                             (mealsTab === 'Combo Meals' && item.menuType === 'combo');
          const matchesSearch = searchTerm === '' || item.name.toLowerCase().includes(searchTerm.toLowerCase());

          if (matchesTab && matchesSearch) {
              counts.All++;
              if (counts[item.category] !== undefined) counts[item.category]++;
          }
      });
      return counts;
  }, [availableMenu, mealsTab, searchTerm, recipeCategories, comboCategories]);

  const addToCart = (item, type, qty) => {
      const sellQty = parseInt(qty) || 1;
      if (sellQty < 1) return;

      // --- CROSS-ROW CART OVERSELLING CHECK ---
      const currentTotalInCart = cart.filter(c => c.id === item.id).reduce((sum, c) => sum + c.qty, 0);
      if (currentTotalInCart + sellQty > item.stock) {
          alert(`Cannot add ${sellQty} more. Only ${item.stock - currentTotalInCart} left in stock.`);
          return;
      }

      const pkgIds = selectedPackaging[item.id] || [];
      
      let basePrice = 0;
      if (type === 'individual') {
          const recipe = (recipes || []).find(r => r.id === item.recipeId);
          basePrice = Number(recipe?.sellingPrice) || 0;
      } else {
          basePrice = Number(item.sellingPrice) || 0;
      }

      let extraPkgCost = 0;
      pkgIds.forEach(pid => {
          const pItem = (ingredients || []).find(i => i.id === pid);
          if (pItem) extraPkgCost += (Number(pItem.unitCost) || 0);
      });

      const existingItemIndex = cart.findIndex(c => 
          c.id === item.id && 
          c.type === type && 
          JSON.stringify(c.packaging?.sort()) === JSON.stringify([...pkgIds].sort())
      );

      if (existingItemIndex >= 0) {
          const updatedCart = [...cart];
          updatedCart[existingItemIndex].qty += sellQty;
          setCart(updatedCart);
      } else {
          setCart([...cart, { 
              cartId: Date.now() + Math.random(), 
              id: item.id, 
              name: item.name, 
              type: type, 
              qty: sellQty, 
              basePrice,
              pkgCost: extraPkgCost,
              maxStock: item.stock,
              packaging: pkgIds,
              originalItem: item 
          }]);
      }
      
      // Reset inputs after adding
      setSelectedPackaging(prev => ({...prev, [item.id]: []}));
      setOpenPkgMenu(null);
  };

  const updateCartQty = (cartId, delta) => {
      setCart(cart.map(c => {
          if (c.cartId === cartId) {
              // --- CROSS-ROW CART OVERSELLING CHECK ---
              if (delta > 0) {
                  const currentTotalInCart = cart.filter(cartItem => cartItem.id === c.id).reduce((sum, cartItem) => sum + cartItem.qty, 0);
                  if (currentTotalInCart + delta > c.maxStock) {
                      alert(`Cannot add more. Max stock reached.`);
                      return c;
                  }
              }

              const newQty = c.qty + delta;
              if (newQty > 0 && newQty <= c.maxStock) return { ...c, qty: newQty };
          }
          return c;
      }));
  };

  const cartTotal = cart.reduce((sum, item) => sum + (item.basePrice * item.qty), 0);

  const handleFireOrderClick = () => {
      if (cart.length === 0 || isSubmittingOrder) return;
      
      // --- REQUIRE TABLE NUMBER FOR DINE-IN ---
      if (orderType === 'dine-in' && !tableNumber.trim()) {
          alert("Please enter a Table Number for dine-in orders before proceeding.");
          return;
      }

      if (orderType === 'quick-sale') {
          // Bypass pre-fire modal, go straight to payment
          setCheckoutTarget('cart');
          setShowCheckoutModal(true);
      } else {
          setShowPreFireModal(true);
      }
  };

  const executeFireOrder = async (paymentData) => {
      if (cart.length === 0) return;
      setIsSubmittingOrder(true);

      let totalRevenue = 0;
      let totalCogs = 0;
      let allFinishedGoodsDeductions = {}; 
      let allRawIngredientsDeductions = {}; 
      let receiptNotes = [];

      for (const order of cart) {
          totalRevenue += (order.basePrice * order.qty);
          receiptNotes.push(`${order.qty}x ${order.name}`);
          
          let currentItemCogs = 0; // NEW: Track per-item COGS for accurate individual logging

          if (order.type === 'individual') {
              const fgItem = (finishedGoods || []).find(i => i.id === order.id);
              if (fgItem) {
                  allFinishedGoodsDeductions[fgItem.id] = (allFinishedGoodsDeductions[fgItem.id] || 0) + order.qty;
                  const recipe = (recipes || []).find(r => r.id === fgItem.recipeId);
                  const costPerServing = recipe ? (calculateRecipeCost(recipe.ingredients) / (Number(recipe.servings) || 1)) : 0;
                  currentItemCogs += (costPerServing * order.qty);
                  totalCogs += (costPerServing * order.qty);
              }
          } else if (order.type === 'combo') {
              const combo = (comboMeals || []).find(c => c.id === order.id);
              if (combo) {
                  for (const cItem of (combo.items || [])) {
                      const requiredQty = (Number(cItem.quantity) || 1) * order.qty;
                      if (cItem.type === 'recipe') {
                          const fgItem = (finishedGoods || []).find(fg => fg.recipeId === cItem.itemId);
                          if (fgItem) {
                              allFinishedGoodsDeductions[fgItem.id] = (allFinishedGoodsDeductions[fgItem.id] || 0) + requiredQty;
                              const recipe = (recipes || []).find(r => r.id === cItem.itemId);
                              const costPerServing = recipe ? (calculateRecipeCost(recipe.ingredients) / (Number(recipe.servings) || 1)) : 0;
                              currentItemCogs += (costPerServing * requiredQty);
                              totalCogs += (costPerServing * requiredQty);
                          }
                      } else {
                          const rawItem = (ingredients || []).find(i => i.id === cItem.itemId);
                          if (rawItem) {
                              allRawIngredientsDeductions[rawItem.id] = (allRawIngredientsDeductions[rawItem.id] || 0) + requiredQty;
                              const stepCogs = ((Number(rawItem.unitCost) || 0) * requiredQty);
                              currentItemCogs += stepCogs;
                              totalCogs += stepCogs;
                          }
                      }
                  }
              }
          }
          order.calculatedCogs = currentItemCogs; // Save food COGS to the order item
      }

      // --- PER-ITEM PACKAGING DEDUCTION & KANBAN AGGREGATION ---
      let globalPkgNotes = [];
      let kanbanPackaging = []; // Feeds the Kitchen Board display
      
      for (const order of cart) {
          let itemPkgCogs = 0;
          if (order.packaging && order.packaging.length > 0) {
              for (const pid of order.packaging) {
                  const pItem = (ingredients || []).find(i => i.id === pid);
                  if (pItem) {
                      const pQty = order.qty; // 1 packaging per portion ordered
                      allRawIngredientsDeductions[pItem.id] = (allRawIngredientsDeductions[pItem.id] || 0) + pQty;
                      
                      const pkgCost = ((Number(pItem.unitCost) || 0) * pQty);
                      itemPkgCogs += pkgCost;
                      totalCogs += pkgCost;
                      
                      globalPkgNotes.push(`${pQty}x ${pItem.name}`);
                      
                      // Group it for the Kanban ticket display
                      const existingPkg = kanbanPackaging.find(k => k.id === pItem.id);
                      if (existingPkg) existingPkg.qty += pQty;
                      else kanbanPackaging.push({ id: pItem.id, name: pItem.name, qty: pQty });
                  }
              }
          }
          order.calculatedCogs += itemPkgCogs; // Add packaging to individual item COGS
      }
      
      const finalSummary = receiptNotes.join(', ') + (globalPkgNotes.length > 0 ? ` | Prep: ${globalPkgNotes.join(', ')}` : '');

      try {
          // 1. RESERVE STOCK IMMEDIATELY (Prevents overselling)
          for (const [fgId, deductQty] of Object.entries(allFinishedGoodsDeductions)) {
              const fgItem = (finishedGoods || []).find(i => i.id === fgId);
              if (fgItem) await updateDoc(doc(db, 'finishedGoods', fgId), cleanPayload({ stock: Math.max(0, (Number(fgItem.stock) || 0) - deductQty) }));
          }
          for (const [rawId, deductQty] of Object.entries(allRawIngredientsDeductions)) {
              const rawItem = (ingredients || []).find(i => i.id === rawId);
              if (rawItem) await updateDoc(doc(db, 'ingredients', rawId), cleanPayload({ stock: Math.max(0, (Number(rawItem.stock) || 0) - deductQty) }));
          }

          // --- FORMATTED ORDER ID GENERATION ---
          const today = new Date();
          const dateStr = `${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}${String(today.getFullYear()).slice(-2)}`;
          const prefix = orderType === 'dine-in' ? 'VKDI' : (orderType === 'takeout' ? 'VKDO' : 'VKQS');
          const idPattern = `${prefix}-${dateStr}`;
          
          let maxSeq = 0;
          liveOrders.forEach(o => {
              if (o.orderId && o.orderId.startsWith(idPattern)) {
                  const seqNum = parseInt(o.orderId.replace(idPattern, ''), 10);
                  if (!isNaN(seqNum) && seqNum > maxSeq) {
                      maxSeq = seqNum;
                  }
              }
          });
          const generatedOrderId = `${idPattern}${String(maxSeq + 1).padStart(3, '0')}`;

          // 2. CREATE TICKET FOR KITCHEN IN FIRESTORE WITH FORMALIZED SCHEMA
          const newOrder = {
              orderId: generatedOrderId,
              customerName: customerName || (orderType === 'dine-in' ? 'Guest' : 'Walk-in'),
              orderType: orderType,
              tableNumber: orderType === 'dine-in' ? tableNumber : null,
              platform: orderType === 'takeout' ? platform : null,
              items: cart,
              packaging: kanbanPackaging,
              status: orderType === 'quick-sale' ? 'completed' : 'pending', // Quick sale completes immediately
              timestamp: Date.now(),
              totalRevenue,
              totalCogs,
              note: orderNote,
              summary: finalSummary,
              
              // --- EXTENDED SCHEMA FOR PAYMENTS ---
              channelSource: orderType === 'takeout' ? platform : (orderType === 'quick-sale' ? 'quick_sale' : 'dine_in'),
              paymentStatus: paymentData.paymentStatus,
              paymentMethod: paymentData.paymentMethod,
              discount: paymentData.discount,
              finalTotal: paymentData.finalTotal || totalRevenue,
              fulfillmentType: orderType,
              voidReason: null,
              completedAt: orderType === 'quick-sale' ? Date.now() : null,
              cancelledAt: null,
              createdBy: 'Cashier'
          };

          await addDoc(collection(db, 'orders'), cleanPayload(newOrder));

          // 3. IF PAID UPFRONT, LOG REVENUE & SHOW RECEIPT NOW
          if (paymentData.paymentStatus === 'paid') {
              const typeLabel = newOrder.orderType === 'dine-in' ? `Dine-In (Table ${newOrder.tableNumber || '?'})` : (newOrder.orderType === 'takeout' ? `Takeout (${newOrder.platform})` : 'Quick Sale');
              const timestampNow = Date.now();
              const dateStrNow = new Date().toLocaleString();

              // --- FIX: Log EACH item individually so AI insights read actual dishes ---
              for (const item of newOrder.items) {
                  await addDoc(collection(db, 'logs'), cleanPayload({
                      createdAt: timestampNow,
                      timestamp: dateStrNow,
                      itemName: item.name, // Real food name!
                      type: 'sold',
                      quantity: item.qty,
                      unit: 'portions',
                      revenueValue: item.basePrice * item.qty,
                      cogsValue: item.calculatedCogs || 0,
                      note: `[PAID UPFRONT - ${paymentData.paymentMethod}] ${typeLabel}. Order: ${newOrder.orderId}`
                  }));
              }

              // --- FIX: Log discount as a separate negative entry to perfectly balance global finances ---
              if (paymentData.discount && paymentData.discount.amount > 0) {
                  await addDoc(collection(db, 'logs'), cleanPayload({
                      createdAt: timestampNow,
                      timestamp: dateStrNow,
                      itemName: 'Discount Applied',
                      type: 'discount',
                      quantity: 1,
                      unit: 'apply',
                      revenueValue: -paymentData.discount.amount,
                      cogsValue: 0,
                      note: `Discount for Order ${newOrder.orderId}`
                  }));
              }

              await setDoc(doc(db, 'settings', 'finances'), cleanPayload({
                  revenue: (Number(finances?.revenue) || 0) + paymentData.finalTotal,
                  cogs: (Number(finances?.cogs) || 0) + newOrder.totalCogs,
                  wasteCost: Number(finances?.wasteCost) || 0
              }), { merge: true });

              setReceiptData({
                  id: newOrder.orderId,
                  timestamp: newOrder.timestamp,
                  identifier: newOrder.orderType === 'dine-in' ? `Table ${newOrder.tableNumber || '?'}` : (newOrder.orderType === 'takeout' ? (newOrder.platform + ' - ' + newOrder.customerName) : (newOrder.customerName || 'Walk-in')),
                  items: newOrder.items,
                  subtotal: newOrder.totalRevenue,
                  discountAmt: paymentData.discount?.amount || 0,
                  finalTotal: paymentData.finalTotal,
                  paymentMethod: paymentData.paymentMethod
              });
              setShowReceiptModal(true);
          }
          
          // 4. RESET POS
          setCart([]);
          setCustomerName('');
          setTableNumber('');
          setOrderNote('');
          setSelectedPackaging({});
          setPosQuantities({});
          setShowPreFireModal(false);
          setShowCheckoutModal(false);
          setDiscountType('none');
          setDiscountValue('');
          setPaymentMethod('');
          setShowMobileCart(false); // NEW: Closes mobile cart after firing
          
          // Auto-switch to kitchen view so staff sees it unless it's a Quick Sale
          if (orderType !== 'quick-sale') {
              setActiveTab('kitchen'); 
          }

      } catch (error) {
          console.error("Error firing order:", error);
          alert("Failed to fire order. Check connection.");
      } finally {
          setIsSubmittingOrder(false);
      }
  };

  // ============================================================================
  // UNIFIED CHECKOUT LOGIC
  // ============================================================================
  const checkoutBaseAmount = checkoutTarget === 'cart' ? cartTotal : (checkoutTarget?.totalBaseRevenue || 0);
  let discountAmt = 0;
  if (discountType === 'percentage') discountAmt = checkoutBaseAmount * (Number(discountValue)/100);
  if (discountType === 'amount') discountAmt = Number(discountValue);
  const checkoutFinalTotal = Math.max(0, checkoutBaseAmount - discountAmt);

  const handleConfirmPayment = async () => {
      if (isSubmittingOrder) return;
      setIsSubmittingOrder(true);

      try {
          if (checkoutTarget === 'cart') {
              await executeFireOrder({
                  paymentStatus: 'paid',
                  paymentMethod: paymentMethod,
                  discount: { type: discountType, value: discountValue, amount: discountAmt },
                  finalTotal: checkoutFinalTotal
              });
          } else {
              // Group Payment from Unpaid Tab
              const group = checkoutTarget;
              
              let totalCogs = 0;
              const timestampNow = Date.now();
              const dateStrNow = new Date().toLocaleString();

              for (const o of group.orders) {
                  totalCogs += o.totalCogs;

                  // --- FIX: Log each item in each grouped order individually ---
                  for (const item of o.items) {
                      await addDoc(collection(db, 'logs'), cleanPayload({
                          createdAt: timestampNow,
                          timestamp: dateStrNow,
                          itemName: item.name, // Real food name!
                          type: 'sold',
                          quantity: item.qty,
                          unit: 'portions',
                          revenueValue: item.basePrice * item.qty,
                          cogsValue: item.calculatedCogs || 0, // Uses the COGS saved during executeFireOrder
                          note: `[PAID DEFERRED - ${paymentMethod}] Group: ${group.groupKey}. Order: ${o.orderId}`
                      }));
                  }
              }

              // --- FIX: Log discount to balance finances ---
              if (discountAmt > 0) {
                  await addDoc(collection(db, 'logs'), cleanPayload({
                      createdAt: timestampNow,
                      timestamp: dateStrNow,
                      itemName: 'Discount Applied',
                      type: 'discount',
                      quantity: 1,
                      unit: 'apply',
                      revenueValue: -discountAmt,
                      cogsValue: 0,
                      note: `Discount for Group Bill (${group.groupKey})`
                  }));
              }

              await setDoc(doc(db, 'settings', 'finances'), cleanPayload({
                  revenue: (Number(finances?.revenue) || 0) + checkoutFinalTotal,
                  cogs: (Number(finances?.cogs) || 0) + totalCogs,
                  wasteCost: Number(finances?.wasteCost) || 0
              }), { merge: true });

              for (const o of group.orders) {
                  if (o.firebaseId) {
                      // UPDATE INSTEAD OF DELETE FOR HISTORY
                      await updateDoc(doc(db, 'orders', o.firebaseId), cleanPayload({ 
                          status: 'completed', 
                          paymentStatus: 'paid', 
                          paymentMethod: paymentMethod, 
                          completedAt: Date.now() 
                      }));
                  }
              }

              setReceiptData({
                  id: `REC-${Date.now().toString().slice(-6)}`,
                  timestamp: Date.now(),
                  identifier: group.groupKey,
                  items: group.items,
                  subtotal: group.totalBaseRevenue,
                  discountAmt: discountAmt,
                  finalTotal: checkoutFinalTotal,
                  paymentMethod: paymentMethod
              });
              
              setShowCheckoutModal(false);
              setCheckoutTarget(null);
              setDiscountType('none');
              setDiscountValue('');
              setPaymentMethod('');
              setShowReceiptModal(true);
          }
      } catch (error) {
          console.error(error);
          alert("Payment processing failed.");
      } finally {
          if (checkoutTarget !== 'cart') setIsSubmittingOrder(false); // If cart, executeFireOrder resets it
      }
  };

  // ============================================================================
  // KITCHEN LOGIC (TAB 3)
  // ============================================================================
  const updateOrderStatus = async (firebaseId, newStatus) => {
      if (!firebaseId || isSubmittingOrder) return;
      setIsSubmittingOrder(true);
      try {
          await updateDoc(doc(db, 'orders', firebaseId), cleanPayload({ status: newStatus }));
      } catch (error) {
          console.error("Error updating order status:", error);
      } finally {
          setIsSubmittingOrder(false);
      }
  };

  const handleCancelOrder = async (order) => {
      if (isSubmittingOrder) return;
      if (!window.confirm(`Are you sure you want to VOID order ${order.orderId}?\nThis will permanently remove the ticket and return all items and packaging to stock.`)) return;
      
      setIsSubmittingOrder(true);
      try {
          let fgRestores = {};
          let rawRestores = {};

          // 1. Calculate items to restore
          for (const item of order.items) {
              if (item.type === 'individual') {
                  const fgItem = (finishedGoods || []).find(i => i.id === item.id);
                  if (fgItem) {
                      fgRestores[fgItem.id] = (fgRestores[fgItem.id] || 0) + item.qty;
                  }
              } else if (item.type === 'combo') {
                  const combo = (comboMeals || []).find(c => c.id === item.id);
                  if (combo) {
                      for (const cItem of (combo.items || [])) {
                          const restoreQty = (Number(cItem.quantity) || 1) * item.qty;
                          if (cItem.type === 'recipe') {
                              const fgItem = (finishedGoods || []).find(fg => fg.recipeId === cItem.itemId);
                              if (fgItem) fgRestores[fgItem.id] = (fgRestores[fgItem.id] || 0) + restoreQty;
                          } else {
                              const rawItem = (ingredients || []).find(i => i.id === cItem.itemId);
                              if (rawItem) rawRestores[rawItem.id] = (rawRestores[rawItem.id] || 0) + restoreQty;
                          }
                      }
                  }
              }
          }

          // 2. Calculate packaging to restore
          if (order.packaging && order.packaging.length > 0) {
              for (const pkg of order.packaging) {
                  const pkgItem = (ingredients || []).find(i => i.id === pkg.id);
                  if (pkgItem) {
                      rawRestores[pkgItem.id] = (rawRestores[pkgItem.id] || 0) + pkg.qty;
                  }
              }
          }

          // 3. Apply restores to Firestore WITH PARTIAL FAILURE PROTECTION
          try {
              for (const [fgId, addQty] of Object.entries(fgRestores)) {
                  const fgItem = (finishedGoods || []).find(i => i.id === fgId);
                  if (fgItem) await updateDoc(doc(db, 'finishedGoods', fgId), cleanPayload({ stock: (Number(fgItem.stock) || 0) + addQty }));
              }
              for (const [rawId, addQty] of Object.entries(rawRestores)) {
                  const rawItem = (ingredients || []).find(i => i.id === rawId);
                  if (rawItem) await updateDoc(doc(db, 'ingredients', rawId), cleanPayload({ stock: (Number(rawItem.stock) || 0) + addQty }));
              }
          } catch (restoreError) {
              console.error("Partial restore failure:", restoreError);
              alert("Failed to fully restore stock. Order cancellation aborted to prevent inconsistency.");
              setIsSubmittingOrder(false);
              return; // Stop execution to prevent deleting the order
          }

          // 4. Log the cancellation
          const typeLabel = order.orderType === 'dine-in' ? `Dine-In (Table ${order.tableNumber || '?'})` : `Takeout (${order.platform})`;
          await addDoc(collection(db, 'logs'), cleanPayload({
              createdAt: Date.now(),
              timestamp: new Date().toLocaleString(),
              itemName: `Order ${order.orderId} (${order.customerName})`,
              type: 'voided', // Tracked uniquely in history
              quantity: order.items.reduce((sum, i) => sum + i.qty, 0),
              unit: 'items',
              revenueValue: 0,
              cogsValue: 0,
              note: `[VOIDED] ${typeLabel}. Restored stock. Items: ${order.summary}`
          }));

          // 5. Update order status in Firestore safely for History
          if (order.firebaseId) {
              await updateDoc(doc(db, 'orders', order.firebaseId), cleanPayload({ 
                  status: 'cancelled',
                  cancelledAt: Date.now() 
              }));
          }

      } catch (error) {
          console.error("Error cancelling order:", error);
          alert("Failed to cancel order and restore stock. Please check connection.");
      } finally {
          setIsSubmittingOrder(false);
          setViewingOrder(null);
      }
  };

  const handleCompleteOrderClick = async (order) => {
      if (isSubmittingOrder) return;
      
      if (order.paymentStatus === 'paid') {
          // Already logged at checkout. Just mark as completed.
          setIsSubmittingOrder(true);
          try {
              if (order.firebaseId) {
                  await updateDoc(doc(db, 'orders', order.firebaseId), cleanPayload({ 
                      status: 'completed',
                      completedAt: Date.now() 
                  }));
              }
          } catch (error) {
              console.error("Error completing order:", error);
              alert("Failed to close ticket.");
          } finally {
              setIsSubmittingOrder(false);
          }
      } else {
          // UNPAID Flow -> Move to served
          if (!window.confirm(`This order is UNPAID.\nMark as Served and move to the Unpaid Orders tab?`)) return;
          setIsSubmittingOrder(true);
          try {
              if (order.firebaseId) await updateDoc(doc(db, 'orders', order.firebaseId), cleanPayload({ status: 'served' }));
          } catch (error) {
              console.error("Error updating order status:", error);
              alert("Failed to move order.");
          } finally {
              setIsSubmittingOrder(false);
          }
      }
  };

  const handleExportHistoryCSV = () => {
      const historyOrders = liveOrders.filter(o => o.status === 'completed' || o.status === 'cancelled').sort((a, b) => b.timestamp - a.timestamp);
      if (historyOrders.length === 0) {
          alert("No history to export.");
          return;
      }

      const headers = ['Date', 'Time', 'Order ID', 'Type', 'Customer/Table', 'Status', 'Payment Method', 'Items Sold', 'Total Amount (PHP)'];
      const rows = historyOrders.map(o => {
          const cleanItems = o.items?.map(i => `${i.qty}x ${i.name}`).join(' | ') || '';
          return [
              `"${new Date(o.timestamp).toLocaleDateString()}"`,
              `"${new Date(o.timestamp).toLocaleTimeString()}"`,
              `"${o.orderId}"`,
              `"${o.orderType === 'quick-sale' ? 'Quick Sale' : o.orderType}"`,
              `"${o.orderType === 'dine-in' ? `Table ${o.tableNumber || '?'}` : (o.customerName || 'Walk-in')}"`,
              `"${o.status}"`,
              `"${o.paymentMethod || 'N/A'}"`,
              `"${cleanItems}"`,
              (o.finalTotal || o.totalRevenue)
          ];
      });

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', `Order_History_${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
  };

  return (
    <div className="max-w-[1400px] mx-auto h-auto lg:h-[calc(100vh-8rem)] flex flex-col pb-24 lg:pb-0">
        
        {/* --- GLOBAL TOGGLE --- */}
        <div className="flex bg-slate-200 p-1 sm:p-1.5 rounded-xl sm:rounded-2xl mb-4 sm:mb-6 shrink-0 w-full max-w-4xl mx-auto shadow-inner border border-slate-300 overflow-x-auto">
            <button 
              onClick={() => setActiveTab('register')}
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-sm font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 sm:gap-2 ${activeTab === 'register' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <ShoppingBag size={18} className="hidden sm:block" /> Register
            </button>
            <button 
              onClick={() => setActiveTab('unpaid')}
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-sm font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 sm:gap-2 relative ${activeTab === 'unpaid' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <Banknote size={18} className="hidden sm:block" /> Unpaid Orders
              {unpaidOrders.length > 0 && (
                  <span className="absolute z-10 top-0 right-0 sm:top-0.5 sm:right-0.5 bg-red-500 text-white text-[9px] sm:text-[10px] w-4 h-4 sm:w-5 sm:h-5 flex items-center justify-center rounded-full shadow-md animate-bounce">
                      {unpaidOrders.length}
                  </span>
              )}
            </button>
            <button 
              onClick={() => setActiveTab('kitchen')}
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-sm font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 sm:gap-2 relative ${activeTab === 'kitchen' ? 'bg-white text-orange-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <ChefHat size={18} className="hidden sm:block" /> Kitchen Board
              {liveOrders.filter(o => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready').length > 0 && (
                  <span className="absolute z-10 top-0 right-0 sm:top-0.5 sm:right-0.5 bg-orange-500 text-white text-[9px] sm:text-[10px] w-4 h-4 sm:w-5 sm:h-5 flex items-center justify-center rounded-full shadow-md animate-bounce">
                      {liveOrders.filter(o => o.status === 'pending' || o.status === 'preparing' || o.status === 'ready').length}
                  </span>
              )}
            </button>
            <button 
              onClick={() => setActiveTab('history')}
              className={`flex-1 min-w-[120px] py-2 sm:py-3 text-[10px] sm:text-sm font-black uppercase tracking-widest rounded-lg sm:rounded-xl transition-all flex items-center justify-center gap-1 sm:gap-2 relative ${activeTab === 'history' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-500 hover:text-slate-700'}`}
            >
              <History size={18} className="hidden sm:block" /> Order History
            </button>
        </div>

        {/* =========================================================================
            TAB 1: CASHIER REGISTER (Split Screen)
        ========================================================================= */}
        {activeTab === 'register' && (
            <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0 relative z-10">
                
                {/* LEFT: MENU GRID (70%) */}
                <div className="flex-1 lg:flex-[2.5] bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col overflow-hidden min-h-[600px] lg:min-h-0 lg:h-auto">
                    <div className="p-3 sm:p-6 border-b border-slate-100 flex flex-col gap-3 sm:gap-4 bg-slate-50 shrink-0">
                        <div className="flex flex-row items-center justify-between gap-2 sm:gap-4">
                            <h2 className="text-sm sm:text-xl font-black text-slate-800 flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0">
                                <UtensilsCrossed className="text-blue-500 w-4 h-4 sm:w-5 sm:h-5"/> Order Intake
                            </h2>
                            <div className="relative w-full min-w-0 sm:w-64">
                                <Search className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                <input 
                                    type="text" 
                                    placeholder="Search meals..." 
                                    className="w-full pl-8 pr-3 py-1.5 sm:pl-9 sm:pr-4 sm:py-2 bg-white border border-slate-200 rounded-lg sm:rounded-xl outline-none focus:border-blue-500 transition-all shadow-sm text-xs sm:text-sm font-bold text-slate-700"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="flex flex-col gap-3">
                            <div className="flex bg-slate-200/60 p-1 rounded-xl w-fit">
                                {['Individual Meals', 'Combo Meals'].map(tab => (
                                    <button 
                                        key={tab} 
                                        onClick={() => { setMealsTab(tab); setCategoryFilter('All'); }} 
                                        className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-all ${mealsTab === tab ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                    >
                                        {tab === 'Individual Meals' ? 'Individual Dishes and Batches' : 'Assembled Meals'}
                                    </button>
                                ))}
                            </div>
                            <div className="flex gap-2 overflow-x-auto sm:flex-wrap scrollbar-hide pb-1 items-center">
                                <button 
                                    onClick={() => setCategoryFilter('All')} 
                                    className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap shrink-0 border ${categoryFilter === 'All' ? 'bg-white text-blue-600 border-blue-600 shadow-sm' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                                >
                                    All
                                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] leading-none ${categoryFilter === 'All' ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts['All']}</span>
                                </button>
                                {(mealsTab === 'Individual Meals' ? recipeCategories : comboCategories).map(cat => (
                                    <button 
                                        key={cat} 
                                        onClick={() => setCategoryFilter(cat)} 
                                        className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap shrink-0 border ${categoryFilter === cat ? 'bg-white text-blue-600 border-blue-600 shadow-sm' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                                    >
                                        {cat}
                                        <span className={`px-1.5 py-0.5 rounded-full text-[9px] leading-none ${categoryFilter === cat ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts[cat] || 0}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    
                    <div className="p-4 sm:p-6 pb-28 sm:pb-6 overflow-y-auto custom-scrollbar flex-1 min-h-0">
                        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-4 relative">
                            {availableMenu
                                .filter(item => {
                                    if (mealsTab === 'Individual Meals' && item.menuType === 'combo') return false;
                                    if (mealsTab === 'Combo Meals' && item.menuType === 'individual') return false;
                                    if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
                                    if (searchTerm && !item.name.toLowerCase().includes(searchTerm.toLowerCase())) return false;
                                    return true;
                                })
                                .map(item => (
                                <div key={item.id} className={`bg-white rounded-xl sm:rounded-2xl border border-slate-200 shadow-sm flex flex-col transition-all hover:border-blue-300 hover:shadow-md h-auto min-h-[100px] sm:min-h-[140px] ${openPkgMenu === item.id ? 'relative z-50' : 'relative overflow-hidden'}`}>
                                    <div className="p-2 sm:p-4 flex-1 flex flex-col">
                                        <div className="flex justify-between items-start mb-1 sm:mb-2 gap-1.5 sm:gap-2">
                                            <h3 className="font-black text-slate-800 text-xs sm:text-base leading-tight line-clamp-2">{item.name}</h3>
                                            <span className="text-[9px] sm:text-[10px] font-bold text-slate-400 shrink-0 mt-0.5">{item.stock} Left</span>
                                        </div>
                                        <p className="font-black text-blue-600 text-sm sm:text-lg mt-auto">{formatPHP(item.menuType === 'combo' ? item.sellingPrice : (recipes.find(r => r.id === item.recipeId)?.sellingPrice || 0))}</p>
                                    </div>
                                    
                                    <div className={`border-t border-slate-100 bg-slate-50 p-1.5 sm:p-2 flex flex-col gap-1.5 sm:gap-2 ${openPkgMenu === item.id ? 'relative z-50' : ''}`}>
                                        <div className="flex gap-1.5 sm:gap-2 h-8 sm:h-10 mt-auto">
                                            <div className="relative shrink-0">
                                                <button 
                                                   onClick={(e) => { e.stopPropagation(); setOpenPkgMenu(openPkgMenu === item.id ? null : item.id); }}
                                                   className={`h-full aspect-square rounded-md sm:rounded-xl border flex items-center justify-center transition-colors shadow-sm ${(selectedPackaging[item.id] || []).length > 0 ? 'bg-indigo-100 border-indigo-300 text-indigo-700' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'}`}
                                                 >
                                                   <Package size={14} className="sm:w-4 sm:h-4" />
                                                   {(selectedPackaging[item.id] || []).length > 0 && <span className="absolute -top-1 -right-1 bg-indigo-600 text-white text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold">{(selectedPackaging[item.id] || []).length}</span>}
                                                 </button>

                                                 {openPkgMenu === item.id && (
                                                   <>
                                                     {/* --- LOCALIZED OVERLAY (Fixes the invisible click shield bug) --- */}
                                                     <div className="fixed inset-0 z-40 bg-transparent" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpenPkgMenu(null); }}></div>
                                                     
                                                     <div onClick={(e) => e.stopPropagation()} className="absolute bottom-[110%] left-0 mb-2 w-56 bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-100 z-50">
                                                       <div className="bg-slate-50 px-3 py-2 border-b border-slate-100 flex justify-between items-center">
                                                         <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Packaging</span>
                                                         <button onClick={() => setOpenPkgMenu(null)} className="text-slate-400 hover:text-red-500 transition-colors"><X size={14} /></button>
                                                       </div>
                                                       <div className="max-h-48 overflow-y-auto p-2 flex flex-col gap-1 custom-scrollbar text-left relative z-50">
                                                         {packagingItems.length === 0 ? (
                                                           <p className="text-[10px] text-slate-400 text-center py-4">No packaging in Masterlist.</p>
                                                         ) : (
                                                           packagingItems.map(pkg => {
                                                             const isSelected = (selectedPackaging[item.id] || []).includes(pkg.id);
                                                             
                                                             // --- LIVE STOCK CHECK ---
                                                             const pkgInCartQty = cart.reduce((sum, order) => (order.packaging || []).includes(pkg.id) ? sum + order.qty : sum, 0);
                                                             const effectivePkgStock = (pkg.stock || 0) - pkgInCartQty;
                                                             const hasStock = effectivePkgStock >= 1;

                                                             return (
                                                               <div 
                                                                 key={pkg.id} 
                                                                 onClick={(e) => {
                                                                   e.preventDefault();
                                                                   e.stopPropagation(); 
                                                                   if (!hasStock && !isSelected) return; 
                                                                   togglePackaging(item.id, pkg.id);
                                                                 }}
                                                                 className={`flex items-center gap-2 p-2 rounded-lg transition-colors border border-transparent ${!hasStock && !isSelected ? 'opacity-40 grayscale cursor-not-allowed' : 'cursor-pointer hover:bg-indigo-50 hover:border-indigo-100'}`}
                                                               >
                                                                 <div className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center transition-colors ${isSelected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>
                                                                   {isSelected && <CheckCircle size={10} strokeWidth={4} />}
                                                                 </div>
                                                                 <div className="flex-1 min-w-0 pointer-events-none">
                                                                   <p className={`text-xs font-bold truncate ${isSelected ? 'text-indigo-700' : 'text-slate-700'}`}>{pkg.name}</p>
                                                                   {!hasStock && !isSelected && <p className="text-[8px] text-red-500 uppercase tracking-widest leading-none mt-0.5 font-black">Out of Stock</p>}
                                                                 </div>
                                                               </div>
                                                             );
                                                           })
                                                         )}
                                                       </div>
                                                     </div>
                                                   </>
                                                 )}
                                            </div>

                                            <input 
                                                type="number" min="1" placeholder="1"
                                                value={posQuantities[item.id] || ''}
                                                onChange={(e) => setPosQuantities({...posQuantities, [item.id]: parseInt(e.target.value) || ''})}
                                                className="w-10 sm:w-14 rounded-md sm:rounded-lg border border-slate-200 focus:border-blue-500 text-center text-[10px] sm:text-xs font-bold outline-none transition-all shadow-sm"
                                            />
                                            <button 
                                              onClick={() => { addToCart(item, item.menuType, posQuantities[item.id] || 1); setPosQuantities({...posQuantities, [item.id]: ''}); }}
                                              className="flex-1 h-full rounded-md sm:rounded-lg flex items-center justify-center gap-1 text-[10px] sm:text-xs font-black uppercase tracking-widest transition-all shadow-sm bg-green-600 text-white hover:bg-green-700 active:scale-95"
                                            >
                                              + <span className="hidden sm:inline">Add</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* --- FLOATING CART BAR (MOBILE ONLY) --- */}
                <div className={`lg:hidden fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-sm bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 p-4 z-[60] flex justify-between items-center transition-all ${showMobileCart ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                    <div className="flex items-center gap-3 px-2">
                        <div className="relative">
                            <ShoppingBag size={24} className="text-blue-400" />
                            <span className="absolute -top-2 -right-2 bg-blue-600 text-white text-[10px] w-5 h-5 flex items-center justify-center rounded-full font-black">{cart.reduce((sum, item) => sum + item.qty, 0)}</span>
                        </div>
                        <div>
                            <p className="text-[10px] text-slate-400 uppercase font-black tracking-widest">Active Ticket</p>
                            <p className="text-lg font-black text-white leading-none">{formatPHP(cartTotal)}</p>
                        </div>
                    </div>
                    <button 
                        onClick={() => setShowMobileCart(true)}
                        className="bg-blue-600 text-white px-5 py-3 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-blue-700 transition-all active:scale-95 flex items-center gap-2 shadow-lg"
                    >
                        View <ArrowRight size={16} />
                    </button>
                </div>

                {/* RIGHT: ACTIVE TICKET (30% on Desktop, Modal on Mobile) */}
                <div className={`flex-none lg:flex-1 bg-white rounded-none lg:rounded-3xl border-0 lg:border border-slate-200 shadow-sm flex flex-col overflow-hidden w-full h-full lg:h-auto ${showMobileCart ? 'fixed inset-0 z-[100]' : 'hidden lg:flex'}`}>
                    
                    {/* Mobile Only: Header */}
                    <div className="lg:hidden flex justify-between items-center p-4 bg-slate-900 text-white shrink-0 shadow-md relative z-30">
                        <h3 className="font-black text-lg flex items-center gap-2"><ShoppingBag size={20} className="text-blue-400" /> Ticket Details</h3>
                        <button onClick={() => setShowMobileCart(false)} className="text-slate-400 hover:text-white bg-slate-800 p-2 rounded-full transition-colors"><X size={20}/></button>
                    </div>

                    {/* OPTIMIZED DARK HEADER SECTION */}
                    <div className="p-4 sm:p-5 bg-slate-800 text-white space-y-3 shrink-0 z-20 relative">
                        <div className="flex bg-slate-900 p-1 rounded-lg">
                            <button 
                                onClick={() => setOrderType('dine-in')} 
                                className={`flex-1 py-1.5 text-xs font-black uppercase tracking-widest rounded-md transition-all ${orderType === 'dine-in' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
                            >
                                Dine In
                            </button>
                            <button 
                                onClick={() => setOrderType('takeout')} 
                                className={`flex-1 py-1.5 text-xs font-black uppercase tracking-widest rounded-md transition-all ${orderType === 'takeout' ? 'bg-orange-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
                            >
                                Takeout
                            </button>
                            <button 
                                onClick={() => setOrderType('quick-sale')} 
                                className={`flex-1 py-1.5 text-xs font-black uppercase tracking-widest rounded-md transition-all ${orderType === 'quick-sale' ? 'bg-green-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
                            >
                                Quick Sale
                            </button>
                        </div>
                        
                        {orderType === 'dine-in' && (
                            <div className="flex gap-2">
                                <input 
                                    type="text" 
                                    placeholder="Table # *" 
                                    className="w-1/3 bg-slate-700/50 border border-slate-600 text-white placeholder-slate-400 p-2.5 rounded-lg text-sm font-bold outline-none focus:border-blue-400 text-center transition-colors"
                                    value={tableNumber}
                                    onChange={(e) => setTableNumber(e.target.value)}
                                />
                                <input 
                                    type="text" 
                                    placeholder="Customer Name (Optional)" 
                                    className="flex-1 bg-slate-700/50 border border-slate-600 text-white placeholder-slate-400 p-2.5 rounded-lg text-sm font-bold outline-none focus:border-blue-400 transition-colors"
                                    value={customerName}
                                    onChange={(e) => setCustomerName(e.target.value)}
                                />
                            </div>
                        )}
                        {orderType === 'takeout' && (
                            <div className="flex gap-2">
                                <select 
                                    className="w-1/3 bg-slate-700/50 border border-slate-600 text-white p-2.5 rounded-lg text-sm font-bold outline-none focus:border-orange-400 appearance-none cursor-pointer transition-colors"
                                    value={platform}
                                    onChange={(e) => setPlatform(e.target.value)}
                                >
                                    <option value="Walk-in">Walk-in</option>
                                    <option value="GrabFood">GrabFood</option>
                                    <option value="FoodPanda">FoodPanda</option>
                                    <option value="In-house">In-house</option>
                                </select>
                                <input 
                                    type="text" 
                                    placeholder="Customer or Rider Name" 
                                    className="flex-1 bg-slate-700/50 border border-slate-600 text-white placeholder-slate-400 p-2.5 rounded-lg text-sm font-bold outline-none focus:border-orange-400 transition-colors"
                                    value={customerName}
                                    onChange={(e) => setCustomerName(e.target.value)}
                                />
                            </div>
                        )}
                        {orderType === 'quick-sale' && (
                            <div className="flex gap-2">
                                <input 
                                    type="text" 
                                    placeholder="Customer Name (Optional)" 
                                    className="flex-1 bg-slate-700/50 border border-slate-600 text-white placeholder-slate-400 p-2.5 rounded-lg text-sm font-bold outline-none focus:border-green-400 transition-colors"
                                    value={customerName}
                                    onChange={(e) => setCustomerName(e.target.value)}
                                />
                            </div>
                        )}
                    </div>
                    
                    <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-4 bg-slate-50">
                        {cart.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-400 opacity-60">
                                <ShoppingBag size={48} className="mb-4" />
                                <p className="font-bold">Ticket is empty</p>
                            </div>
                        ) : (
                            cart.map(item => (
                                <div key={item.cartId} className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm">
                                    <div className="flex justify-between items-start mb-2">
                                        <div>
                                            <p className="font-bold text-slate-800 text-sm leading-tight pr-2">{item.name}</p>
                                            {item.packaging && item.packaging.length > 0 && (
                                                <p className="text-[10px] text-slate-400 font-medium mt-1">+ {item.packaging.length} Pkg (Logged to COGS)</p>
                                            )}
                                        </div>
                                        <button onClick={() => setCart(cart.filter(c => c.cartId !== item.cartId))} className="text-slate-300 hover:text-red-500"><X size={16}/></button>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg">
                                            <button onClick={() => updateCartQty(item.cartId, -1)} className="w-6 h-6 bg-white rounded flex items-center justify-center shadow-sm hover:text-blue-600"><Minus size={14}/></button>
                                            <span className="w-6 text-center font-black text-sm">{item.qty}</span>
                                            <button onClick={() => updateCartQty(item.cartId, 1)} className="w-6 h-6 bg-white rounded flex items-center justify-center shadow-sm hover:text-blue-600"><Plus size={14}/></button>
                                        </div>
                                        <p className="font-black text-slate-700">{formatPHP(item.basePrice * item.qty)}</p>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    <div className="p-4 sm:p-6 bg-white border-t border-slate-100 space-y-4">
                        <input 
                            type="text" 
                            placeholder="Order Notes (e.g. No onions)" 
                            className="w-full bg-slate-50 border border-slate-200 text-sm p-3 rounded-xl outline-none focus:border-blue-400"
                            value={orderNote}
                            onChange={(e) => setOrderNote(e.target.value)}
                        />
                        <div className="flex justify-between items-end">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Total Due</span>
                            <span className="text-3xl font-black text-blue-600 leading-none">{formatPHP(cartTotal)}</span>
                        </div>
                        <button 
                            onClick={handleFireOrderClick}
                            disabled={cart.length === 0 || isSubmittingOrder}
                            className={`w-full py-4 rounded-2xl font-black uppercase tracking-widest text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95 ${cart.length > 0 && !isSubmittingOrder ? (orderType === 'quick-sale' ? 'bg-green-600 hover:bg-green-700 text-white' : 'bg-blue-600 hover:bg-blue-700 text-white') : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
                        >
                            {orderType === 'quick-sale' ? 'Quick Checkout' : 'Fire Order'} <ArrowRight size={18} />
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* =========================================================================
            TAB 2: UNPAID ORDERS (NEW)
        ========================================================================= */}
        {activeTab === 'unpaid' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                {Object.values(groupedUnpaid).map(group => (
                    <div key={group.groupKey} className="bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-slate-200 shadow-sm flex flex-col">
                        <div className="flex justify-between items-start mb-4">
                            <div>
                                <h3 className="text-xl font-black text-slate-800">{group.groupKey}</h3>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">{group.orders.length} Order(s)</p>
                            </div>
                            <span className="bg-red-100 text-red-700 text-[10px] font-black px-2 py-1 rounded uppercase tracking-widest">Unpaid</span>
                        </div>
                        <div className="flex-1 space-y-2 sm:space-y-4 mb-4 sm:mb-6">
                            {group.orders.map(order => (
                                <div key={order.orderId} className="bg-slate-50 p-2 sm:p-3 rounded-lg sm:rounded-xl border border-slate-100 relative">
                                    <div className="flex justify-between items-start mb-2 pr-6">
                                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Order {order.orderId}</p>
                                        <p className="text-[10px] font-bold text-slate-400">{new Date(order.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
                                    </div>
                                    <button onClick={() => handleCancelOrder(order)} disabled={isSubmittingOrder} className="absolute top-2.5 right-2.5 text-slate-300 hover:text-red-500 transition-colors disabled:opacity-50" title="Cancel this specific order">
                                        <Trash2 size={14}/>
                                    </button>
                                    <ul className="space-y-1">
                                        {order.items.map((item, i) => (
                                            <li key={i} className="flex justify-between text-sm">
                                                <span className="font-bold text-slate-700"><span className="text-slate-400 mr-1">{item.qty}x</span> {item.name}</span>
                                                <span className="text-slate-500">{formatPHP(item.basePrice * item.qty)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                        <div className="mt-auto pt-4 border-t border-slate-100 flex justify-between items-center mb-4">
                            <span className="text-xs font-black text-slate-400 uppercase tracking-widest">Total Due</span>
                            <span className="text-2xl font-black text-blue-600">{formatPHP(group.totalBaseRevenue)}</span>
                        </div>
                        <button 
                            onClick={() => {
                                setCheckoutTarget(group);
                                setShowCheckoutModal(true);
                            }}
                            className="w-full py-3 sm:py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl sm:rounded-2xl font-black uppercase tracking-widest text-sm transition-all shadow-lg active:scale-95"
                        >
                            Process Payment
                        </button>
                    </div>
                ))}
                {Object.keys(groupedUnpaid).length === 0 && (
                    <div className="col-span-full h-full flex flex-col items-center justify-center text-slate-400 opacity-60 min-h-[400px]">
                        <Banknote size={64} className="mb-4" />
                        <p className="font-bold text-xl">No Unpaid Orders</p>
                        <p className="text-sm">Fired unpaid orders will appear here.</p>
                    </div>
                )}
            </div>
        )}

        {/* =========================================================================
            TAB 3: KITCHEN KANBAN BOARD
        ========================================================================= */}
        {activeTab === 'kitchen' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 flex-1 min-h-0 overflow-x-auto">
                
                {/* COLUMN 1: PENDING */}
                <div className="bg-slate-100/50 rounded-3xl border border-slate-200 p-4 flex flex-col min-w-[300px]">
                    <div className="flex items-center justify-between mb-4 px-2">
                        <h3 className="font-black text-slate-700 uppercase tracking-widest flex items-center gap-2"><AlertCircle size={16} className="text-red-500"/> Pending</h3>
                        <span className="bg-slate-200 text-slate-600 text-xs font-black px-2 py-0.5 rounded-full">{liveOrders.filter(o => o.status === 'pending').length}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
                        {liveOrders.filter(o => o.status === 'pending').map(order => (
                            <div key={order.orderId} className="bg-white p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-sm border border-slate-200 border-l-4 border-l-red-500 animate-in slide-in-from-left-4">
                                <div className="flex justify-between items-start mb-2 sm:mb-3 border-b border-slate-100 pb-2 sm:pb-3">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <p className="text-xs font-black text-red-500">{order.orderId}</p>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.paymentStatus === 'paid' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                {order.paymentStatus === 'paid' ? 'PAID' : 'UNPAID'}
                                            </span>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'}`}>
                                                {order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : order.platform}
                                            </span>
                                        </div>
                                        <p className="font-black text-slate-800 text-lg leading-none">{order.customerName}</p>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1"><Clock size={12}/> {new Date(order.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => setViewingOrder(order)} disabled={isSubmittingOrder} className="text-slate-300 hover:text-blue-500 transition-colors p-1 disabled:opacity-50" title="View Details">
                                                <Eye size={14}/>
                                            </button>
                                            <button onClick={() => handleCancelOrder(order)} disabled={isSubmittingOrder} className="text-slate-300 hover:text-red-500 transition-colors p-1 disabled:opacity-50" title="Cancel Order & Restore Stock">
                                                <Trash2 size={14}/>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                                <ul className="space-y-1 sm:space-y-1.5 mb-2 sm:mb-4">
                                    {order.items.map((item, i) => (
                                        <li key={i} className="text-xs sm:text-sm font-bold text-slate-700 flex items-start gap-2">
                                            <span className="text-slate-400 font-medium">{item.qty}x</span> {item.name}
                                        </li>
                                    ))}
                                </ul>
                                
                                {/* KANBAN PACKAGING DISPLAY */}
                                {order.packaging && order.packaging.length > 0 && (
                                    <div className="mb-2 sm:mb-4 pt-2 border-t border-slate-100">
                                        <p className="text-[9px] font-black text-indigo-400 uppercase tracking-widest mb-1.5">Packaging Details</p>
                                        <ul className="space-y-1">
                                            {order.packaging.map((pkg, i) => (
                                                <li key={i} className="text-xs font-bold text-indigo-700 flex items-start gap-2">
                                                    <span className="text-indigo-400">{pkg.qty}x</span> {pkg.name}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {order.note && <p className="text-xs font-bold text-orange-700 bg-orange-50 p-2 rounded-lg mb-2 sm:mb-4">Note: {order.note}</p>}
                                <button onClick={() => updateOrderStatus(order.firebaseId, 'preparing')} disabled={isSubmittingOrder} className="w-full py-2 sm:py-3 bg-red-50 text-red-600 hover:bg-red-500 hover:text-white rounded-lg sm:rounded-xl font-black uppercase tracking-widest text-xs transition-colors disabled:opacity-50">
                                    Start Prep
                                </button>
                            </div>
                        ))}
                    </div>
                </div>

                {/* COLUMN 2: PREPARING */}
                <div className="bg-slate-100/50 rounded-3xl border border-slate-200 p-4 flex flex-col min-w-[300px]">
                    <div className="flex items-center justify-between mb-4 px-2">
                        <h3 className="font-black text-slate-700 uppercase tracking-widest flex items-center gap-2"><ChefHat size={16} className="text-orange-500"/> Preparing</h3>
                        <span className="bg-slate-200 text-slate-600 text-xs font-black px-2 py-0.5 rounded-full">{liveOrders.filter(o => o.status === 'preparing').length}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
                        {liveOrders.filter(o => o.status === 'preparing').map(order => (
                            <div key={order.orderId} className="bg-white p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-md border border-slate-200 border-l-4 border-l-orange-500 animate-in zoom-in-95">
                                <div className="flex justify-between items-start mb-2 sm:mb-3 border-b border-slate-100 pb-2 sm:pb-3">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <p className="text-xs font-black text-orange-500">{order.orderId}</p>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.paymentStatus === 'paid' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                {order.paymentStatus === 'paid' ? 'PAID' : 'UNPAID'}
                                            </span>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'}`}>
                                                {order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : order.platform}
                                            </span>
                                        </div>
                                        <p className="font-black text-slate-800 text-lg leading-none">{order.customerName}</p>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <span className="text-[10px] font-bold text-slate-400 flex items-center gap-1"><Clock size={12}/> {new Date(order.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => setViewingOrder(order)} disabled={isSubmittingOrder} className="text-slate-300 hover:text-blue-500 transition-colors p-1 disabled:opacity-50" title="View Details">
                                                <Eye size={14}/>
                                            </button>
                                            <button onClick={() => handleCancelOrder(order)} disabled={isSubmittingOrder} className="text-slate-300 hover:text-red-500 transition-colors p-1 disabled:opacity-50" title="Cancel Order & Restore Stock">
                                                <Trash2 size={14}/>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                                <ul className="space-y-1 sm:space-y-1.5 mb-2 sm:mb-4 opacity-80">
                                    {order.items.map((item, i) => (
                                        <li key={i} className="text-xs sm:text-sm font-bold text-slate-700 flex items-start gap-2">
                                            <span className="text-slate-400 font-medium">{item.qty}x</span> {item.name}
                                        </li>
                                    ))}
                                </ul>

                                {/* KANBAN PACKAGING DISPLAY */}
                                {order.packaging && order.packaging.length > 0 && (
                                    <div className="mb-2 sm:mb-4 pt-2 border-t border-slate-100 opacity-80">
                                        <p className="text-[9px] font-black text-indigo-400 uppercase tracking-widest mb-1.5">Packaging Details</p>
                                        <ul className="space-y-1">
                                            {order.packaging.map((pkg, i) => (
                                                <li key={i} className="text-xs font-bold text-indigo-700 flex items-start gap-2">
                                                    <span className="text-indigo-400">{pkg.qty}x</span> {pkg.name}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {order.note && <p className="text-xs font-bold text-orange-700 bg-orange-50 p-2 rounded-lg mb-2 sm:mb-4">Note: {order.note}</p>}
                                <div className="flex gap-2">
                                    <button onClick={() => updateOrderStatus(order.firebaseId, 'pending')} disabled={isSubmittingOrder} className="w-10 sm:w-12 flex-shrink-0 flex items-center justify-center bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-lg sm:rounded-xl transition-colors shadow-sm disabled:opacity-50" title="Return to Pending">
                                        <ArrowLeft size={18} />
                                    </button>
                                    <button onClick={() => updateOrderStatus(order.firebaseId, 'ready')} disabled={isSubmittingOrder} className="flex-1 py-2 sm:py-3 bg-orange-500 hover:bg-orange-600 text-white rounded-lg sm:rounded-xl font-black uppercase tracking-widest text-xs transition-colors shadow-sm disabled:opacity-50">
                                        Mark Ready
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* COLUMN 3: READY FOR PICKUP */}
                <div className="bg-slate-100/50 rounded-3xl border border-slate-200 p-4 flex flex-col min-w-[300px]">
                    <div className="flex items-center justify-between mb-4 px-2">
                        <h3 className="font-black text-slate-700 uppercase tracking-widest flex items-center gap-2"><CheckCircle size={16} className="text-emerald-500"/> Ready for Pickup</h3>
                        <span className="bg-slate-200 text-slate-600 text-xs font-black px-2 py-0.5 rounded-full">{liveOrders.filter(o => o.status === 'ready').length}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto custom-scrollbar space-y-4 pr-1">
                        {liveOrders.filter(o => o.status === 'ready').map(order => (
                            <div key={order.orderId} className="bg-emerald-50 p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-sm border border-emerald-200 border-l-4 border-l-emerald-500 animate-in slide-in-from-left-4">
                                <div className="flex justify-between items-start mb-2 sm:mb-4 border-b border-emerald-200/50 pb-2 sm:pb-3">
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <p className="text-xs font-black text-emerald-600">{order.orderId}</p>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.paymentStatus === 'paid' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                                {order.paymentStatus === 'paid' ? 'PAID' : 'UNPAID'}
                                            </span>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded ${order.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'}`}>
                                                {order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : order.platform}
                                            </span>
                                        </div>
                                        <p className="font-black text-emerald-900 text-lg leading-none">{order.customerName}</p>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <div className="w-8 h-8 bg-emerald-200 rounded-full flex items-center justify-center text-emerald-700 mb-1">
                                            <ShoppingBag size={14}/>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <button onClick={() => setViewingOrder(order)} disabled={isSubmittingOrder} className="text-emerald-400 hover:text-blue-500 transition-colors p-1 disabled:opacity-50" title="View Details">
                                                <Eye size={14}/>
                                            </button>
                                            <button onClick={() => handleCancelOrder(order)} disabled={isSubmittingOrder} className="text-emerald-400 hover:text-red-500 transition-colors p-1 disabled:opacity-50" title="Cancel Order & Restore Stock">
                                                <Trash2 size={14}/>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* KANBAN PACKAGING DISPLAY */}
                                {order.packaging && order.packaging.length > 0 && (
                                    <div className="mb-2 sm:mb-4">
                                        <p className="text-[9px] font-black text-emerald-600 uppercase tracking-widest mb-1.5">Packaging Check</p>
                                        <ul className="space-y-1">
                                            {order.packaging.map((pkg, i) => (
                                                <li key={i} className="text-xs font-bold text-emerald-800 flex items-start gap-2">
                                                    <span className="text-emerald-600">{pkg.qty}x</span> {pkg.name}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                <div className="flex gap-2">
                                    <button onClick={() => updateOrderStatus(order.firebaseId, 'preparing')} disabled={isSubmittingOrder} className="w-10 sm:w-12 flex-shrink-0 flex items-center justify-center bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg sm:rounded-xl transition-colors shadow-sm disabled:opacity-50" title="Return to Preparing">
                                        <ArrowLeft size={18} />
                                    </button>
                                    <button onClick={() => handleCompleteOrderClick(order)} disabled={isSubmittingOrder} className={`flex-1 py-3 sm:py-4 text-white rounded-lg sm:rounded-xl font-black uppercase tracking-widest text-xs transition-colors shadow-lg active:scale-95 flex justify-center items-center gap-2 disabled:opacity-50 ${order.paymentStatus === 'paid' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                                        {order.paymentStatus === 'paid' ? <><Banknote size={16}/> Complete & Clear</> : <><ArrowRight size={16}/> Mark as Served</>}
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        )}

        {/* =========================================================================
            TAB 4: ORDER HISTORY (NEW)
        ========================================================================= */}
        {activeTab === 'history' && (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm flex-1 min-h-0 overflow-hidden flex flex-col">
                <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 bg-slate-50 shrink-0">
                    <div>
                        <h2 className="text-lg sm:text-xl font-black text-slate-800 flex items-center gap-2">
                            <History className="text-blue-500" size={24}/> Order History
                        </h2>
                        <p className="text-xs font-bold text-slate-500 mt-1">Showing all completed and cancelled orders</p>
                    </div>
                    
                    <div className="flex items-center gap-2">
                        {/* Since Firebase onSnapshot is real-time, this serves mostly as UI feedback for the cashier */}
                        <button 
                            onClick={() => {
                                const btn = document.activeElement;
                                btn.classList.add('opacity-50', 'scale-95');
                                setTimeout(() => btn.classList.remove('opacity-50', 'scale-95'), 200);
                            }}
                            className="flex-1 sm:flex-none px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-widest hover:bg-slate-50 hover:text-blue-600 transition-all shadow-sm flex items-center justify-center gap-2"
                        >
                            <RefreshCcw size={14} /> Refresh
                        </button>
                        <button 
                            onClick={handleExportHistoryCSV}
                            className="flex-1 sm:flex-none px-4 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-widest hover:bg-slate-50 hover:text-blue-600 transition-all shadow-sm flex items-center justify-center gap-2"
                        >
                            <Download size={14} /> Export CSV
                        </button>
                    </div>
                </div>
                
                <div className="flex-1 overflow-auto custom-scrollbar p-4 sm:p-0">
                    
                    {/* --- MOBILE VIEW: CARDS --- */}
                    <div className="sm:hidden space-y-4">
                        {liveOrders
                            .filter(o => o.status === 'completed' || o.status === 'cancelled')
                            .sort((a, b) => b.timestamp - a.timestamp)
                            .map(order => (
                                <div key={order.firebaseId || order.orderId} onClick={() => setViewingOrder(order)} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col gap-3">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <p className="font-black text-slate-800">{order.orderId}</p>
                                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mt-0.5">
                                                {order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : order.customerName || 'Walk-in'}
                                            </p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-xs font-bold text-slate-600">{new Date(order.timestamp).toLocaleDateString()}</p>
                                            <p className="text-[10px] font-black text-slate-400">{new Date(order.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
                                        </div>
                                    </div>
                                    <div className="flex justify-between items-end">
                                        <div className="flex flex-col gap-1.5 items-start">
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${order.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : (order.orderType === 'takeout' ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700')}`}>
                                                {order.orderType === 'quick-sale' ? 'Quick Sale' : order.orderType}
                                            </span>
                                            <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${order.status === 'cancelled' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                                {order.status}
                                            </span>
                                        </div>
                                        <div className="text-right flex flex-col items-end">
                                            <p className="text-lg font-black text-slate-800 leading-none">{formatPHP(order.finalTotal || order.totalRevenue)}</p>
                                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mt-1">
                                                {order.paymentMethod || 'N/A'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        {liveOrders.filter(o => o.status === 'completed' || o.status === 'cancelled').length === 0 && (
                            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                                <p className="text-slate-400 font-bold italic">No historical orders found.</p>
                            </div>
                        )}
                    </div>

                    {/* --- DESKTOP VIEW: TABLE --- */}
                    <div className="hidden sm:block">
                        <table className="w-full text-left whitespace-nowrap min-w-[800px]">
                            <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-widest border-b border-slate-100 sticky top-0 z-10">
                                <tr>
                                    <th className="px-6 py-4">Date & Time</th>
                                    <th className="px-6 py-4">Order Details</th>
                                    <th className="px-6 py-4">Fulfillment / Status</th>
                                    <th className="px-6 py-4">Items Sold</th>
                                    <th className="px-6 py-4">Payment</th>
                                    <th className="px-6 py-4 text-right">Total Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {liveOrders
                                    .filter(o => o.status === 'completed' || o.status === 'cancelled')
                                    .sort((a, b) => b.timestamp - a.timestamp)
                                    .map(order => (
                                        <tr key={order.firebaseId || order.orderId} onClick={() => setViewingOrder(order)} className="hover:bg-slate-50 cursor-pointer transition-colors group">
                                            <td className="px-6 py-4">
                                                <p className="text-xs font-bold text-slate-600">{new Date(order.timestamp).toLocaleDateString()}</p>
                                                <p className="text-[10px] font-black text-slate-400 mt-0.5">{new Date(order.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className="font-black text-slate-800 text-sm">{order.orderId}</p>
                                                <p className="text-[10px] font-bold text-slate-500 mt-0.5 uppercase tracking-wider">
                                                    {order.orderType === 'dine-in' ? `Table ${order.tableNumber || '?'}` : order.customerName || 'Walk-in'}
                                                </p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <div className="flex flex-col gap-1.5 items-start">
                                                    <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${order.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : (order.orderType === 'takeout' ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700')}`}>
                                                        {order.orderType === 'quick-sale' ? 'Quick Sale' : order.orderType}
                                                    </span>
                                                    <span className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${order.status === 'cancelled' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                                                        {order.status}
                                                    </span>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4">
                                                <p className="text-xs font-bold text-slate-600 truncate max-w-[200px]" title={order.summary}>
                                                    {order.items?.map(i => `${i.qty}x ${i.name}`).join(', ')}
                                                </p>
                                            </td>
                                            <td className="px-6 py-4">
                                                <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                                                    {order.paymentMethod || 'N/A'}
                                                </span>
                                            </td>
                                            <td className="px-6 py-4 text-right">
                                                <p className="text-lg font-black text-slate-800">
                                                    {formatPHP(order.finalTotal || order.totalRevenue)}
                                                </p>
                                            </td>
                                        </tr>
                                    ))}
                                {liveOrders.filter(o => o.status === 'completed' || o.status === 'cancelled').length === 0 && (
                                    <tr>
                                        <td colSpan="6" className="p-12 text-center">
                                            <p className="text-slate-400 font-bold italic">No historical orders found.</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        )}

        {/* =========================================================================
            MODALS
        ========================================================================= */}

        {/* --- PRE-FIRE MODAL (Replaces instant fire) --- */}
        {showPreFireModal && (
            <div className="fixed inset-0 z-[110] bg-slate-900/60 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setShowPreFireModal(false)}>
                <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-sm w-full shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
                    <h3 className="text-2xl font-black text-slate-800 mb-2">Fire Order</h3>
                    <p className="text-sm font-bold text-slate-500 mb-6">Choose how to process this order.</p>
                    
                    <div className="space-y-3">
                        <button 
                            onClick={() => {
                                setShowPreFireModal(false);
                                setCheckoutTarget('cart');
                                setShowCheckoutModal(true);
                            }}
                            className="w-full py-4 bg-green-600 hover:bg-green-700 text-white rounded-2xl font-black uppercase tracking-widest text-sm transition-all shadow-lg flex items-center justify-center gap-2"
                        >
                            <Banknote size={18} /> Pay Now
                        </button>
                        <button 
                            onClick={() => {
                                executeFireOrder({
                                    paymentStatus: 'unpaid',
                                    paymentMethod: null,
                                    discount: { type: 'none', value: 0, amount: 0 },
                                    finalTotal: cartTotal
                                });
                            }}
                            className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white rounded-2xl font-black uppercase tracking-widest text-sm transition-all shadow-lg flex items-center justify-center gap-2"
                        >
                            <ChefHat size={18} /> Fire as Unpaid
                        </button>
                    </div>
                    <button onClick={() => setShowPreFireModal(false)} className="mt-6 text-xs font-black text-slate-400 uppercase tracking-widest hover:text-slate-600">Cancel</button>
                </div>
            </div>
        )}

        {/* --- UNIFIED CHECKOUT MODAL --- */}
        {showCheckoutModal && (
            <div className="fixed inset-0 z-[120] bg-slate-900/60 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => { setShowCheckoutModal(false); setCheckoutTarget(null); }}>
                <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl flex flex-col" onClick={e => e.stopPropagation()}>
                    <h3 className="text-2xl font-black text-slate-800 mb-6">Checkout</h3>
                    
                    {/* Discounts */}
                    <div className="mb-6">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Apply Discount</p>
                        <div className="flex gap-2 mb-2">
                            <button onClick={() => {setDiscountType('none'); setDiscountValue('');}} className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors ${discountType === 'none' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>None</button>
                            <button onClick={() => setDiscountType('percentage')} className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors ${discountType === 'percentage' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>% Off</button>
                            <button onClick={() => setDiscountType('amount')} className={`flex-1 py-2 text-xs font-bold rounded-lg transition-colors ${discountType === 'amount' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>₱ Off</button>
                        </div>
                        {discountType !== 'none' && (
                            <input type="number" placeholder={discountType === 'percentage' ? "Enter %" : "Enter Amount"} value={discountValue} onChange={e => setDiscountValue(e.target.value)} className="w-full p-3 border border-slate-200 rounded-xl outline-none focus:border-orange-500 font-bold" />
                        )}
                    </div>

                    {/* Payment Method */}
                    <div className="mb-6">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Payment Method</p>
                        <div className="grid grid-cols-2 gap-2">
                            {['Cash', 'GCash/Maya', 'Bank Transfer', 'Card'].map(method => (
                                <button key={method} onClick={() => setPaymentMethod(method)} className={`p-3 text-sm font-bold rounded-xl transition-colors border ${paymentMethod === method ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'}`}>{method}</button>
                            ))}
                        </div>
                    </div>

                    {/* Summary */}
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 mb-6">
                        <div className="flex justify-between text-sm font-bold text-slate-500 mb-1"><span>Subtotal</span><span>{formatPHP(checkoutBaseAmount)}</span></div>
                        {discountAmt > 0 && <div className="flex justify-between text-sm font-bold text-orange-600 mb-1"><span>Discount</span><span>-{formatPHP(discountAmt)}</span></div>}
                        <div className="flex justify-between items-center mt-3 pt-3 border-t border-slate-200">
                            <span className="text-xs font-black text-slate-800 uppercase tracking-widest">Total Due</span>
                            <span className="text-2xl font-black text-green-600">{formatPHP(checkoutFinalTotal)}</span>
                        </div>
                    </div>

                    <div className="flex gap-2">
                        <button onClick={() => { setShowCheckoutModal(false); setCheckoutTarget(null); }} className="px-6 py-4 rounded-xl font-black text-slate-500 bg-slate-100 hover:bg-slate-200 transition-colors uppercase tracking-widest text-xs">Cancel</button>
                        <button 
                            onClick={handleConfirmPayment} 
                            disabled={!paymentMethod || isSubmittingOrder}
                            className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white rounded-xl font-black uppercase tracking-widest text-xs transition-colors shadow-lg"
                        >
                            Confirm Payment
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* --- RECEIPT MODAL --- */}
        {showReceiptModal && receiptData && (
            <div className="fixed inset-0 z-[130] bg-slate-900/60 flex items-center justify-center p-4 backdrop-blur-sm">
                
                {/* INJECTED CSS FOR PRINTING ONLY THE RECEIPT */}
                <style type="text/css">
                    {`
                    @media print {
                        body * { visibility: hidden; }
                        #printable-receipt, #printable-receipt * { visibility: visible; }
                        #printable-receipt { position: absolute; left: 0; top: 0; width: 100%; max-width: 400px; padding: 20px; }
                        .no-print { display: none !important; }
                    }
                    `}
                </style>

                <div className="bg-white rounded-xl p-8 max-w-sm w-full shadow-2xl flex flex-col items-center animate-in zoom-in-95">
                    
                    {/* PRINTABLE AREA */}
                    <div id="printable-receipt" className="w-full flex flex-col items-center">
                        
                        <div className="text-center mb-6 border-b border-dashed border-slate-300 pb-4 w-full">
                            <h2 className="text-xl font-black text-slate-800">Vince Kitchen Delights</h2>
                            <p className="text-xs font-bold text-slate-500 mt-1">Cainta, Rizal</p>
                            <p className="text-[10px] font-bold text-slate-400 mt-0.5">Tel: (02) 8941 3115 | Mob: 0949 307 4784</p>
                        </div>

                        <CheckCircle size={32} className="text-green-500 mb-2 no-print" />
                        <h3 className="text-lg font-black text-slate-800 mb-1 no-print">Payment Successful</h3>
                        <p className="text-xs font-bold text-slate-400 mb-6">{receiptData.id}</p>

                        <div className="w-full bg-slate-50 p-4 rounded-xl border border-slate-100 text-sm font-medium space-y-2 mb-6">
                            <div className="flex justify-between"><span className="text-slate-500">Date</span><span className="text-slate-800 font-bold text-right">{new Date(receiptData.timestamp).toLocaleString()}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Customer</span><span className="text-slate-800 font-bold text-right">{receiptData.identifier}</span></div>
                            <div className="flex justify-between"><span className="text-slate-500">Method</span><span className="text-slate-800 font-bold text-right">{receiptData.paymentMethod}</span></div>
                        </div>

                        <div className="w-full space-y-2 mb-4 max-h-40 overflow-y-auto custom-scrollbar pr-2">
                            {receiptData.items.map((item, i) => (
                                <div key={i} className="flex justify-between text-sm">
                                    <span className="font-bold text-slate-700"><span className="text-slate-400 mr-1">{item.qty}x</span> {item.name}</span>
                                    <span className="text-slate-600">{formatPHP(item.basePrice * item.qty)}</span>
                                </div>
                            ))}
                        </div>

                        <div className="w-full border-t border-dashed border-slate-300 pt-4 mb-6">
                            <div className="flex justify-between text-sm font-bold text-slate-500 mb-1"><span>Subtotal</span><span>{formatPHP(receiptData.subtotal)}</span></div>
                            {receiptData.discountAmt > 0 && <div className="flex justify-between text-sm font-bold text-orange-600 mb-1"><span>Discount</span><span>-{formatPHP(receiptData.discountAmt)}</span></div>}
                            <div className="flex justify-between items-center mt-2">
                                <span className="font-black text-slate-800 uppercase tracking-widest text-xs">Total Paid</span>
                                <span className="text-xl font-black text-green-600">{formatPHP(receiptData.finalTotal)}</span>
                            </div>
                        </div>
                    </div>
                    {/* END PRINTABLE AREA */}

                    <div className="w-full flex gap-2 no-print">
                        <button 
                            onClick={() => window.print()}
                            className="flex-1 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-black uppercase tracking-widest text-xs transition-all shadow-sm active:scale-95"
                            title="Print or Save as PDF"
                        >
                            Print / PDF
                        </button>
                        <button 
                            onClick={() => {
                                setShowReceiptModal(false);
                                setReceiptData(null);
                            }}
                            className="flex-[1.5] py-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black uppercase tracking-widest text-xs transition-all shadow-md active:scale-95"
                        >
                            Done / Close
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* --- ORDER DETAIL MODAL (KITCHEN VIEW / HISTORY VIEW) --- */}
        {viewingOrder && (
            <div className="fixed inset-0 z-[110] bg-slate-900/60 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setViewingOrder(null)}>
                <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <h3 className="text-xl font-black text-slate-800 flex items-center gap-2 mb-1">
                                {viewingOrder.orderId}
                                <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${viewingOrder.orderType === 'dine-in' ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700'}`}>
                                    {viewingOrder.orderType === 'dine-in' ? `Table ${viewingOrder.tableNumber || '?'}` : viewingOrder.platform}
                                </span>
                            </h3>
                            <p className="text-sm font-bold text-slate-500">{viewingOrder.customerName}</p>
                        </div>
                        <button onClick={() => setViewingOrder(null)} className="text-slate-400 hover:text-slate-600 bg-slate-100 p-2 rounded-full transition-colors"><X size={20}/></button>
                    </div>

                    <div className="overflow-y-auto custom-scrollbar pr-2 space-y-6 mb-6">
                        {/* Timestamps */}
                        <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs text-slate-600 font-medium space-y-1.5">
                            <p><span className="font-bold text-slate-800">Source:</span> <span className="capitalize">{viewingOrder.channelSource || 'Manual Entry'}</span></p>
                            <p><span className="font-bold text-slate-800">Created:</span> {new Date(viewingOrder.timestamp).toLocaleString()}</p>
                            <p><span className="font-bold text-slate-800">Status:</span> <span className="uppercase text-blue-600 font-black">{viewingOrder.status}</span></p>
                        </div>

                        {/* Items */}
                        <div>
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 border-b border-slate-100 pb-1">Items</p>
                            <ul className="space-y-2">
                                {viewingOrder.items.map((item, i) => (
                                    <li key={i} className="flex justify-between items-start text-sm">
                                        <span className="font-bold text-slate-800"><span className="text-slate-400 mr-2">{item.qty}x</span> {item.name}</span>
                                        <span className="font-black text-slate-600">{formatPHP(item.basePrice * item.qty)}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>

                        {/* Packaging */}
                        {viewingOrder.packaging && viewingOrder.packaging.length > 0 && (
                            <div>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 border-b border-slate-100 pb-1">Packaging</p>
                                <ul className="space-y-2">
                                    {viewingOrder.packaging.map((pkg, i) => (
                                        <li key={i} className="flex justify-between items-start text-sm text-indigo-700">
                                            <span className="font-bold"><span className="text-indigo-400 mr-2">{pkg.qty}x</span> {pkg.name}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Notes */}
                        {viewingOrder.note && (
                            <div>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 border-b border-slate-100 pb-1">Order Notes</p>
                                <p className="text-sm font-bold text-orange-700 bg-orange-50 p-3 rounded-xl">{viewingOrder.note}</p>
                            </div>
                        )}
                    </div>

                    <div className="mt-auto pt-4 border-t border-slate-100 flex justify-between items-center">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Total Revenue</span>
                        <span className="text-2xl font-black text-green-600">{formatPHP(viewingOrder.totalRevenue)}</span>
                    </div>
                </div>
            </div>
        )}

    </div>
  );
};

export default OrderManagement;