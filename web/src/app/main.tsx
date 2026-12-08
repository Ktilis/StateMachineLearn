import { createRoot } from 'react-dom/client';
import { App } from './ui/app';
import './styles/global.css';

// В режиме разработки StrictMode повторяет эффект подключения, который может создать процесс на сервере.
createRoot(document.getElementById('root')!).render(<App />);
