import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { loadAcademicContext } from './lib/academicContext'

// السياق الأكاديمي (الموسم والسداسي) يُحمَّل قبل عرض المنصة
loadAcademicContext().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
})
