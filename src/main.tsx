import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { pdfWorkerUrl } from './pdf/worker'
import './ui/tokens.css'
import './ui/app.css'

document.documentElement.dataset.pdfWorker = pdfWorkerUrl

const root = document.getElementById('root')
if (!root) {
  throw new Error('Root element is missing.')
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
