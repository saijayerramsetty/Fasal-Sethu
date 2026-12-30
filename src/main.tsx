import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './i18n/index.ts';
import App from './App.tsx';
import './index.css';

// Register Service Worker so app shell, scripts, icons, fonts & translations work offline
if (typeof window !== 'undefined') {
  registerSW({
    immediate: true,
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('fasal-setu-sw-ready'));
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
