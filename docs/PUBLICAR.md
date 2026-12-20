# Publicar o Minhas Finanças

Para instalar o app no celular, ele precisa estar num endereço **HTTPS** (o `localhost` só existe no seu computador).
As três opções abaixo são gratuitas e já dão HTTPS.

Publicar o app **não publica seus dados**: o que vai para o servidor é só o código do app.
Os lançamentos continuam guardados apenas em cada aparelho.

| | Cloudflare Pages | Netlify | GitHub Pages |
|---|---|---|---|
| Precisa de | conta Cloudflare | conta Netlify | conta GitHub e o código num repositório |
| Como publica | arrastar a pasta `dist` ou ligar ao GitHub | arrastar a pasta `dist` | automático a cada `git push` |
| Regras de segurança (`_headers`) | ✅ aplicadas | ✅ aplicadas | ❌ não suporta |
| Endereço | `nome.pages.dev` | `nome.netlify.app` | `usuario.github.io/repositorio/` |

**Recomendação:** Cloudflare Pages. Aplica as regras de segurança do app e permite começar arrastando uma pasta.

---

## Antes de tudo: gerar a versão de produção

```powershell
npm run build
```

Isso cria a pasta `dist`, que é o que vai para o servidor.
Para testar a versão de produção no computador antes de publicar: `npm run preview` e abra http://localhost:4173.

---

## Opção 1: Cloudflare Pages (recomendado)

1. Crie uma conta em https://dash.cloudflare.com (grátis).
2. Vá em **Workers & Pages → Create → Pages → Upload assets**.
3. Dê um nome ao projeto (ele vira o endereço, ex.: `minhas-financas.pages.dev`).
4. Arraste a pasta `dist` e clique em **Deploy**.

Para atualizar depois: `npm run build` e envie a pasta `dist` de novo em **Create new deployment**.

> Também dá para ligar o Cloudflare Pages a um repositório do GitHub: comando de build `npm run build`, pasta de saída `dist`.
> Aí cada `git push` publica sozinho.

## Opção 2: Netlify

1. Crie uma conta em https://app.netlify.com (grátis).
2. Abra https://app.netlify.com/drop e arraste a pasta `dist`.
3. Em **Site configuration → Change site name** escolha o endereço (ex.: `minhas-financas.netlify.app`).

Para atualizar: `npm run build` e arraste a pasta `dist` de novo na aba **Deploys** do site.

## Opção 3: GitHub Pages

O projeto já tem a publicação automática pronta em `.github/workflows/pages.yml`.

1. Crie um repositório no GitHub (ex.: `minhas-financas`).
2. Envie o código:
   ```powershell
   git init
   git add .
   git commit -m "Minhas Finanças"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/minhas-financas.git
   git push -u origin main
   ```
3. No repositório: **Settings → Pages → Source: GitHub Actions**.
4. Em **Actions**, acompanhe a publicação. O endereço fica `https://SEU-USUARIO.github.io/minhas-financas/`.

Cada `git push` na branch `main` publica de novo.

> No plano gratuito, o GitHub Pages exige repositório **público** (o código fica visível; seus dados não).
> O GitHub Pages também não aplica o arquivo `_headers`, então o app fica sem as regras extras de segurança.

---

## Depois de publicar

1. Abra o endereço no celular e instale (Android: **Instalar app**; iPhone: Safari → Compartilhar → **Adicionar à Tela de Início**).
2. Os dados de cada endereço são separados. Se você já tem lançamentos no `localhost`, leve-os assim:
   **Ajustes → Exportar backup** no computador, e **Ajustes → Importar backup** no app publicado.
3. Quando publicar uma versão nova, quem estiver com o app aberto vê o aviso **Nova versão disponível**.

## O que está configurado no projeto

- `public/_headers`: regras do servidor.
  - Política de segurança (CSP): o app só carrega código dele mesmo, exceto o leitor de fotos, que vem do jsDelivr.
  - Bloqueio de câmera, microfone e localização.
  - Cache certo para as atualizações chegarem.
  - O `npm run preview` aplica as mesmas regras, para testar antes de publicar.
- `BASE_PATH`: pasta do app no endereço. Vazio = raiz do domínio; o GitHub Pages usa `/nome-do-repositorio/` (já configurado no workflow).
- `.github/workflows/pages.yml`: publicação automática no GitHub Pages.
