import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import './index.css';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { SessionPage } from './pages/SessionPage';
import { ScanPage } from './pages/ScanPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/scan" element={<ScanPage />} />
          <Route path="/j/:sessionId" element={<JoinPage />} />
          <Route path="/session" element={<SessionPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>
);
