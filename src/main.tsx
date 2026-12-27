import '@fontsource-variable/archivo/wdth.css';
import './ui/style.css';
import { createRoot } from 'react-dom/client';
import { installBack } from './app/back';
import { boot } from './app/store';
import { installRemote } from './app/tv';
import { registerApp } from './app/update';
import { App } from './ui/App';

installRemote();
installBack();
void boot();
registerApp();
createRoot(document.getElementById('root')!).render(<App />);
