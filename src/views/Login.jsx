import React, { useState } from 'react';
import { ChefHat } from 'lucide-react';
import { BRAND_COLORS } from '../utils/constants';
import { useInventory } from '../context/InventoryContext';

const Login = () => {
  const { setIsAuthenticated } = useInventory();
  const [accessCode, setAccessCode] = useState('');
  const [loginError, setLoginError] = useState(false);

  const handleLogin = (e) => {
    e.preventDefault();
    if (accessCode === 'vonvon2026') {
      setIsAuthenticated(true);
    } else {
      setLoginError(true);
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-slate-50 font-sans text-slate-900">
      <div className="w-full max-w-md bg-white p-8 sm:p-10 rounded-3xl border border-slate-200 shadow-2xl mx-4">
        <div className="flex flex-col items-center mb-8">
          <div className="w-20 h-20 mb-4 rounded-full flex items-center justify-center shadow-sm" style={{ backgroundColor: BRAND_COLORS.primary }}>
             <ChefHat size={40} color={BRAND_COLORS.secondary} />
          </div>
          <h1 className="text-2xl font-black text-slate-800 text-center leading-tight">Vince Kitchen Delights</h1>
          <p className="text-xs text-slate-400 mt-1 uppercase tracking-[0.1em] font-bold text-center">Inventory Management System</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-black text-slate-500 uppercase tracking-widest">Access Code</label>
            <input 
              type="password" 
              required
              className={`w-full p-4 rounded-2xl bg-slate-50 border-2 outline-none transition-all shadow-sm ${loginError ? 'border-red-500 focus:bg-white' : 'border-transparent focus:bg-white focus:border-blue-500'}`}
              placeholder="Enter access code"
              value={accessCode}
              onChange={(e) => {
                setAccessCode(e.target.value);
                setLoginError(false);
              }}
            />
            {loginError && <p className="text-xs font-bold text-red-500 mt-1">Invalid access code. Please try again.</p>}
          </div>
          <button 
            type="submit" 
            className="w-full py-4 rounded-2xl text-white font-black uppercase tracking-widest shadow-xl transition-all active:scale-95 hover:brightness-110"
            style={{ backgroundColor: BRAND_COLORS.primary }}
          >
            Access System
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;