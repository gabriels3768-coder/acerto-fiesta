# Acerto Fiesta — PWA

Arquivos estáticos (sem build). Para instalar no celular, o app precisa estar em **HTTPS**:

1. Suba a pasta inteira em um host estático grátis: GitHub Pages, Netlify Drop (arraste a pasta em app.netlify.com/drop) ou Cloudflare Pages.
2. Abra o link no Chrome (Android) ou Safari (iPhone) → "Adicionar à tela inicial".
3. Abra uma vez com internet e toque em **Perfil → Preparar OCR para uso offline** (baixa ~5 MB do Tesseract). Depois disso tudo funciona offline.

Teste local: `npx http-server . -p 5173` e abra http://localhost:5173.

- Dados: IndexedDB do aparelho (cada celular tem os seus). Use **Backup JSON** para levar de um para o outro ou guardar no Drive.
- Acerto: cada um paga o que consumiu (estimado por KM × condição) e o combustível que sobra no tanque é dividido 50/50.
  Com "Recalcular pelo consumo real", o total gasto no mês é dividido na proporção dos litros estimados de cada um.
