import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { ThemeProvider, CssBaseline } from '@mui/material';
import { readUserSettings } from './settings';
import { getHighContrastTheme, resolveThemedTheme } from './themes/registry';
import i18n from './i18n';
import { initMelodee } from './melodee';

/**
 * Render a themed shell immediately using the persisted settings so the first
 * paint does not flash the wrong theme. `App` takes over with live settings
 * once React mounts; both derive from `themes/registry.ts`.
 */
function bootstrapTheme() {
  const settings = readUserSettings();
  if (settings.language && i18n.language !== settings.language) {
    void i18n.changeLanguage(settings.language);
  }
  document.documentElement.style.setProperty('--meloamp-font-scale', String(settings.fontScale || 1));
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.themeMode = settings.mode;
  document.documentElement.dataset.highContrast = String(settings.highContrast);
  const base = resolveThemedTheme(settings.theme, settings.mode);
  return settings.highContrast ? getHighContrastTheme(base) : base;
}

// Keep the loopback relay pointed at the configured server and holding the
// current device bearer before anything tries to load catalog data.
initMelodee();

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement,
);
root.render(
  <React.StrictMode>
    <ThemeProvider theme={bootstrapTheme()}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);
