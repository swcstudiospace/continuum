// Origin: mission-unpromptable app (W4) — web shell entry.
// The Lynx shell entry differs only here (and platform.ts): it
// registers the same App root with @lynx-js/react's root render.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';

const container = document.getElementById('root');
if (!container) throw new Error('missing #root element');
createRoot(container).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
