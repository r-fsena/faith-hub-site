import { StrictMode } from 'react'
import { hydrateRoot, createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { eventPath } from './event-commerce/publicEvent'

const container = document.getElementById('root')!
const isEvent = Boolean(eventPath(window.location.pathname));
// A static SPA fallback can contain marketing prerender markup. Dynamic event SSR has its own bootstrap.
if (container.hasChildNodes() && (!isEvent || document.getElementById('faith-event-data'))) {
  hydrateRoot(
    container,
    <StrictMode>
      <App />
    </StrictMode>,
  )
} else {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
