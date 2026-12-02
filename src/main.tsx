import React from 'react';
import ReactDOM from 'react-dom/client';
import { AppRouter } from './publishing/Routes';
import './styles.css';
import './publishing/styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppRouter />
  </React.StrictMode>,
);
