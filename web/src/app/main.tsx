import { createRoot } from 'react-dom/client';
import { App } from './ui/app';
import './styles/global.css';

// Session creation is a real server mutation; it is deliberately not duplicated by StrictMode.
createRoot(document.getElementById('root')!).render(<App />);
