# Acerto Fiesta

PWA para controlar KM, abastecimentos e a divisão do combustível de um Ford New Fiesta 1.6 2016 entre Gabriel e Márcia.

App no ar: https://gabriels3768-coder.github.io/acerto-fiesta/

## Instalar no celular

- **Android (Chrome):** abra o link → ⋮ → Instalar app.
- **iPhone (Safari):** abra o link → Compartilhar → Adicionar à Tela de Início.
- Com internet, toque uma vez em **Perfil → Preparar OCR para uso offline**.

## Para desenvolvedores

HTML, CSS e JavaScript puro: sem framework, sem dependências para instalar e sem etapa de build.

| Arquivo | Conteúdo |
|---|---|
| `index.html` | Estrutura da página e menu inferior |
| `app.js` | Toda a lógica: banco local, cálculos, telas, OCR, backup |
| `styles.css` | Visual (as cores ficam em `:root`) |
| `sw.js` | Service worker: uso offline e atualização |
| `manifest.webmanifest`, `icons/` | Nome e ícones do app instalado |

### Rodar localmente

```
npx http-server . -p 5173 -c-1
```

Abra http://localhost:5173. O service worker guarda os arquivos; se uma mudança não aparecer, limpe os dados do site no navegador.

### Publicar

O GitHub Pages publica a branch `main`: **todo push vai direto para o app em uso**. A cada mudança, aumente juntos:

- `VERSION` em `sw.js` (é o que faz os celulares se atualizarem)
- `APP_VERSION` em `app.js` (número mostrado no Perfil)

### Dados

Tudo fica no IndexedDB do aparelho (banco `acerto-fiesta`). Não há servidor nem sincronização entre celulares.

| Store | Conteúdo |
|---|---|
| `trips` | Trechos: `date`, `kmStart`, `kmEnd`, `driver` (Gabriel, Márcia ou Ambos), `cond`, `ac`, `autonomy`, `note`, `photoId` |
| `fuels` | Abastecimentos: `date`, `value`, `price`, `liters`, `payer`, `shareG` (parte do Gabriel, ou `null` = metade), `full`, `odo`, `photoId` |
| `photos` | Fotos comprimidas (`id`, `blob`) |
| `meta` | `settings` (perfil), `modes` (acerto estimado ou real por mês) e `settlements` (Pix) |

Há registros reais nos celulares. Se mudar o formato, converta os antigos em `loadAll()`, como faz `migrateAc()`; ela também cobre backups antigos restaurados.

### Regras de cálculo

- **Consumo do trecho** (`tripCalc`): `km ÷ (consumo base × mult da condição × ac, se o ar estava ligado)`. O custo usa o preço do último abastecimento até a data.
- **"Ambos"** divide 50/50, tanto em trecho quanto em abastecimento (este aceita outra divisão).
- **Parte de cada um no tanque** (`shareCalc`): litros que pagou − litros que rodou ± Pix. Negativo = usou a parte do outro.
- **Quem deve a quem** (`ledger`), acumulado e sem zerar no mês:
  - `uso` (padrão): só há dívida quando alguém passa da própria parte.
  - `meio`: iguala as partes; quem gastou mais paga metade da diferença.
- **Potinhos** (`jarData`): consumo desde o último abastecimento, definido pelo **KM** dele e não pela ordem de lançamento.
- **Consumo real** (`fullTankIntervals`): só entre dois abastecimentos marcados como tanque cheio.
- **"KM To 0"** é só alerta de reserva e nunca entra na conta.

### OCR

Tesseract.js 5.1.1, carregado de `cdn.jsdelivr.net` no primeiro uso. O número lido sempre vai para um campo editável.
