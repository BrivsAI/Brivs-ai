import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({immediate: true});

window.addEventListener('unhandledrejection', (event) => {
  console.warn('[BRIVS] Unhandled promise rejection intercepted:', event.reason);
});

createRoot(document.getElementById('root')!).render(<App />);
