import { MARKET_NEGATIVE, MARKET_POSITIVE } from './appearance.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

document.documentElement.style.setProperty('--market-positive', MARKET_POSITIVE);
document.documentElement.style.setProperty('--market-negative', MARKET_NEGATIVE);

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
);
