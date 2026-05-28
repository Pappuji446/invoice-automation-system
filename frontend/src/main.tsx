import { API_BASE_URL } from './api'

if (window.location.pathname.startsWith('/api/')) {
  window.location.replace(`${API_BASE_URL}${window.location.pathname}${window.location.search}`);
}

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
