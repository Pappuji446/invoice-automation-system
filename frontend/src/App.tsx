import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';
import Dashboard from './Dashboard';
import { OperationalDashboard } from './pages/OperationalDashboard';
import { setupInterceptors } from './api';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';

const AppContent = () => {
  const { accessToken, refresh, logout } = useAuth();

  useEffect(() => {
    // Theme initialization is handled by themeManager singleton
    // but we can ensure it's applied correctly on mount if needed.
    
    // Connect Axios to the React Auth State
    const cleanup = setupInterceptors(accessToken, refresh, logout);
    return cleanup;
  }, [accessToken, refresh, logout]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route 
        path="/" 
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        } 
      />
      <Route 
        path="/ops" 
        element={
          <ProtectedRoute>
            <OperationalDashboard />
          </ProtectedRoute>
        } 
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ErrorBoundary>
          <div className="min-h-screen bg-bg text-textPrimary selection:bg-green/30">
            <AppContent />
          </div>
        </ErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;


