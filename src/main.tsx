import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

// This app is NOT a PWA. Earlier versions registered a service worker and offline caches,
// so remove any that still exist on visitors' devices when the new version loads.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      .catch(() => {})
    if ('caches' in window) {
      void caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .catch(() => {})
    }
  })
}

createRoot(document.getElementById('root')!).render(<App />)
