// Define o tema antes da primeira pintura, para a tela não piscar na cor errada.
// Fica em arquivo próprio porque a CSP bloqueia scripts embutidos. A lógica completa está em src/lib/theme.ts.
(function () {
  var t = null
  try { t = localStorage.getItem('tema') } catch (e) { /* sem armazenamento */ }
  if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  document.documentElement.dataset.theme = t
})()
