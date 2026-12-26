import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiFetch } from '../services/api';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [usuario, setUsuario] = useState(() => {
    const guardado = localStorage.getItem('saas_usuario');
    try { return guardado ? JSON.parse(guardado) : null; }
    catch { localStorage.removeItem('saas_usuario'); return null; }
  });
  const [token, setToken] = useState(() => localStorage.getItem('saas_token'));
  const [cargando, setCargando] = useState(true);
  const [avisoTolerancia, setAvisoTolerancia] = useState(null);
  const [bloqueoSuspension, setBloqueoSuspension] = useState(null);

  useEffect(() => {
    const inicializar = async () => {
      if (token) {
        try {
          const res = await apiFetch('/auth/me');
          if (res.ok) {
            setUsuario(res.usuario);
            localStorage.setItem('saas_usuario', JSON.stringify(res.usuario));
          }
        } catch (error) {
          // Solo un rechazo del servidor (401/403/404…) invalida la sesión.
          // Sin internet o con el servidor caído se conserva el usuario guardado
          // para poder seguir vendiendo en modo sin conexión.
          if (error.status && error.status < 500) {
            console.warn('Sesión expirada o inválida');
            logout();
          } else {
            console.warn('Sin conexión con el servidor: se conserva la sesión guardada.');
          }
        }
      }
      setCargando(false);
    };

    inicializar();

    // Eventos globales
    const handleTolerancia = (e) => setAvisoTolerancia(e.detail);
    const handleSuspension = (e) => setBloqueoSuspension(e.detail);
    const handleLogout = () => logout();

    window.addEventListener('saas-tolerancia-aviso', handleTolerancia);
    window.addEventListener('saas-suspendida', handleSuspension);
    window.addEventListener('saas-logout', handleLogout);

    return () => {
      window.removeEventListener('saas-tolerancia-aviso', handleTolerancia);
      window.removeEventListener('saas-suspendida', handleSuspension);
      window.removeEventListener('saas-logout', handleLogout);
    };
  }, [token]);

  const login = async (username, password) => {
    const res = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ usuario: username, password })
    });

    if (res.ok) {
      setToken(res.token);
      setUsuario(res.usuario);
      localStorage.setItem('saas_token', res.token);
      localStorage.setItem('saas_usuario', JSON.stringify(res.usuario));
      setBloqueoSuspension(null);
    }
    return res;
  };

  const logout = () => {
    setToken(null);
    setUsuario(null);
    setAvisoTolerancia(null);
    setBloqueoSuspension(null);
    localStorage.removeItem('saas_token');
    localStorage.removeItem('saas_usuario');
  };

  return (
    <AuthContext.Provider
      value={{
        usuario,
        token,
        cargando,
        avisoTolerancia,
        bloqueoSuspension,
        setBloqueoSuspension,
        login,
        logout,
        esSuperadmin: usuario?.rol === 'superadmin',
        esDueno: usuario?.rol === 'dueño',
        esVendedor: usuario?.rol === 'vendedor'
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
