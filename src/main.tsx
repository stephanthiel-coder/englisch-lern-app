import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyIntervalCap, requestPersistentStorage, syncCefr, syncSeed } from './services/repo';
import { App } from './ui/App';
import './ui/styles.css';

async function start() {
  try {
    await syncSeed();
  } catch (e) {
    console.error('Seed sync failed', e);
  }
  try {
    // B1/B2 dictionary: only fetched/inserted when its data version changed
    await syncCefr();
  } catch (e) {
    console.warn('B1/B2 dictionary not loaded yet', e);
  }
  try {
    await applyIntervalCap();
  } catch (e) {
    console.warn(e);
  }
  // ask the browser not to evict our data under storage pressure
  void requestPersistentStorage();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker registration failed', e));
  });
}
