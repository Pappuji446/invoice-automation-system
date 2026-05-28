import axios from 'axios';

const normalizeBase = (url: string) => url.replace(/\/+$/, '');
const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

export const API_BASE_URL = normalizeBase(
  import.meta.env.VITE_API_URL ||
  (isLocalHost ? 'http://localhost:3001' : window.location.origin)
);

export const buildApiUrl = (path: string) => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
};

const api = axios.create({
  baseURL: buildApiUrl('/api'),
  withCredentials: true,
});

// We will inject the interceptors in App.tsx/AuthContext to bridge React state with Axios
export const setupInterceptors = (accessToken: string | null, refresh: () => Promise<boolean>, logout: () => void) => {
  // Request Interceptor: Attach Bearer Token
  const reqInterceptor = api.interceptors.request.use((config) => {
    // Strictly validate JWT shape to prevent 'Bearer undefined', 'Bearer null', or short mock tokens
    if (accessToken && typeof accessToken === 'string' && accessToken.length > 20 && accessToken !== 'undefined' && accessToken !== 'null') {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }
    return config;
  });

  // Response Interceptor: Handle 401s and Auto-Refresh
  const resInterceptor = api.interceptors.response.use(
    (response) => response,
    async (error) => {
      const originalRequest = error.config;

      // Only handle genuine 401 Unauthorized responses.
      // Network errors (no response) or 502/503/504 (backend sleeping)
      // should NOT trigger logout � they should bubble up as-is so the
      // UI can show a "server unreachable" message.
      if (
        error.response?.status === 401 &&
        !originalRequest._retry
      ) {
        originalRequest._retry = true;

        const success = await refresh();
        if (success) {
          // Retry will use the NEW token injected from the AuthContext update
          return api(originalRequest);
        } else {
          // Only logout if the refresh itself got a real auth rejection (401/403),
          // not if it failed due to network issues. The refresh() function in
          // AuthContext handles this distinction internally.
          if (error.response) {
            logout();
          }
        }
      }
      return Promise.reject(error);
    }
  );

  return () => {
    api.interceptors.request.eject(reqInterceptor);
    api.interceptors.response.eject(resInterceptor);
  };
};

export const getInvoices = () => api.get('/invoices');
export const getInvoiceDetail = (id: string) => api.get(`/invoices/${id}?t=${Date.now()}`);
export const uploadInvoice = (formData: FormData) => api.post('/invoices/upload', formData, {
  headers: { 'Content-Type': 'multipart/form-data' }
});
export const updateInvoiceStatus = (id: string, status: string, reason?: string) => 
  api.patch(`/invoices/${id}/status`, { status, reason });
export const updateInvoiceData = (id: string, data: any) =>
  api.patch(`/invoices/${id}`, data);
export const approveInvoice = (id: string, data: any) =>
  api.patch(`/invoices/${id}/approve`, data);
export const loadDemoDataset = () => api.post('/invoices/load-demo');
export const deleteInvoicesBulk = () => api.delete('/invoices/bulk');
export const deleteInvoicesSelective = (ids: string[]) => api.delete('/invoices', { data: { ids } });
export const getPurchaseOrder = (poNumber: string) => api.get(`/po/${poNumber}`);
export const deletePurchaseOrder = (poNumber: string) => api.delete(`/po/${poNumber}`);
export const getPOs = () => api.get("/po");
export const syncPOs = () => api.post("/po/sync");
export const getPOSources = () => api.get("/po/sources");
export const createPOSource = (data: { sourceType: string, sourceUrl: string }) => api.post("/po/sources", data);
export const deletePOSource = (id: string) => api.delete(`/po/sources/${id}`);
export const getMetrics = () => api.get('/metrics');

export const authApi = {
  login: (credentials: any) => api.post('/auth/login', credentials),
  register: (data: any) => api.post('/auth/register', data),
  logout: () => api.post('/auth/logout'),
};

export default api;
