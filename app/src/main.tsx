import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './ui/App';
import { ensureSeeded } from './db';
import './styles.css';

registerSW({ immediate: true });

ensureSeeded().then(() => render(<App />, document.getElementById('app')!));
