import { useRegisterSW } from 'virtual:pwa-register/react'

/** Avisa quando o app ficou pronto para uso offline e quando há uma versão nova. */
export function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    // Procura versão nova a cada hora com o app aberto
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    },
  })

  if (!needRefresh && !offlineReady) return null
  return (
    <div className="toast" role="status">
      {needRefresh ? (
        <>
          <span>Nova versão disponível.</span>
          <button className="btn sm primary" onClick={() => updateServiceWorker(true)}>Atualizar</button>
          <button className="btn sm ghost" onClick={() => setNeedRefresh(false)}>Depois</button>
        </>
      ) : (
        <>
          <span>✓ Pronto para usar sem internet.</span>
          <button className="btn sm ghost" aria-label="Fechar" onClick={() => setOfflineReady(false)}>✕</button>
        </>
      )}
    </div>
  )
}
