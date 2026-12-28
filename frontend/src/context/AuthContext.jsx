import React, { createContext, useContext, useState, useEffect } from 'react';
import { apiFetch } from '../services/api';
import { usarImportesFaciles } from '../services/mensajesFaciles';

const AuthContext = createContext();

// "Solo mirar": el superadmin entra a un negocio con un acceso de solo lectura. Su propia sesión
// queda guardada aparte y se recupera al salir (o si el acceso de 2 horas vence).
const CLAVES_MIRAR = { token: 'saas_admin_token', usuario: 'saas_admin_usuario', negocio: 'saas_mirando' };
const leerMirando = () => {
  try { return localStorage.getItem(CLAVES_MIRAR.token) ? JSON.parse(localStorage.getItem(CLAVES_MIRAR.negocio) || 'null') : null; }
  catch { return null; }
};
// Datos del negocio que quedaron guardados en este equipo mientras se miraba (catálogo, fiados, permiso sin internet).
function limpiarCopiasDelNegocio(forrajeriaId) {
  if (!forrajeriaId) return;
  const patron = new RegExp(`^(catalogo|fiados|permiso|caja)_offline_${forrajeriaId}(_|$)`);
  try { Object.keys(localStorage).filter(k => patron.test(k)).forEach(k => localStorage.removeItem(k)); } catch { /* sin acceso */ }
}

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

  // Entra a mirar: guarda la sesión del superadmin y abre el negocio como lo ve el dueño.
  const entrarAMirar = ({ token: tokenMirar, usuario: usuarioMirar }) => {
    localStorage.setItem(CLAVES_MIRAR.token, localStorage.getItem('saas_token') || '');
    localStorage.setItem(CLAVES_MIRAR.usuario, localStorage.getItem('saas_usuario') || '');
    localStorage.setItem(CLAVES_MIRAR.negocio, JSON.stringify({ forrajeriaId: usuarioMirar.forrajeriaId, nombre: usuarioMirar.forrajeria?.nombre || 'Negocio' }));
    localStorage.setItem('saas_token', tokenMirar);
    localStorage.setItem('saas_usuario', JSON.stringify(usuarioMirar));
    window.location.assign('/productos');
  };

  // Vuelve al panel del superadmin con su sesión original.
  const salirDeMirar = () => {
    const mirando = leerMirando();
    const tokenAdmin = localStorage.getItem(CLAVES_MIRAR.token);
    const usuarioAdmin = localStorage.getItem(CLAVES_MIRAR.usuario);
    Object.values(CLAVES_MIRAR).forEach(k => localStorage.removeItem(k));
    limpiarCopiasDelNegocio(mirando?.forrajeriaId);
    if (tokenAdmin) localStorage.setItem('saas_token', tokenAdmin); else localStorage.removeItem('saas_token');
    if (usuarioAdmin) localStorage.setItem('saas_usuario', usuarioAdmin); else localStorage.removeItem('saas_usuario');
    window.location.assign('/administracion');
  };

  // Se guarda en el usuario (no en el navegador): vale en cualquier dispositivo donde entre.
  const cambiarModoFacil = async activo => {
    const r = await apiFetch('/usuarios/mi-modo-facil', { method: 'PUT', body: JSON.stringify({ modoFacil: activo }) });
    setUsuario(u => {
      const nuevo = { ...u, modoFacil: r.usuario.modoFacil };
      localStorage.setItem('saas_usuario', JSON.stringify(nuevo));
      return nuevo;
    });
  };

  const logout = () => {
    // Mirando un negocio, "cerrar sesión" (o el vencimiento del acceso) vuelve al panel del superadmin.
    if (leerMirando()) { salirDeMirar(); return; }
    setToken(null);
    setUsuario(null);
    setAvisoTolerancia(null);
    setBloqueoSuspension(null);
    localStorage.removeItem('saas_token');
    localStorage.removeItem('saas_usuario');
  };

  const modoFacil = !!usuario?.modoFacil && ['dueño', 'vendedor'].includes(usuario?.rol) && !leerMirando();
  usarImportesFaciles(modoFacil); // antes de dibujar la pantalla: los importes salen sin ",00"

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
        entrarAMirar,
        salirDeMirar,
        mirando: leerMirando(),
        cambiarModoFacil,
        modoFacil,
        esSuperadmin: usuario?.rol === 'superadmin',
        esDueno: usuario?.rol === 'dueño',
        esVendedor: usuario?.rol === 'vendedor',
        esPromotor: usuario?.rol === 'promotor'
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
