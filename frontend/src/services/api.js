const API_BASE = '/api';

export const apiFetch = async (endpoint, options = {}) => {
  const token = localStorage.getItem('saas_token');
  const headers = {
    ...options.headers
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Si no es FormData, fijar Content-Type json
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  // Detección de cabecera de aviso de tolerancia
  if (response.headers.get('X-SaaS-Aviso-Tolerancia')) {
    window.dispatchEvent(
      new CustomEvent('saas-tolerancia-aviso', {
        detail: { fin: response.headers.get('X-SaaS-Tolerancia-Fin') }
      })
    );
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // Si la suscripción fue suspendida y se intentó una operación comercial
    if (response.status === 403 && data.codigo === 'SUSCRIPCION_SUSPENDIDA') {
      window.dispatchEvent(new CustomEvent('saas-suspendida', { detail: data }));
    }

    // Token vencido o inválido
    if (response.status === 401) {
      localStorage.removeItem('saas_token');
      localStorage.removeItem('saas_usuario');
      window.dispatchEvent(new CustomEvent('saas-logout'));
    }

    const error = new Error(data.mensaje || 'Error en la petición');
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
};
