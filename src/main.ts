import './style.css';
import { App } from './ui/app';
import { audio } from './ui/audio';

const app = new App(document.getElementById('app')!);
if (import.meta.env.DEV) (window as unknown as { __app: App }).__app = app;
window.addEventListener('pointerdown', () => audio.init(), { once: true });
