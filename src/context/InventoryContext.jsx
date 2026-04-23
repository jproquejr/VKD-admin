import React, { createContext, useContext, useState, useEffect } from 'react';
import { collection, onSnapshot, doc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { cleanPayload } from '../utils/formatters';

const InventoryContext = createContext();

export const useInventory = () => useContext(InventoryContext);

export const InventoryProvider = ({ children }) => {
  // --- Auth State ---
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  
  // --- Real-time Database Arrays ---
  const [ingredients, setIngredients] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [logs, setLogs] = useState([]);
  const [finishedGoods, setFinishedGoods] = useState([]);
  const [comboMeals, setComboMeals] = useState([]); 
  const [finances, setFinances] = useState({ revenue: 0, cogs: 0, wasteCost: 0 });

  // --- Setup States ---
  const [ingredientCategories, setIngredientCategories] = useState(['Dry Goods', 'Meat & Poultry', 'Fresh Produce', 'Condiments', 'Refrigerated', 'Packaging']);
  const [recipeCategories, setRecipeCategories] = useState(['Pastries', 'Main Dishes', 'Soups', 'Noodles', 'Snacks', 'Desserts']);
  const [comboCategories, setComboCategories] = useState(['Breakfast Combos', 'Lunch Meals', 'Promo Bundles']); // <--- NEW: Combo Categories State
  const [wasteReasons, setWasteReasons] = useState(['Spoilage / Expired', 'Left out too long', 'Dropped batch', 'Spilled / Damaged', 'Quality not met']);
  const [purchasingUnits, setPurchasingUnits] = useState(['Can', 'Pack', 'Bottle', 'Box', 'Sack', 'Tray']);
  const [baseUnits, setBaseUnits] = useState(['kg', 'liters', 'ml', 'g', 'pcs', 'packs', 'sacks']);
  const [customConversions, setCustomConversions] = useState([]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const unsubIngredients = onSnapshot(collection(db, 'ingredients'), (snapshot) => {
      const fetchedIngredients = snapshot.docs.map(doc => cleanPayload({ id: doc.id, ...doc.data() }));
      setIngredients(fetchedIngredients.sort((a, b) => (a.name || '').localeCompare(b.name || '')));
    });

    const unsubRecipes = onSnapshot(collection(db, 'recipes'), (snapshot) => {
      const fetchedRecipes = snapshot.docs.map(doc => cleanPayload({ id: doc.id, ...doc.data() }));
      setRecipes(fetchedRecipes.sort((a, b) => (a.name || '').localeCompare(b.name || '')));
    });

    const unsubFinishedGoods = onSnapshot(collection(db, 'finishedGoods'), (snapshot) => {
      const fetchedMeals = snapshot.docs.map(doc => cleanPayload({ id: doc.id, ...doc.data() }));
      setFinishedGoods(fetchedMeals.sort((a, b) => (a.name || '').localeCompare(b.name || '')));
    });

    const unsubComboMeals = onSnapshot(collection(db, 'comboMeals'), (snapshot) => {
      const fetchedCombos = snapshot.docs.map(doc => cleanPayload({ id: doc.id, ...doc.data() }));
      setComboMeals(fetchedCombos.sort((a, b) => (a.name || '').localeCompare(b.name || '')));
    });

    const unsubLogs = onSnapshot(collection(db, 'logs'), (snapshot) => {
      const data = snapshot.docs.map(doc => cleanPayload({ id: doc.id, ...doc.data() }));
      setLogs(data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    });

    const unsubSettings = onSnapshot(doc(db, 'settings', 'system'), (docSnap) => {
      if (docSnap.exists()) {
        const data = cleanPayload(docSnap.data());
        if (data.ingredientCategories) setIngredientCategories(data.ingredientCategories);
        if (data.recipeCategories) setRecipeCategories(data.recipeCategories);
        if (data.comboCategories) setComboCategories(data.comboCategories); // <--- NEW: Listen for Combo Categories
        if (data.wasteReasons) setWasteReasons(data.wasteReasons);
        if (data.purchasingUnits) setPurchasingUnits(data.purchasingUnits);
        if (data.baseUnits) setBaseUnits(data.baseUnits);
        if (data.customConversions) setCustomConversions(data.customConversions);
      }
    });

    const unsubFinances = onSnapshot(doc(db, 'settings', 'finances'), (docSnap) => {
      if (docSnap.exists()) {
        setFinances(cleanPayload(docSnap.data()));
      }
    });

    return () => {
      unsubIngredients();
      unsubRecipes();
      unsubFinishedGoods();
      unsubComboMeals(); 
      unsubLogs();
      unsubSettings();
      unsubFinances();
    };
  }, [isAuthenticated]);

  const value = {
    isAuthenticated, setIsAuthenticated,
    ingredients, recipes, logs, finishedGoods, comboMeals, finances,
    ingredientCategories, recipeCategories, comboCategories, wasteReasons, // <--- NEW: Exported comboCategories
    purchasingUnits, baseUnits, customConversions
  };

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  );
};