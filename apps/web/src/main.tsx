import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { App } from './App';
import { useAuthStore } from './stores/auth-store';
import './index.css';

// eslint-disable-next-line react-refresh/only-export-components -- Vite entry module
function Root() {
  const initializeSession = useAuthStore((s) => s.initializeSession);

  useEffect(() => {
    void initializeSession();
  }, [initializeSession]);

  return (
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root mount element (#root) not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
