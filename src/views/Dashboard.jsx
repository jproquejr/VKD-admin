import React, { useMemo, useState, useEffect } from 'react';
import { Flame, AlertTriangle, Zap, ShoppingCart, TrendingUp, TrendingDown, DollarSign, ChefHat, Package, CheckSquare, Clock, Ban, X, Check, Sparkles, Trash2, CalendarDays, PieChart, Banknote, BrainCircuit, Loader2, Info, ChevronUp, ChevronDown, SkipForward, Timer } from 'lucide-react';
import { doc, updateDoc, addDoc, collection, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { useInventory } from '../context/InventoryContext';
import { formatPHP, cleanPayload } from '../utils/formatters';
// Note: Ensure @google/generative-ai is installed in your project
import { GoogleGenerativeAI } from "@google/generative-ai";

const Dashboard = ({ setView, setProcurementPrefill, setRecipeSearchPrefill, setPreparedMealsStockPrefill }) => {
  const { ingredients = [], logs = [], finishedGoods = [], recipes = [], comboMeals = [], finances } = useInventory();

  // Modal States
  const [showLowStockModal, setShowLowStockModal] = useState(false);
  const [selectedLow, setSelectedLow] = useState([]); 

  const [showOutStockModal, setShowOutStockModal] = useState(false);
  const [selectedOos, setSelectedOos] = useState([]); 
  
  const [showLowMarginModal, setShowLowMarginModal] = useState(false);
  const [showLast7DaysModal, setShowLast7DaysModal] = useState(false);
  const [showExpiringModal, setShowExpiringModal] = useState(false); // NEW: Spoilage Modal

  // Top Products & Quick Sell Modal States
  const [topProductsTab, setTopProductsTab] = useState('Meals'); 
  const [showQuickSellModal, setShowQuickSellModal] = useState(false);
  const [quickCart, setQuickCart] = useState([]);
  const [quickAddItem, setQuickAddItem] = useState('');

  // Inventory Value Tab State
  const [inventoryValueTab, setInventoryValueTab] = useState('Raw Stocks'); // 'Raw Stocks' | 'Prepared Meals'

  // --- GEMINI AI STATE ---
  const [showGeminiModal, setShowGeminiModal] = useState(false);
  const [geminiAnalysis, setGeminiAnalysis] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // --- UPGRADED: OPERATIONS CHECKLIST USER STATUS PERSISTENCE ---
  const [userTaskStatuses, setUserTaskStatuses] = useState(() => {
    const today = new Date().toISOString().split('T')[0];
    const saved = localStorage.getItem(`vince_checklist_state_${today}`);
    return saved ? JSON.parse(saved) : {};
  });

  useEffect(() => {
    const today = new Date().toISOString().split('T')[0];
    localStorage.setItem(`vince_checklist_state_${today}`, JSON.stringify(userTaskStatuses));
  }, [userTaskStatuses]);

  const updateTaskStatus = (taskId, status) => {
    setUserTaskStatuses(prev => ({
        ...prev,
        [taskId]: prev[taskId] === status ? null : status
    }));
  };

  const packagingItems = useMemo(() => (ingredients || []).filter(i => i?.category === 'Packaging'), [ingredients]);

  // --- TIME HELPERS & EXPIRY PARSING ---
  const getStartOfDay = () => new Date().setHours(0,0,0,0);
  const getStartOfWeek = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff)).setHours(0,0,0,0);
  };

  const parseExpiryDate = (dateStr) => {
      if (!dateStr) return null;
      const parsed = new Date(dateStr).getTime();
      return isNaN(parsed) ? null : parsed;
  };
  
  // Extract Thresholds from Global Settings
  const mealExpiryThreshold = Number(finances?.mealExpiryThreshold) !== undefined && !isNaN(Number(finances?.mealExpiryThreshold)) ? Number(finances?.mealExpiryThreshold) : 1;
  const supplyExpiryThreshold = Number(finances?.supplyExpiryThreshold) !== undefined && !isNaN(Number(finances?.supplyExpiryThreshold)) ? Number(finances?.supplyExpiryThreshold) : 5;

  const calculateRecipeCost = (recipeIngredients) => {
    if (!recipeIngredients || !Array.isArray(recipeIngredients)) return 0;
    return recipeIngredients.reduce((total, req) => {
      const ing = (ingredients || []).find(i => i.id === req.ingredientId);
      return total + (ing ? ((Number(req.amount) || 0) * (Number(ing.unitCost) || 0)) : 0);
    }, 0);
  };

  // Ultra-safe combo calculation to prevent crashes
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

  // ============================================================================
  // 1. 🔥 TODAY'S REALITY & LAST 7 DAYS
  // ============================================================================
  const todaysReality = useMemo(() => {
    const todayLogs = (logs || []).filter(log => log.createdAt >= getStartOfDay());
    let revenue = 0;
    let cogs = 0;
    let wasteCost = 0;

    todayLogs.forEach(l => {
      if (l.type === 'sold' || l.type === 'combo-sold') {
        revenue += (Number(l.revenueValue) || 0);
        cogs += (Number(l.cogsValue) || 0);
      }
      if (l.type && l.type.startsWith('waste')) {
        const isMeal = l.type === 'waste-meal';
        if (isMeal) {
          const fg = (finishedGoods || []).find(f => f.name === l.itemName);
          if (fg && fg.unitCost) wasteCost += (Number(fg.unitCost) * (Number(l.quantity) || 0));
        } else {
          const ing = (ingredients || []).find(i => i.name === l.itemName);
          if (ing && ing.unitCost) wasteCost += (Number(ing.unitCost) * (Number(l.quantity) || 0));
        }
      }
    });

    const grossProfit = revenue - cogs;
    const netProfit = grossProfit - wasteCost;

    return { revenue, cogs, wasteCost, grossProfit, netProfit };
  }, [logs, finishedGoods, ingredients]);

  const last7DaysMetrics = useMemo(() => {
    const metrics = [];
    for (let i = 0; i <= 6; i++) {
      const targetDate = new Date();
      targetDate.setHours(0,0,0,0);
      targetDate.setDate(targetDate.getDate() - i);
      const nextDate = new Date(targetDate);
      nextDate.setDate(targetDate.getDate() + 1);

      const dayLogs = (logs || []).filter(l => l.createdAt >= targetDate.getTime() && l.createdAt < nextDate.getTime());
      
      let revenue = 0;
      let cogs = 0;
      let wasteCost = 0;

      dayLogs.forEach(l => {
        if (l.type === 'sold' || l.type === 'combo-sold') {
          revenue += (Number(l.revenueValue) || 0);
          cogs += (Number(l.cogsValue) || 0);
        }
        if (l.type && l.type.startsWith('waste')) {
          if (l.type === 'waste-meal') {
            const fg = (finishedGoods || []).find(f => f.name === l.itemName);
            if (fg && fg.unitCost) wasteCost += (Number(fg.unitCost) * (Number(l.quantity) || 0));
          } else {
            const ing = (ingredients || []).find(i => i.name === l.itemName);
            if (ing && ing.unitCost) wasteCost += (Number(ing.unitCost) * (Number(l.quantity) || 0));
          }
        }
      });

      metrics.push({
        date: targetDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
        revenue,
        cogs,
        wasteCost,
        netProfit: revenue - cogs - wasteCost
      });
    }
    return metrics; // Ordered Today down to 7 days ago
  }, [logs, finishedGoods, ingredients]);

  // ============================================================================
  // 2. ⚠️ WHAT NEEDS ATTENTION 
  // ============================================================================
  const lowStockItemsList = useMemo(() => (ingredients || []).filter(i => (Number(i.stock) || 0) <= (Number(i.minLevel) || 0) && (Number(i.stock) || 0) > 0), [ingredients]);
  const outOfStockItemsList = useMemo(() => (ingredients || []).filter(i => (Number(i.stock) || 0) <= 0), [ingredients]);
  
  const targetMargin = Number(finances?.marginThreshold) || 50;

  const lowMarginItemsList = useMemo(() => {
    return (recipes || []).map(r => {
      const cogs = calculateRecipeCost(r.ingredients) / (Number(r.servings) || 1);
      const sellPrice = Number(r.sellingPrice) || 0;
      const margin = sellPrice > 0 ? ((sellPrice - cogs) / sellPrice) * 100 : 0;
      return { ...r, cogs, margin };
    }).filter(r => r.margin < targetMargin); 
  }, [recipes, ingredients, targetMargin]);

  // --- NEW: EXPIRING SOON DYNAMIC LISTS ---
  const expiringMealsList = useMemo(() => {
      const now = getStartOfDay();
      return (finishedGoods || []).filter(fg => {
          if ((Number(fg.stock) || 0) <= 0 || !fg.expiryDate) return false;
          const expiryTime = parseExpiryDate(fg.expiryDate);
          if (!expiryTime) return false;
          const daysLeft = Math.ceil((expiryTime - now) / (1000 * 3600 * 24));
          return daysLeft <= mealExpiryThreshold;
      }).map(fg => {
          const daysLeft = Math.ceil((parseExpiryDate(fg.expiryDate) - now) / (1000 * 3600 * 24));
          return { ...fg, daysLeft, isExpired: daysLeft < 0 };
      });
  }, [finishedGoods, mealExpiryThreshold]);

  const expiringSuppliesList = useMemo(() => {
      const now = getStartOfDay();
      return (ingredients || []).filter(ing => {
          if ((Number(ing.stock) || 0) <= 0 || !ing.expiryDate) return false;
          const expiryTime = parseExpiryDate(ing.expiryDate);
          if (!expiryTime) return false;
          const daysLeft = Math.ceil((expiryTime - now) / (1000 * 3600 * 24));
          return daysLeft <= supplyExpiryThreshold;
      }).map(ing => {
          const daysLeft = Math.ceil((parseExpiryDate(ing.expiryDate) - now) / (1000 * 3600 * 24));
          return { ...ing, daysLeft, isExpired: daysLeft < 0 };
      });
  }, [ingredients, supplyExpiryThreshold]);

  const totalExpiringCount = expiringMealsList.length + expiringSuppliesList.length;

  const attentionSummary = useMemo(() => {
    return [
      { title: "Running Low", count: lowStockItemsList.length, icon: AlertTriangle, bg: 'bg-orange-100', color: 'text-orange-600', actionText: 'View Items', action: () => {
          setSelectedLow(lowStockItemsList.map(i => i.id)); 
          setShowLowStockModal(true); 
      }},
      { title: "Out of Stock", count: outOfStockItemsList.length, icon: Ban, bg: 'bg-red-100', color: 'text-red-600', actionText: 'View Items', action: () => {
          setSelectedOos(outOfStockItemsList.map(i => i.id)); 
          setShowOutStockModal(true);
      }},
      { title: "Expiring Soon", count: totalExpiringCount, icon: Clock, bg: 'bg-amber-100', color: 'text-amber-600', actionText: 'View Expiring', action: () => {
          setShowExpiringModal(true);
      }},
      { title: "Low Margin", count: lowMarginItemsList.length, icon: TrendingDown, bg: 'bg-purple-100', color: 'text-purple-600', actionText: 'View Meals', action: () => setShowLowMarginModal(true) }
    ];
  }, [lowStockItemsList, outOfStockItemsList, totalExpiringCount, lowMarginItemsList, setView]);


  // ============================================================================
  // 🛒 TOP AVAILABLE PRODUCTS
  // ============================================================================
  const topMeals = useMemo(() => {
    return (finishedGoods || []).filter(fg => (Number(fg.stock) || 0) > 0).sort((a, b) => Number(b.stock) - Number(a.stock)).slice(0, 5);
  }, [finishedGoods]);

  const topCombos = useMemo(() => {
    return (comboMeals || []).map(c => ({ ...c, maxAvail: getComboMaxCombinations(c) }))
                     .filter(c => c.maxAvail > 0)
                     .sort((a, b) => b.maxAvail - a.maxAvail)
                     .slice(0, 5);
  }, [comboMeals, finishedGoods, ingredients]);

  // ============================================================================
  // ✨ UPGRADED: OPERATIONS CHECKLIST DATA GENERATOR
  // ============================================================================
  const operationsChecklistData = useMemo(() => {
    const todayLogs = (logs || []).filter(l => l.createdAt >= getStartOfDay());
    const hasProcurement = todayLogs.some(l => l.type === 'procurement');
    const hasProduction = todayLogs.some(l => l.type === 'production-recipe' || l.type === 'production');
    const hasManualUsage = todayLogs.some(l => l.type === 'manual-usage');

    const rawTasks = [
        // Opening Tasks
        { category: 'Opening Tasks', id: 'op1', label: 'Check low stock items', systemComplete: lowStockItemsList.length === 0, context: lowStockItemsList.length > 0 ? `${lowStockItemsList.length} items below minimum levels.` : 'Inventory is healthy.', priority: lowStockItemsList.length > 0 ? 'high' : 'low', action: () => { setSelectedLow(lowStockItemsList.map(i => i.id)); setShowLowStockModal(true); } },
        { category: 'Opening Tasks', id: 'op2', label: 'Review expiring stocks', systemComplete: totalExpiringCount === 0, context: totalExpiringCount > 0 ? `${totalExpiringCount} items expiring soon or expired.` : 'No spoilage risk detected.', priority: totalExpiringCount > 0 ? 'high' : 'low', action: () => { setShowExpiringModal(true); } },
        { category: 'Opening Tasks', id: 'op3', label: 'Record new deliveries', systemComplete: hasProcurement, context: hasProcurement ? 'Deliveries logged for today.' : 'Log stock received from suppliers today.', priority: 'medium', action: () => setView('procurement') },

        // Production Tasks
        { category: 'Production Tasks', id: 'pt1', label: 'Cook suggested batches', systemComplete: hasProduction, context: 'Check yield planner for recipes ready to produce.', priority: 'medium', action: () => setView('production') },
        { category: 'Production Tasks', id: 'pt2', label: 'Prepare top-selling meals', systemComplete: hasProduction || topMeals.length > 5, context: 'Ensure your most popular items are in stock.', priority: topMeals.length < 3 ? 'high' : 'medium', action: () => setView('production') },
        { category: 'Production Tasks', id: 'pt3', label: 'Log manual ingredient usage', systemComplete: hasManualUsage, context: 'Account for staff meals or misc. usage.', priority: 'low', action: () => setView('production') },

        // Sales Readiness
        { category: 'Sales Readiness', id: 'sr1', label: 'Ensure items are "Ready to Sell"', systemComplete: topMeals.length > 0, context: topMeals.length === 0 ? 'Selling shelf is empty!' : 'Shelves are stocked.', priority: topMeals.length === 0 ? 'high' : 'low', action: () => setView('prepared-meals') },
        { category: 'Sales Readiness', id: 'sr2', label: 'Check packaging availability', systemComplete: packagingItems.length > 0 && !packagingItems.some(p => lowStockItemsList.find(l => l.id === p.id)), context: 'Low packaging may delay orders.', priority: 'medium', action: () => setView('inventory') },
        { category: 'Sales Readiness', id: 'sr3', label: 'Review top available products', systemComplete: topMeals.length > 0 || topCombos.length > 0, context: 'Identify what to upsell based on stock levels.', priority: 'low', action: () => document.getElementById('top-available-products')?.scrollIntoView({ behavior: 'smooth' }) },

        // Risk / Attention
        { category: 'Risk / Attention', id: 'rk1', label: 'Resolve out-of-stock items', systemComplete: outOfStockItemsList.length === 0, context: outOfStockItemsList.length > 0 ? `${outOfStockItemsList.length} critical items missing.` : 'All items are currently in stock.', priority: outOfStockItemsList.length > 0 ? 'high' : 'low', action: () => { setSelectedOos(outOfStockItemsList.map(i => i.id)); setShowOutStockModal(true); } },
        { category: 'Risk / Attention', id: 'rk2', label: 'Address low margin meals', systemComplete: lowMarginItemsList.length === 0, context: lowMarginItemsList.length > 0 ? `${lowMarginItemsList.length} recipes below profit target.` : 'Margins are within target.', priority: 'medium', action: () => setShowLowMarginModal(true) },

        // End-of-Day Close
        { category: 'End-of-Day Close', id: 'ed1', label: 'Review today\'s profit', systemComplete: false, context: 'Analyze today\'s leakage and gross profit.', priority: 'medium', action: () => setShowLast7DaysModal(true) },
        { category: 'End-of-Day Close', id: 'ed2', label: 'Confirm all sales recorded', systemComplete: todaysReality.revenue > 0, context: 'Verify revenue against physical cash/GCash.', priority: 'high', action: () => setShowQuickSellModal(true) }
    ];

    // Compute Derived Status
    const tasksWithStatus = rawTasks.map(task => {
        const uStatus = userTaskStatuses[task.id] || null;
        const isDone = task.systemComplete || uStatus === 'done';
        const displayStatus = isDone ? 'DONE' : uStatus === 'skipped' ? 'SKIPPED' : uStatus === 'later' ? 'LATER' : 'PENDING';
        return { ...task, userStatus: uStatus, isDone, displayStatus };
    });

    // Today's Focus Section (Top 2 High Priority Incomplete)
    const focusTasks = tasksWithStatus
        .filter(t => !t.isDone && t.priority === 'high' && t.userStatus !== 'skipped')
        .slice(0, 2);

    const grouped = tasksWithStatus.reduce((acc, task) => {
        if (!acc[task.category]) acc[task.category] = [];
        acc[task.category].push(task);
        return acc;
    }, {});

    // Sort within groups: High > Medium > Low
    Object.keys(grouped).forEach(cat => {
        grouped[cat].sort((a, b) => {
            const pMap = { high: 0, medium: 1, low: 2 };
            return pMap[a.priority] - pMap[b.priority];
        });
    });

    return { 
        groups: grouped, 
        total: tasksWithStatus.length, 
        completed: tasksWithStatus.filter(t => t.isDone).length,
        focus: focusTasks
    };
  }, [lowStockItemsList, outOfStockItemsList, lowMarginItemsList, totalExpiringCount, topMeals, topCombos, packagingItems, logs, todaysReality, setView, userTaskStatuses]);


  // ============================================================================
  // 3. ✨ LOCAL AI INSIGHTS GENERATOR
  // ============================================================================
  const aiInsights = useMemo(() => {
    const weekLogs = (logs || []).filter(l => l.createdAt >= getStartOfWeek());
    const generated = [];

    const salesVolume = {};
    let totalWeekRevenue = 0;
    weekLogs.forEach(l => {
        if (l.type === 'sold' || l.type === 'combo-sold') {
            salesVolume[l.itemName] = (salesVolume[l.itemName] || 0) + (Number(l.quantity) || 1);
            totalWeekRevenue += (Number(l.revenueValue) || 0);
        }
    });
    const topSeller = Object.entries(salesVolume).sort((a,b) => b[1] - a[1])[0];
    
    if (topSeller) {
        generated.push({
            type: 'positive',
            text: `**${topSeller[0]}** is driving high sales volume this week (${topSeller[1]} units). Consider running a combo promotion around this item to increase average order value.`
        });
    } else {
        generated.push({
            type: 'neutral',
            text: `Sales data is quiet this week. Consider reviewing your pricing or running a limited-time promotion to stimulate activity.`
        });
    }

    let totalWasteValue = 0;
    const wasteItems = {};
    weekLogs.filter(l => l.type && l.type.startsWith('waste')).forEach(l => {
        wasteItems[l.itemName] = (wasteItems[l.itemName] || 0) + (Number(l.quantity) || 1);
        totalWasteValue += 1; 
    });
    const topWasted = Object.entries(wasteItems).sort((a,b) => b[1] - a[1])[0];

    if (topWasted) {
        generated.push({
            type: 'warning',
            text: `You are consistently losing value on **${topWasted[0]}** (${topWasted[1]} units wasted recently). I recommend adjusting your batch production sizes down by 15% to tighten leakage.`
        });
    } else if (totalWeekRevenue > 0) {
        generated.push({
            type: 'positive',
            text: `Your kitchen is operating efficiently! Zero critical waste logged recently while maintaining active sales.`
        });
    }

    if (lowMarginItemsList.length > 2) {
        generated.push({
            type: 'critical',
            text: `Warning: **${lowMarginItemsList.length} recipes** are currently yielding below your ${targetMargin}% margin target. Ingredient costs may have spiked—please review the 'Low Margin' list.`
        });
    } else if (lowStockItemsList.length > 3) {
         generated.push({
            type: 'warning',
            text: `Procurement bottleneck detected. You have several items running critically low which may halt production tomorrow.`
        });
    } else {
        generated.push({
            type: 'neutral',
            text: `Your overall inventory health and profit margins are currently stable and within expected parameters.`
        });
    }

    return generated;
  }, [logs, lowMarginItemsList.length, lowStockItemsList.length, targetMargin]);

  // ============================================================================
  // 4. --- 🤖 GEMINI AI DEEP ANALYSIS ---
  // ============================================================================
  const runGeminiAnalysis = async () => {
    const apiKey = import.meta.env.VITE_GEMINI_API_KEY;
    if (!apiKey) {
      setGeminiAnalysis("API Key Error: VITE_GEMINI_API_KEY is not defined in your environment. Please check your .env file.");
      setShowGeminiModal(true);
      return;
    }

    setIsAnalyzing(true);
    setShowGeminiModal(true);
    setGeminiAnalysis('');

    try {
      // Configuration
      const genAI = new GoogleGenerativeAI(apiKey); 
      const model = genAI.getGenerativeModel({ model: "gemini-3-flash-preview" }); 

      // Compile Data Snapshot for context
      const context = {
        todaysMetrics: todaysReality,
        lowStock: lowStockItemsList.map(i => `${i.name} (${i.stock} ${i.unit} left)`),
        outOfStock: outOfStockItemsList.map(i => i.name),
        lowMarginRecipes: lowMarginItemsList.map(r => `${r.name} (${r.margin.toFixed(1)}% margin)`),
        topAvailable: topMeals.map(m => `${m.name} (${m.stock} portions)`)
      };

      const prompt = `As a Kitchen Business Analyst for "Vince Kitchen Delights", provide a professional strategic business report based on this data:
      ${JSON.stringify(context, null, 2)}
      
      Formatting Instructions:
      - USE PLAIN TEXT ONLY. 
      - DO NOT use markdown characters such as asterisks (**) or hashtags (#).
      - Use a clear report title and standard business section headers.
      - DO NOT include email-style headers such as "To:", "From:", "Date:", or "Subject:".
      - Start directly with the analysis content.

      Focus on:
      1. Immediate risks in procurement or spoilage.
      2. Suggestions for today's menu to optimize inventory.
      3. Profitability advice.
      Keep the tone professional and the advice actionable. Use bullet points. The business is an SMB Kitchennette, use basic business language and avoid overcomplicationg the advise.`;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      setGeminiAnalysis(response.text());
    } catch (error) {
      console.error("Gemini Error:", error);
      setGeminiAnalysis(`Error: ${error.message || "Failed to connect to Gemini. Check your internet or API key permissions."}`);
    } finally {
      setIsAnalyzing(false);
    }
  };


  // ============================================================================
  // 6. 📦 INVENTORY VALUE CALCULATIONS (PIE CHART)
  // ============================================================================
  const inventoryValueData = useMemo(() => {
    let totalValue = 0;
    const categoryTotals = {};

    if (inventoryValueTab === 'Raw Stocks') {
        (ingredients || []).forEach(item => {
            const val = (Number(item.stock) || 0) * (Number(item.unitCost) || 0);
            if (val > 0) {
                totalValue += val;
                const cat = item.category || 'Uncategorized';
                categoryTotals[cat] = (categoryTotals[cat] || 0) + val;
            }
        });
    } else {
        (finishedGoods || []).forEach(item => {
            const recipe = (recipes || []).find(r => r.id === item.recipeId);
            const defaultCost = recipe ? (calculateRecipeCost(recipe.ingredients) / (Number(recipe.servings) || 1)) : 0;
            const unitCost = item.unitCost !== undefined ? Number(item.unitCost) : defaultCost;
            const val = (Number(item.stock) || 0) * unitCost;
            if (val > 0) {
                totalValue += val;
                const cat = item.category || 'Uncategorized';
                categoryTotals[cat] = (categoryTotals[cat] || 0) + val;
            }
        });
    }

    const colors = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#06b6d4', '#f97316', '#64748b'];
    const breakdown = Object.entries(categoryTotals)
      .filter(([_, val]) => val > 0)
      .sort((a,b) => b[1] - a[1])
      .map(([cat, val], idx) => ({
          category: cat,
          value: val,
          percentage: totalValue > 0 ? (val / totalValue) * 100 : 0,
          color: colors[idx % colors.length]
      }));

    let currentAngle = 0;
    const gradientStops = breakdown.map(item => {
       const start = currentAngle;
       currentAngle += item.percentage;
       return `${item.color} ${start}% ${currentAngle}%`;
    }).join(', ');

    return { 
        totalValue, 
        breakdown, 
        gradientStops: gradientStops || '#e2e8f0 0% 100%' 
    };
  }, [ingredients, finishedGoods, recipes, inventoryValueTab]);

  // --- ACTIONS ---
  const handleBuyLow = () => {
    const itemsToBuy = lowStockItemsList.filter(i => selectedLow.includes(i.id));
    if (itemsToBuy.length > 0) {
        setProcurementPrefill(itemsToBuy); 
        setView('procurement');
    }
    setShowLowStockModal(false);
  };

  const handleBuyOos = () => {
    const itemsToBuy = outOfStockItemsList.filter(i => selectedOos.includes(i.id));
    if (itemsToBuy.length > 0) {
        setProcurementPrefill(itemsToBuy); 
        setView('procurement');
    }
    setShowOutStockModal(false);
  };

  // --- QUICK SELL POS LOGIC ---
  const openQuickSell = (clickedItem, type) => {
    if (!clickedItem) return;

    let basePrice = 0;
    if (type === 'individual') {
        const recipe = (recipes || []).find(r => r.id === clickedItem.recipeId);
        basePrice = Number(recipe?.sellingPrice) || 0;
    } else {
        basePrice = Number(clickedItem.sellingPrice) || 0;
    }
    
    const cartItem = {
        cartId: Date.now() + Math.random(),
        id: clickedItem.id,
        name: clickedItem.name || 'Unknown Item',
        type: type, 
        qty: 1,
        basePrice: basePrice,
        packaging: [],
        originalItem: clickedItem
    };

    setQuickCart([cartItem]);
    setShowQuickSellModal(true);
  };

  const addExtraItemToCart = () => {
    if (!quickAddItem) return;
    
    const [type, id] = quickAddItem.split('|');
    let item, basePrice = 0;

    if (type === 'individual') {
        item = (finishedGoods || []).find(i => i.id === id);
        if(!item || (Number(item.stock) || 0) <= 0) return;
        
        // EXPIRY LOCK
        const expiryTime = parseExpiryDate(item.expiryDate);
        const daysLeft = expiryTime ? Math.ceil((expiryTime - getStartOfDay()) / (1000 * 3600 * 24)) : Infinity;
        if (daysLeft < 0) {
           alert("Cannot add an expired item to the cart.");
           return;
        }
        
        const recipe = (recipes || []).find(r => r.id === item.recipeId);
        basePrice = Number(recipe?.sellingPrice) || 0;
    } else {
        item = (comboMeals || []).find(c => c.id === id);
        if(!item || getComboMaxCombinations(item) <= 0) return;
        basePrice = Number(item.sellingPrice) || 0;
    }

    const cartItem = {
        cartId: Date.now() + Math.random(),
        id: item.id,
        name: item.name || 'Unknown Item',
        type: type, 
        qty: 1,
        basePrice: basePrice,
        packaging: [],
        originalItem: item
    };

    setQuickCart([...quickCart, cartItem]);
    setQuickAddItem(''); 
  };

  const updateCartQty = (cartId, newQty) => {
      const val = parseInt(newQty);
      if (isNaN(val) || val < 1) return;
      setQuickCart(quickCart.map(item => item.cartId === cartId ? { ...item, qty: val } : item));
  };

  const addPackagingToCartItem = (cartId, pkgId) => {
      if(!pkgId) return;
      setQuickCart(quickCart.map(item => {
          if (item.cartId === cartId) {
              return { ...item, packaging: [...item.packaging, pkgId] };
          }
          return item;
      }));
  };

  const removePackagingFromCartItem = (cartId, pkgIndex) => {
      setQuickCart(quickCart.map(item => {
          if (item.cartId === cartId) {
              const newPkg = [...item.packaging];
              newPkg.splice(pkgIndex, 1);
              return { ...item, packaging: newPkg };
          }
          return item;
      }));
  };

  const quickCartTotal = quickCart.reduce((sum, item) => sum + ((Number(item.basePrice) || 0) * (Number(item.qty) || 1)), 0);

  const executeQuickCheckout = async () => {
    if (quickCart.length === 0) return;

    let totalRevenue = 0;
    let totalCogs = 0;
    let allPkgDeductions = {}; 
    let allFinishedGoodsDeductions = {}; 
    let allRawIngredientsDeductions = {}; 
    let receiptLogNotes = [];
    let pkgLogNotes = [];

    for (const order of quickCart) {
        const orderTotal = (Number(order.basePrice) || 0) * order.qty;
        totalRevenue += orderTotal;
        receiptLogNotes.push(`${order.qty}x ${order.name}`);

        for (const pid of order.packaging) {
            allPkgDeductions[pid] = (allPkgDeductions[pid] || 0) + order.qty;
        }

        if (order.type === 'individual') {
            const fgItem = (finishedGoods || []).find(i => i.id === order.id);
            if (!fgItem) continue;
            
            allFinishedGoodsDeductions[fgItem.id] = (allFinishedGoodsDeductions[fgItem.id] || 0) + order.qty;
            
            const recipe = (recipes || []).find(r => r.id === fgItem.recipeId);
            const defaultCost = recipe ? (calculateRecipeCost(recipe.ingredients) / (Number(recipe.servings) || 1)) : 0;
            const costPerServing = fgItem.unitCost !== undefined ? Number(fgItem.unitCost) : defaultCost;
            totalCogs += (costPerServing * order.qty);

        } else if (order.type === 'combo') {
            const combo = (comboMeals || []).find(c => c.id === order.id);
            if (!combo) continue;

            for (const cItem of (combo.items || [])) {
                const requiredQty = (Number(cItem.quantity) || 1) * order.qty;
                if (cItem.type === 'recipe') {
                    const fgItem = (finishedGoods || []).find(fg => fg.recipeId === cItem.itemId);
                    if (fgItem) {
                        allFinishedGoodsDeductions[fgItem.id] = (allFinishedGoodsDeductions[fgItem.id] || 0) + requiredQty;
                        const recipe = (recipes || []).find(r => r.id === cItem.itemId);
                        const defaultCost = recipe ? (calculateRecipeCost(recipe.ingredients) / (Number(recipe.servings) || 1)) : 0;
                        const costPerServing = fgItem.unitCost !== undefined ? Number(fgItem.unitCost) : defaultCost;
                        totalCogs += (costPerServing * requiredQty);
                    }
                } else {
                    const rawItem = (ingredients || []).find(i => i.id === cItem.itemId);
                    if (rawItem) {
                        allRawIngredientsDeductions[rawItem.id] = (allRawIngredientsDeductions[rawItem.id] || 0) + requiredQty;
                        totalCogs += ((Number(rawItem.unitCost) || 0) * requiredQty);
                    }
                }
            }
        }
    }

    for (const [pid, qty] of Object.entries(allPkgDeductions)) {
        const pItem = (ingredients || []).find(i => i.id === pid);
        if (pItem) {
            totalCogs += ((Number(pItem.unitCost) || 0) * qty);
            pkgLogNotes.push(`${qty}x ${pItem.name}`);
        }
    }

    try {
        for (const [fgId, deductQty] of Object.entries(allFinishedGoodsDeductions)) {
            const fgItem = (finishedGoods || []).find(i => i.id === fgId);
            if (fgItem) {
                await updateDoc(doc(db, 'finishedGoods', fgId), cleanPayload({ stock: Math.max(0, (Number(fgItem.stock) || 0) - deductQty) }));
            }
        }
        for (const [rawId, deductQty] of Object.entries(allRawIngredientsDeductions)) {
            const rawItem = (ingredients || []).find(i => i.id === rawId);
            if (rawItem) {
                await updateDoc(doc(db, 'ingredients', rawId), cleanPayload({ stock: Math.max(0, (Number(rawItem.stock) || 0) - deductQty) }));
            }
        }
        for (const [pid, deductQty] of Object.entries(allPkgDeductions)) {
            const pItem = (ingredients || []).find(i => i.id === pid);
            if (pItem) {
                await updateDoc(doc(db, 'ingredients', pid), cleanPayload({ stock: Math.max(0, (Number(pItem.stock) || 0) - deductQty) }));
            }
        }

        await setDoc(doc(db, 'settings', 'finances'), cleanPayload({
            revenue: (Number(finances?.revenue) || 0) + totalRevenue,
            cogs: (Number(finances?.cogs) || 0) + totalCogs,
            wasteCost: Number(finances?.wasteCost) || 0
        }), { merge: true });

        let finalLogNote = `Quick POS: ${receiptLogNotes.join(', ')}`;
        if (pkgLogNotes.length > 0) finalLogNote += ` | Prep: ${pkgLogNotes.join(', ')}`;

        await addDoc(collection(db, 'logs'), cleanPayload({
            createdAt: Date.now(),
            timestamp: new Date().toLocaleString(),
            itemName: 'Mixed Order / Receipt',
            type: 'sold',
            quantity: quickCart.length,
            unit: 'items',
            revenueValue: totalRevenue,
            cogsValue: totalCogs,
            note: finalLogNote
        }));

        setQuickCart([]);
        setShowQuickSellModal(false);
        alert("Sale successful!");
    } catch (error) {
        console.error("Error processing quick checkout:", error);
    }
  };


  return (
    <>
      <div className="space-y-6 pb-12 max-w-7xl mx-auto">
        
        {/* =======================================================================
            SECTION 1: TODAY'S REALITY
        ======================================================================== */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 relative overflow-hidden">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 relative z-10">
              <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-orange-500 rounded-xl flex items-center justify-center shadow-lg shrink-0">
                      <Flame className="text-white" size={20} />
                  </div>
                  <div>
                      <h2 className="text-xl sm:text-2xl font-black text-slate-800 leading-tight">Today's Reality</h2>
                      <p className="text-xs text-slate-500 uppercase tracking-widest font-bold mt-0.5">Real-time Financial Snapshot</p>
                  </div>
              </div>
              <button 
                  onClick={() => setShowLast7DaysModal(true)}
                  className="flex items-center justify-center gap-2 bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-colors shadow-sm"
              >
                  <CalendarDays size={14} /> Last 7 Days
              </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
              <div className="bg-white rounded-2xl p-5 flex flex-col justify-center shadow-sm border border-slate-200 border-t-4 border-t-blue-500">
                  <p className="text-[10px] text-blue-600 font-black uppercase tracking-widest mb-2">Gross Revenue</p>
                  <p className="text-xl sm:text-3xl font-black text-slate-900 truncate">{formatPHP(todaysReality.revenue)}</p>
              </div>
              <div className="bg-white rounded-2xl p-5 flex flex-col justify-center shadow-sm border border-slate-200 border-t-4 border-t-amber-500">
                  <p className="text-[10px] text-amber-600 font-black uppercase tracking-widest mb-2">Cost of Goods</p>
                  <p className="text-xl sm:text-3xl font-black text-slate-900 truncate">{formatPHP(todaysReality.cogs)}</p>
              </div>
              <div className="bg-white rounded-2xl p-5 flex flex-col justify-center shadow-sm border border-slate-200 border-t-4 border-t-red-600">
                  <p className="text-[10px] text-red-600 font-black uppercase tracking-widest mb-2">Waste Leakage</p>
                  <p className="text-xl sm:text-3xl font-black text-slate-900 truncate">{formatPHP(todaysReality.wasteCost)}</p>
              </div>
              <div className="bg-white rounded-2xl p-5 flex flex-col justify-center shadow-sm border border-slate-200 border-t-4 border-t-emerald-700">
                  <p className="text-[10px] text-emerald-700 font-black uppercase tracking-widest mb-2">Net Profit Today</p>
                  <p className="text-xl sm:text-3xl font-black text-slate-900 truncate">{formatPHP(todaysReality.netProfit)}</p>
              </div>
          </div>
        </div>

        {/* =======================================================================
            GRID LAYOUT
            1. Operations Checklist (INTERACTIVE UPGRADE)
            2. What Needs Attention
            3. Inventory Value 
            4. Top Available Products
            5. AI Business Insights 
        ======================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            
            {/* 1. --- ✅ UPGRADED OPERATIONS CHECKLIST --- */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm flex flex-col h-full relative">
                <div className="flex items-center justify-between mb-6 shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-emerald-100 text-emerald-600 rounded-lg flex items-center justify-center">
                            <CheckSquare size={18} />
                        </div>
                        <div>
                            <h3 className="font-black text-slate-800 text-lg leading-tight">Operations Checklist</h3>
                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Interactive Decision Tool</p>
                        </div>
                    </div>
                    <div className="text-right">
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">Progress</span>
                        <p className="text-xs font-black text-emerald-600">{operationsChecklistData.completed} of {operationsChecklistData.total} DONE</p>
                    </div>
                </div>

                <div className="flex-1 flex flex-col min-h-0">
                    {/* Today's Focus Section */}
                    {operationsChecklistData.focus.length > 0 && (
                        <div className="mb-6 p-4 bg-orange-50 border border-orange-100 rounded-2xl animate-pulse">
                            <p className="text-[10px] font-black text-orange-600 uppercase flex items-center gap-1.5 mb-2">
                                <Zap size={12} /> Today's Focus
                            </p>
                            <div className="space-y-2">
                                {operationsChecklistData.focus.map(task => (
                                    <div key={task.id} onClick={task.action} className="cursor-pointer group">
                                        <p className="text-sm font-black text-slate-800 group-hover:text-orange-600 transition-colors flex items-center gap-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
                                            {task.label}
                                        </p>
                                        <p className="text-[11px] text-orange-700/70 font-medium ml-3.5 leading-tight">{task.context}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Progress Bar */}
                    <div className="mb-6">
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${(operationsChecklistData.completed / operationsChecklistData.total) * 100}%` }}></div>
                        </div>
                    </div>

                    {/* Scrollable Task List */}
                    <div className="space-y-6 overflow-y-auto custom-scrollbar pr-2 flex-1 max-h-[320px]">
                        {Object.entries(operationsChecklistData.groups).map(([category, tasks]) => {
                            return (
                                <div key={category} className="space-y-3">
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{category}</h4>
                                    <div className="space-y-2">
                                        {tasks.map(task => (
                                            <div 
                                                key={task.id}
                                                className={`flex flex-col gap-2 p-3 rounded-2xl border transition-all ${task.priority === 'high' && !task.isDone ? 'border-l-4 border-l-red-500 bg-red-50/20' : 'border-slate-100'}`}
                                            >
                                                <div className="flex items-start justify-between gap-4">
                                                    <div className="flex-1 min-w-0" onClick={task.action}>
                                                        <div className="flex items-center gap-2 cursor-pointer">
                                                            {task.isDone ? <Check size={14} className="text-emerald-500 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0" />}
                                                            <span className={`text-sm font-bold truncate ${task.displayStatus === 'DONE' ? 'text-slate-400 line-through' : task.displayStatus === 'SKIPPED' ? 'text-slate-300' : 'text-slate-700'}`}>{task.label}</span>
                                                            {task.priority === 'high' && !task.isDone && <span className="text-[8px] font-black bg-red-100 text-red-600 px-1.5 py-0.5 rounded uppercase shrink-0">Priority</span>}
                                                        </div>
                                                        {task.context && (
                                                            <p className="text-[11px] text-slate-400 font-medium mt-0.5 ml-5 leading-tight">{task.context}</p>
                                                        )}
                                                    </div>
                                                    
                                                    {/* User Controls */}
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <button 
                                                            onClick={() => updateTaskStatus(task.id, 'done')}
                                                            title="Mark as Done"
                                                            className={`p-1.5 rounded-lg transition-colors ${task.userStatus === 'done' || task.systemComplete ? 'bg-emerald-500 text-white' : 'hover:bg-emerald-50 text-slate-300 hover:text-emerald-600'}`}
                                                        >
                                                            <Check size={14} strokeWidth={3} />
                                                        </button>
                                                        <button 
                                                            onClick={() => updateTaskStatus(task.id, 'skipped')}
                                                            title="Skip Task"
                                                            className={`p-1.5 rounded-lg transition-colors ${task.userStatus === 'skipped' ? 'bg-slate-800 text-white' : 'hover:bg-slate-100 text-slate-300 hover:text-slate-600'}`}
                                                        >
                                                            <SkipForward size={14} strokeWidth={3} />
                                                        </button>
                                                        <button 
                                                            onClick={() => updateTaskStatus(task.id, 'later')}
                                                            title="Do Later"
                                                            className={`p-1.5 rounded-lg transition-colors ${task.userStatus === 'later' ? 'bg-orange-500 text-white' : 'hover:bg-orange-50 text-slate-300 hover:text-orange-600'}`}
                                                        >
                                                            <Timer size={14} strokeWidth={3} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* 2. --- WHAT NEEDS ATTENTION --- */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm flex flex-col h-full">
              <div className="flex items-center gap-3 mb-6 shrink-0">
                  <div className="w-8 h-8 bg-red-100 text-red-600 rounded-lg flex items-center justify-center">
                      <AlertTriangle size={18} />
                  </div>
                  <h3 className="font-black text-slate-800 text-lg">What Needs Attention</h3>
              </div>

              <div className="grid grid-cols-2 gap-3 flex-1">
                  {attentionSummary.map((item, idx) => (
                      <div key={idx} className="bg-slate-50 border border-slate-100 p-4 rounded-2xl flex flex-col justify-between">
                        <div>
                            <div className={`w-8 h-8 rounded-lg mb-2 flex items-center justify-center ${item.bg} ${item.color}`}>
                              <item.icon size={16} />
                            </div>
                            <p className="text-3xl font-black text-slate-800 leading-none">{item.count}</p>
                            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-1 leading-tight">{item.title}</p>
                        </div>
                        <button 
                            onClick={item.action} 
                            disabled={item.count === 0}
                            className={`mt-4 w-full py-2 bg-white border border-slate-200 rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors shadow-sm ${item.count === 0 ? 'text-slate-300 cursor-not-allowed' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'}`}
                        >
                            {item.actionText}
                        </button>
                      </div>
                  ))}
              </div>
            </div>

            {/* 3. --- INVENTORY VALUE --- */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm flex flex-col h-full">
              <div className="flex items-center justify-between mb-6 shrink-0">
                  <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-blue-100 text-blue-600 rounded-lg flex items-center justify-center">
                          <PieChart size={18} />
                      </div>
                      <h3 className="font-black text-slate-800 text-lg">Inventory Value</h3>
                  </div>
              </div>

              {/* Added the Toggle Slider for Inventory Value */}
              <div className="flex bg-slate-100 p-1 rounded-lg mb-6 shrink-0">
                  {['Raw Stocks', 'Prepared Meals'].map(tab => (
                      <button
                          key={tab}
                          onClick={() => setInventoryValueTab(tab)}
                          className={`flex-1 py-1.5 text-xs font-black uppercase tracking-widest rounded-md transition-all ${inventoryValueTab === tab ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                          {tab}
                      </button>
                  ))}
              </div>
              
              <div className="flex-1 flex flex-col justify-center">
                  <div className="flex flex-col sm:flex-row gap-6 items-center w-full mb-6">
                      <div className="flex-1 text-center sm:text-left">
                          <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mb-1">Total {inventoryValueTab} Value</p>
                          <p className="text-3xl sm:text-4xl font-black text-slate-800 truncate">{formatPHP(inventoryValueData.totalValue)}</p>
                      </div>
                      
                      {/* Pure CSS Pie Chart */}
                      <div 
                          className="w-28 h-28 shrink-0 rounded-full shadow-inner border border-slate-100 relative" 
                          style={{ background: `conic-gradient(${inventoryValueData.gradientStops})` }}
                      >
                          {/* Inner cutout for donut effect (optional) */}
                          <div className="absolute inset-[20%] bg-white rounded-full shadow-sm"></div>
                      </div>
                  </div>

                  {/* Dynamic Legend */}
                  <div className="space-y-2 max-h-[140px] overflow-y-auto custom-scrollbar pr-2 mt-auto">
                      {inventoryValueData.breakdown.length === 0 ? (
                          <p className="text-center text-xs text-slate-400 italic">No inventory logged.</p>
                      ) : (
                          inventoryValueData.breakdown.map(item => (
                              <div key={item.category} className="flex items-center justify-between text-sm p-2 rounded-lg hover:bg-slate-50 transition-colors">
                                  <div className="flex items-center gap-2 truncate pr-2">
                                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: item.color }}></span>
                                      <span className="font-bold text-slate-600 truncate">{item.category}</span>
                                      <span className="text-[10px] text-slate-400 font-black ml-1">{item.percentage.toFixed(0)}%</span>
                                  </div>
                                  <span className="font-black text-slate-800 shrink-0">{formatPHP(item.value)}</span>
                              </div>
                          ))
                      )}
                  </div>
              </div>
            </div>

            {/* 4. --- TOP AVAILABLE PRODUCTS --- */}
            <div id="top-available-products" className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm flex flex-col h-full scroll-mt-24">
              <div className="flex items-center justify-between mb-6 shrink-0">
                  <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-emerald-100 text-emerald-600 rounded-lg flex items-center justify-center">
                          <Package size={18} />
                      </div>
                      <h3 className="font-black text-slate-800 text-lg">Top Available Products</h3>
                  </div>
              </div>

              <div className="flex bg-slate-100 p-1 rounded-lg mb-4 shrink-0">
                  {['Meals', 'Combos'].map(tab => (
                      <button
                          key={tab}
                          onClick={() => setTopProductsTab(tab)}
                          className={`flex-1 py-1.5 text-xs font-black uppercase tracking-widest rounded-md transition-all ${topProductsTab === tab ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                          {tab}
                      </button>
                  ))}
              </div>

              <div className="flex-1 flex flex-col gap-2 overflow-y-auto custom-scrollbar pr-1 max-h-[300px]">
                  {topProductsTab === 'Meals' ? (
                      topMeals.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-8 text-slate-400 border-2 border-dashed border-slate-100 rounded-2xl h-full">
                              <p className="font-bold text-sm">No meals available.</p>
                          </div>
                      ) : (
                          topMeals.map(item => {
                              // EXPIRY BADGE LOGIC
                              const expiryTime = parseExpiryDate(item.expiryDate);
                              const daysLeft = expiryTime ? Math.ceil((expiryTime - getStartOfDay()) / (1000 * 3600 * 24)) : Infinity;
                              const isExpired = daysLeft < 0;
                              const isNearingExpiry = daysLeft >= 0 && daysLeft <= mealExpiryThreshold;

                              return (
                                  <div key={item.id} className={`flex items-center justify-between p-3.5 bg-slate-50 border border-slate-100 rounded-2xl hover:border-slate-200 transition-colors ${isExpired ? 'opacity-60 grayscale' : ''}`}>
                                      <div className="min-w-0 pr-3">
                                          <p className="font-bold text-slate-800 text-sm truncate">{item.name}</p>
                                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                                              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">{item.stock} in stock</span>
                                              {isExpired && <span className="text-[10px] font-black uppercase tracking-widest text-red-600 bg-red-50 px-1.5 py-0.5 rounded">Expired</span>}
                                              {!isExpired && isNearingExpiry && <span className="text-[10px] font-black uppercase tracking-widest text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded flex items-center gap-1"><Flame size={10}/> Push Sale</span>}
                                          </div>
                                      </div>
                                      <button 
                                          onClick={() => openQuickSell(item, 'individual')}
                                          disabled={isExpired}
                                          className={`shrink-0 flex items-center gap-1 px-4 py-2 text-white rounded-xl transition-all text-xs font-black uppercase tracking-widest shadow-sm ${isExpired ? 'bg-slate-300 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700'}`}
                                      >
                                          Sell
                                      </button>
                                  </div>
                              );
                          })
                      )
                  ) : (
                      topCombos.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-8 text-slate-400 border-2 border-dashed border-slate-100 rounded-2xl h-full">
                              <p className="font-bold text-sm">No combos available.</p>
                          </div>
                      ) : (
                          topCombos.map(item => (
                              <div key={item.id} className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-100 rounded-2xl hover:border-slate-200 transition-colors">
                                  <div className="min-w-0 pr-3">
                                      <p className="font-bold text-slate-800 text-sm truncate">{item.name}</p>
                                      <div className="flex items-center gap-2 mt-1">
                                          <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">{item.maxAvail} combos avail</span>
                                      </div>
                                  </div>
                                  <button 
                                      onClick={() => openQuickSell(item, 'combo')}
                                      className="shrink-0 flex items-center gap-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition-all text-xs font-black uppercase tracking-widest shadow-sm"
                                  >
                                      Sell
                                  </button>
                              </div>
                          ))
                      )
                  )}
              </div>
            </div>

            {/* 5. --- ✨ AI SMART INSIGHTS --- (Moved to the bottom as requested) */}
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm flex flex-col h-full relative overflow-hidden lg:col-span-2">
              <div className="absolute -top-10 -right-10 w-40 h-40 bg-purple-400/10 blur-3xl rounded-full pointer-events-none"></div>

              <div className="flex items-center justify-between mb-6 shrink-0 relative z-10">
                  <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-purple-100 text-purple-600 rounded-lg flex items-center justify-center">
                          <Sparkles size={18} />
                      </div>
                      <h3 className="font-black text-slate-800 text-lg">AI Business Insights</h3>
                  </div>

                  {/* MORE AI INSIGHTS BUTTON */}
                  <button 
                    onClick={runGeminiAnalysis}
                    className="flex items-center gap-2 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl transition-all shadow-md active:scale-95 group"
                  >
                    <BrainCircuit size={16} className="group-hover:animate-pulse" />
                    <span className="text-[10px] font-black uppercase tracking-widest hidden sm:block">More AI Insights</span>
                  </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 relative z-10">
                  {aiInsights.map((insight, idx) => {
                      const parts = insight.text.split('**');
                      
                      let borderStyle = "border-slate-100 bg-slate-50 text-slate-700";
                      let buttonStyle = "bg-slate-200 hover:bg-slate-300 text-slate-800"; // Neutral default

                      if (insight.type === 'positive') {
                          borderStyle = "border-emerald-100 bg-emerald-50/50 text-emerald-900";
                          buttonStyle = "bg-emerald-600 hover:bg-emerald-700 text-white";
                      }
                      if (insight.type === 'warning') {
                          borderStyle = "border-orange-100 bg-orange-50/50 text-orange-900";
                          buttonStyle = "bg-orange-600 hover:bg-orange-700 text-white";
                      }
                      if (insight.type === 'critical') {
                          borderStyle = "border-red-100 bg-red-50/50 text-red-900";
                          buttonStyle = "bg-red-600 hover:bg-red-700 text-white";
                      }

                      return (
                          <div key={idx} className={`p-5 border rounded-2xl flex flex-col justify-between ${borderStyle} transition-all`}>
                              <p className="text-sm font-medium leading-relaxed">
                                  {parts.map((part, i) => i % 2 === 1 ? <span key={i} className="font-black opacity-90">{part}</span> : part)}
                              </p>
                              {insight.action && (
                                  <div className="mt-4 flex justify-end">
                                      <button 
                                          onClick={insight.action.onClick}
                                          className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest shadow-sm transition-all active:scale-95 ${buttonStyle}`}
                                      >
                                          {insight.action.label}
                                      </button>
                                  </div>
                              )}
                          </div>
                      )
                  })}
              </div>
            </div>

        </div>
      </div>

      {/* =========================================================================
          MODALS
      ========================================================================= */}

      {/* --- GEMINI AI DEEP INSIGHTS MODAL --- */}
      {showGeminiModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-2xl w-full shadow-2xl flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95">
             <div className="flex justify-between items-center mb-6 shrink-0">
                <div className="flex items-center gap-3">
                   <div className="w-10 h-10 bg-purple-600 rounded-xl flex items-center justify-center shadow-lg">
                      <BrainCircuit size={20} className="text-white" />
                   </div>
                   <div>
                      <h3 className="text-xl sm:text-2xl font-black text-slate-800">Advanced AI Analysis</h3>
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Powered by Gemini 3 Flash</p>
                   </div>
                </div>
                <button onClick={() => setShowGeminiModal(false)} className="p-2 bg-slate-50 text-slate-400 hover:text-red-500 rounded-full transition-colors"><X size={20}/></button>
             </div>

             <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 min-h-[300px]">
                {isAnalyzing ? (
                    <div className="h-full flex flex-col items-center justify-center py-12 gap-4">
                        <div className="relative">
                            <Loader2 size={48} className="text-purple-600 animate-spin" />
                            <Sparkles size={18} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-purple-400" />
                        </div>
                        <div className="text-center">
                            <p className="font-black text-slate-700 text-lg">AI is thinking...</p>
                            <p className="text-sm text-slate-500 font-medium">Analyzing inventory patterns and sales momentum</p>
                        </div>
                    </div>
                ) : (
                    <div className="prose prose-slate max-w-none">
                        <div className="bg-purple-50/50 border border-purple-100 p-6 rounded-2xl shadow-inner">
                            <div className="whitespace-pre-wrap font-medium text-slate-700 leading-relaxed text-sm sm:text-base">
                                {geminiAnalysis}
                            </div>
                        </div>
                        <div className="mt-6 p-4 bg-slate-50 rounded-xl border border-slate-200 flex items-start gap-3">
                           <Info size={16} className="text-blue-500 mt-0.5 shrink-0" />
                           <p className="text-[10px] text-slate-500 font-bold leading-normal uppercase">
                              Disclaimer: This analysis is generated by AI based on your live operational data. Please verify critical financial or inventory decisions manually.
                           </p>
                        </div>
                    </div>
                )}
             </div>

             <div className="mt-8 pt-4 border-t border-slate-100 flex gap-4 shrink-0">
                <button onClick={() => setShowGeminiModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Close</button>
                {!isAnalyzing && (
                  <button onClick={runGeminiAnalysis} className="flex-[1.5] py-4 bg-purple-600 hover:bg-purple-700 text-white font-black rounded-2xl transition-all shadow-lg active:scale-95 flex justify-center items-center gap-2 uppercase tracking-widest text-xs">
                    <Loader2 size={16} className={isAnalyzing ? "animate-spin" : "hidden"} />
                    Recalculate Insights
                  </button>
                )}
             </div>
          </div>
        </div>
      )}
      
      {/* --- LAST 7 DAYS MODAL --- */}
      {showLast7DaysModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-4xl w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Last 7 Days Performance</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Daily breakdown of financial metrics</p>
                </div>
                <button onClick={() => setShowLast7DaysModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            
            <div className="overflow-x-auto border border-slate-100 rounded-2xl shadow-sm bg-white mb-6">
               <table className="w-full text-left whitespace-nowrap min-w-[700px]">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-black tracking-[0.2em] border-b border-slate-100">
                      <tr>
                          <th className="px-6 py-4">Date</th>
                          <th className="px-6 py-4 text-right">Gross Revenue</th>
                          <th className="px-6 py-4 text-right">COGS</th>
                          <th className="px-6 py-4 text-right">Waste Leakage</th>
                          <th className="px-6 py-4 text-right">Net Profit</th>
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                      {last7DaysMetrics.map((day, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 transition-colors">
                              <td className="px-6 py-4 text-sm font-bold text-slate-700">
                                  {day.date} {idx === 0 && <span className="ml-2 text-[9px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded uppercase tracking-widest">Today</span>}
                              </td>
                              <td className="px-6 py-4 text-right text-sm font-black text-slate-700">{formatPHP(day.revenue)}</td>
                              <td className="px-6 py-4 text-right text-sm font-black text-slate-700">{formatPHP(day.cogs)}</td>
                              <td className="px-6 py-4 text-right text-sm font-black text-red-500">{formatPHP(day.wasteCost)}</td>
                              <td className={`px-6 py-4 text-right text-sm font-black ${day.netProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{formatPHP(day.netProfit)}</td>
                          </tr>
                      ))}
                  </tbody>
               </table>
            </div>
            
            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowLast7DaysModal(false)} className="w-full py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Close Report</button>
            </div>
          </div>
        </div>
      )}

      {/* 1. Low Stock Modal (Multi-select) */}
      {showLowStockModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Running Low</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Select items to restock</p>
                </div>
                <button onClick={() => setShowLowStockModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-3 mb-6">
                {lowStockItemsList.map(item => {
                  const isSelected = selectedLow.includes(item.id);
                  return (
                      <div 
                          key={item.id} 
                          onClick={() => {
                              if (isSelected) setSelectedLow(selectedLow.filter(id => id !== item.id));
                              else setSelectedLow([...selectedLow, item.id]);
                          }}
                          className={`p-4 border rounded-2xl flex items-center gap-4 cursor-pointer transition-colors ${isSelected ? 'bg-orange-50 border-orange-200' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'}`}
                      >
                          <div className={`w-6 h-6 rounded flex items-center justify-center shrink-0 transition-colors ${isSelected ? 'bg-orange-500 text-white' : 'bg-white border-2 border-slate-300'}`}>
                              {isSelected && <Check size={14} strokeWidth={4} />}
                          </div>
                          <div className="flex-1">
                              <span className={`font-bold ${isSelected ? 'text-orange-900' : 'text-slate-700'}`}>{item.name}</span>
                          </div>
                          <div className="text-right shrink-0">
                              <span className="block text-sm font-black text-orange-600">{item.stock} <span className="text-[10px]">{item.unit}</span></span>
                              <span className="text-[10px] font-bold text-slate-400 uppercase">Min: {item.minLevel}</span>
                          </div>
                      </div>
                  )
                })}
            </div>
            
            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowLowStockModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Cancel</button>
                <button 
                  onClick={handleBuyLow} 
                  disabled={selectedLow.length === 0}
                  className={`flex-1 py-4 font-black text-white shadow-lg rounded-2xl transition-all uppercase tracking-widest text-xs active:scale-95 ${selectedLow.length > 0 ? 'bg-orange-600 hover:bg-orange-700' : 'bg-slate-300 cursor-not-allowed'}`}
                >
                  Buy Selected
                </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Out of Stock Modal (Multi-select) */}
      {showOutStockModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Out of Stock</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Select items to restock</p>
                </div>
                <button onClick={() => setShowOutStockModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-3 mb-6">
                {outOfStockItemsList.map(item => {
                  const isSelected = selectedOos.includes(item.id);
                  return (
                      <div 
                          key={item.id} 
                          onClick={() => {
                              if (isSelected) setSelectedOos(selectedOos.filter(id => id !== item.id));
                              else setSelectedOos([...selectedOos, item.id]);
                          }}
                          className={`p-4 border rounded-2xl flex items-center gap-4 cursor-pointer transition-colors ${isSelected ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'}`}
                      >
                          <div className={`w-6 h-6 rounded flex items-center justify-center shrink-0 transition-colors ${isSelected ? 'bg-red-500 text-white' : 'bg-white border-2 border-slate-300'}`}>
                              {isSelected && <Check size={14} strokeWidth={4} />}
                          </div>
                          <span className={`font-bold ${isSelected ? 'text-red-900' : 'text-slate-700'}`}>{item.name}</span>
                      </div>
                  )
                })}
            </div>
            
            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowOutStockModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Cancel</button>
                <button 
                  onClick={handleBuyOos} 
                  disabled={selectedOos.length === 0}
                  className={`flex-1 py-4 font-black text-white shadow-lg rounded-2xl transition-all uppercase tracking-widest text-xs active:scale-95 ${selectedOos.length > 0 ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-300 cursor-not-allowed'}`}
                >
                  Buy Selected
                </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Low Margin Modal */}
      {showLowMarginModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Click to Review Margins</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Meals below {targetMargin}% profit margin</p>
                </div>
                <button onClick={() => setShowLowMarginModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-3 mb-6">
                {lowMarginItemsList.map(item => (
                    <div 
                        key={item.id} 
                        onClick={() => {
                            if (setRecipeSearchPrefill) setRecipeSearchPrefill(item.name);
                            setShowLowMarginModal(false);
                            setView('recipes'); 
                        }}
                        className="p-4 border border-slate-200 bg-white hover:bg-purple-50 hover:border-purple-200 rounded-2xl cursor-pointer transition-all flex justify-between items-center shadow-sm"
                    >
                        <div>
                            <p className="font-bold text-slate-800 text-sm mb-1">{item.name}</p>
                            <div className="flex gap-3 text-[10px] text-slate-500 font-medium">
                                <span>Price: <span className="font-bold text-slate-700">{formatPHP(item.sellingPrice || 0)}</span></span>
                                <span>COGS: <span className="font-bold text-slate-700">{formatPHP(item.cogs)}</span></span>
                            </div>
                        </div>
                        <div className="text-right shrink-0">
                            <span className="text-lg font-black text-red-500">{item.margin.toFixed(1)}%</span>
                            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">Margin</span>
                        </div>
                    </div>
                ))}
            </div>
            
            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowLowMarginModal(false)} className="w-full py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Expiring Soon Modal */}
      {showExpiringModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-2xl w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Spoilage Risk & Expiry</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Items requiring immediate attention</p>
                </div>
                <button onClick={() => setShowExpiringModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-6 mb-6">
                
                {/* MEALS */}
                {expiringMealsList.length > 0 && (
                    <div>
                        <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest mb-3 flex items-center gap-2 border-b border-slate-100 pb-2"><ChefHat size={16}/> Prepped Meals</h4>
                        <div className="space-y-3">
                            {expiringMealsList.map(item => (
                                <div key={item.id} className={`p-4 border rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${item.isExpired ? 'bg-red-50 border-red-200' : 'bg-orange-50 border-orange-200'}`}>
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${item.isExpired ? 'bg-red-600 text-white' : 'bg-orange-500 text-white flex items-center gap-1'}`}>
                                                {item.isExpired ? 'EXPIRED' : <><Flame size={10}/> PUSH SALE</>}
                                            </span>
                                            <span className="text-xs font-bold text-slate-500">{item.stock} Portions Left</span>
                                        </div>
                                        <p className={`font-black text-lg ${item.isExpired ? 'text-red-900' : 'text-orange-900'}`}>{item.name}</p>
                                    </div>
                                    <div className="text-left sm:text-right shrink-0">
                                        <p className={`text-sm font-black ${item.isExpired ? 'text-red-600' : 'text-orange-600'}`}>
                                            {item.isExpired ? `Expired ${Math.abs(item.daysLeft)} day(s) ago` : (item.daysLeft === 0 ? 'Expires Today' : `Expires in ${item.daysLeft} day(s)`)}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-0.5">Date: {item.expiryDate}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* SUPPLIES */}
                {expiringSuppliesList.length > 0 && (
                    <div>
                        <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest mb-3 flex items-center gap-2 border-b border-slate-100 pb-2"><Package size={16}/> Raw Supplies</h4>
                        <div className="space-y-3">
                            {expiringSuppliesList.map(item => (
                                <div key={item.id} className={`p-4 border rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${item.isExpired ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${item.isExpired ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'}`}>
                                                {item.isExpired ? 'EXPIRED' : 'NEARING EXPIRY'}
                                            </span>
                                            <span className="text-xs font-bold text-slate-500">{item.stock} {item.unit} Left</span>
                                        </div>
                                        <p className={`font-black text-lg ${item.isExpired ? 'text-red-900' : 'text-amber-900'}`}>{item.name}</p>
                                    </div>
                                    <div className="text-left sm:text-right shrink-0">
                                        <p className={`text-sm font-black ${item.isExpired ? 'text-red-600' : 'text-amber-600'}`}>
                                            {item.isExpired ? `Expired ${Math.abs(item.daysLeft)} day(s) ago` : (item.daysLeft === 0 ? 'Expires Today' : `Expires in ${item.daysLeft} day(s)`)}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-0.5">Date: {item.expiryDate}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {totalExpiringCount === 0 && (
                    <div className="p-8 text-center border-2 border-dashed border-slate-100 rounded-2xl">
                        <p className="font-bold text-slate-400">No items are currently at risk of spoilage.</p>
                    </div>
                )}
            </div>
            
            <div className="flex flex-col sm:flex-row gap-3 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowExpiringModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Close</button>
                <button 
                  onClick={() => { setShowExpiringModal(false); setView('waste'); }} 
                  className="flex-[1.5] py-4 font-black text-red-600 bg-red-50 border border-red-100 shadow-sm hover:bg-red-100 rounded-2xl transition-all uppercase tracking-widest text-xs active:scale-95 flex justify-center items-center gap-2"
                >
                  <Trash2 size={16}/> Log Waste
                </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. QUICK POS Modal */}
      {showQuickSellModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-800">Quick POS</h3>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Process sale directly</p>
                </div>
                <button onClick={() => setShowQuickSellModal(false)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
            </div>

            {/* Add More Items Dropdown */}
            <div className="flex gap-2 mb-4 pb-4 border-b border-slate-100">
                <select 
                    value={quickAddItem}
                    onChange={(e) => setQuickAddItem(e.target.value)}
                    className="flex-1 p-3 bg-slate-50 border border-slate-200 rounded-xl outline-none text-sm font-medium"
                >
                    <option value="">-- Add another item --</option>
                    <optgroup label="Individual Meals">
                        {(finishedGoods || []).filter(fg => (Number(fg.stock) || 0) > 0).map(fg => {
                            const expiryTime = parseExpiryDate(fg.expiryDate);
                            const daysLeft = expiryTime ? Math.ceil((expiryTime - getStartOfDay()) / (1000 * 3600 * 24)) : Infinity;
                            const isExpired = daysLeft < 0;
                            const isNearing = daysLeft >= 0 && daysLeft <= mealExpiryThreshold;
                            const labelSuffix = isExpired ? ' [EXPIRED]' : (isNearing ? ' [PUSH SALE]' : '');
                            
                            return (
                                <option key={`individual|${fg.id}`} value={`individual|${fg.id}`} disabled={isExpired}>
                                    {fg.name} ({fg.stock} left){labelSuffix}
                                </option>
                            );
                        })}
                    </optgroup>
                    <optgroup label="Combo Meals">
                        {(comboMeals || []).map(c => ({ ...c, avail: getComboMaxCombinations(c) })).filter(c => c.avail > 0).map(c => (
                            <option key={`combo|${c.id}`} value={`combo|${c.id}`}>{c.name} ({c.avail} left)</option>
                        ))}
                    </optgroup>
                </select>
                <button 
                    onClick={addExtraItemToCart}
                    disabled={!quickAddItem}
                    className="px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-colors disabled:bg-slate-300"
                >
                    Add
                </button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar pr-2 space-y-4 mb-6">
                {quickCart.length === 0 ? (
                    <p className="text-center text-slate-400 italic py-4">Cart is empty.</p>
                ) : (
                    quickCart.map((item) => {
                        const isIndividual = item.type === 'individual';
                        // Calc max allowable
                        let maxAvail = 0;
                        if (isIndividual) {
                            const fgItem = (finishedGoods || []).find(fg => fg.id === item.id);
                            maxAvail = Number(fgItem?.stock) || 0;
                        } else {
                            const comboItem = (comboMeals || []).find(c => c.id === item.id);
                            maxAvail = getComboMaxCombinations(comboItem);
                        }

                        return (
                            <div key={item.cartId} className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                                <div className="flex justify-between items-start">
                                    <div className="min-w-0 pr-4">
                                        <span className={`text-[9px] px-1.5 py-0.5 rounded uppercase font-black mb-1 inline-block ${isIndividual ? 'bg-blue-100 text-blue-700' : 'bg-indigo-100 text-indigo-700'}`}>
                                            {isIndividual ? 'Meal' : 'Combo'}
                                        </span>
                                        <p className="font-bold text-slate-800 leading-tight">{item.name}</p>
                                    </div>
                                    <button onClick={() => setQuickCart(quickCart.filter(c => c.cartId !== item.cartId))} className="text-slate-400 hover:text-red-500">
                                        <Trash2 size={16}/>
                                    </button>
                                </div>
                                
                                <div className="flex items-center gap-3 mt-3">
                                    <input 
                                        type="number"
                                        min="1"
                                        max={maxAvail}
                                        value={item.qty}
                                        onChange={(e) => updateCartQty(item.cartId, e.target.value)}
                                        className="w-16 p-2 rounded-lg border border-slate-200 text-center font-bold outline-none"
                                    />
                                    <span className="text-xs font-bold text-slate-500">x {formatPHP(item.basePrice)}</span>
                                    <span className="ml-auto font-black text-slate-800">{formatPHP((item.basePrice || 0) * (item.qty || 1))}</span>
                                </div>

                                {/* Packaging List inline */}
                                <div className="mt-3 pt-3 border-t border-slate-100">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Packaging Included</span>
                                        <select 
                                            onChange={(e) => {
                                                addPackagingToCartItem(item.cartId, e.target.value);
                                            }}
                                            className="text-[10px] p-1 border border-slate-200 rounded outline-none"
                                            value="" // Controlled to always snap back to placeholder
                                        >
                                            <option value="" disabled>+ Add Pkg</option>
                                            {(packagingItems || []).map(pkg => (
                                                <option key={pkg.id} value={pkg.id} disabled={(Number(pkg.stock) || 0) < item.qty}>{pkg.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 w-full">
                                      {(item.packaging || []).map((pkgId, pkgIndex) => {
                                        const pkg = packagingItems.find(p => p.id === pkgId);
                                        return pkg ? (
                                          <span key={pkgIndex} className="text-[10px] bg-white border border-slate-200 px-1.5 py-0.5 rounded-md flex items-center gap-1 font-bold shadow-sm text-slate-600">
                                            {pkg.name}
                                            <button onClick={() => removePackagingFromCartItem(item.cartId, pkgIndex)} className="hover:text-red-500 text-slate-400 transition-colors"><X size={10}/></button>
                                          </span>
                                        ) : null;
                                      })}
                                    </div>
                                </div>
                            </div>
                        );
                    })
                )}

                <div className="mt-4 p-4 bg-slate-800 rounded-2xl flex justify-between items-center text-white shadow-inner">
                    <span className="text-sm font-bold text-slate-400 uppercase tracking-widest">Total Due</span>
                    <span className="text-xl font-black text-green-400">{formatPHP(quickCartTotal)}</span>
                </div>
            </div>
            
            <div className="flex gap-4 mt-auto pt-4 border-t border-slate-100">
                <button onClick={() => setShowQuickSellModal(false)} className="flex-1 py-4 font-black text-slate-500 hover:bg-slate-100 rounded-2xl transition-colors uppercase tracking-widest text-xs">Cancel</button>
                <button 
                  onClick={executeQuickCheckout} 
                  disabled={quickCart.length === 0}
                  className={`flex-[2] py-4 font-black text-white shadow-lg rounded-2xl transition-all uppercase tracking-widest text-xs flex justify-center items-center gap-2 active:scale-95 ${quickCart.length > 0 ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-300 cursor-not-allowed'}`}
                >
                  <Banknote size={16}/> Confirm Sale
                </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
};

export default Dashboard;