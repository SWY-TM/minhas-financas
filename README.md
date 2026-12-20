# Minhas Finanças

Personal expense tracker that runs in the browser and installs on your phone (PWA).
Your data stays **only on your device**: no account, no login, no server.

**Use it:** https://SEU-USUARIO.github.io/minhas-financas/ · **Manual:** [docs/Manual-Minhas-Financas.pdf](docs/Manual-Minhas-Financas.pdf)

## What it does

- Expenses, income, and transfers between accounts; credit cards with invoices and installments
- Recurring entries (salary, rent, subscriptions) created automatically
- Statement import (PDF, photo, OFX, CSV) with automatic category suggestions
- Statement check: shows what's missing, what has a different amount, and what exists only in the app
- Dashboard with categories, a 6-month chart, and a per-category budget
- Works offline; JSON backup and CSV export

## Development

```powershell
npm install
npm run dev       # http://localhost:5173
npm run build     # production build in dist/
npm run preview   # tests the production build (with the same server rules)
```

Stack: Vite, React, TypeScript, Dexie (IndexedDB), Recharts, pdf.js, Tesseract.js, vite-plugin-pwa.

Publishing: see [docs/PUBLICAR.md](docs/PUBLICAR.md). Every push to `main` publishes to GitHub Pages.
