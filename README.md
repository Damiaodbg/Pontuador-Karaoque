# 🎤 Pontuador Karaokê

App que escuta sua voz, mede a **afinação** e dá uma nota de **1 a 100**, com nota gigante na tela e uma animação engraçada para cada faixa:

| Nota | Faixa | Animação |
|---|---|---|
| 1–20 | **PÉSSIMO** 💀 | chuva de tomates, tela tremendo, vaia e trombone triste |
| 21–40 | **RUIM** 🐔 | sapos pulando, notas caindo tortas, apito de "caiu" |
| 41–60 | **REGULAR** 😐 | folhas rolando, grilos, "mééé" |
| 61–80 | **BOM** 😎 | confete, palmas e aplausos |
| 81–100 | **EXCELENTE** 🤩 | fogos de artifício, coroa, números arco-íris, fanfarra |

Funciona **offline** depois da primeira abertura (é um PWA) e **não usa nenhuma IA nem servidor**: o cálculo roda inteiro no celular.

## Publicar no GitHub Pages (uma vez só)

1. No GitHub, clique em **New repository** → nome `pontuador-karaoke` → **Public** → *Create*.
2. Clique em **uploading an existing file**, arraste **todo o conteúdo desta pasta** (arquivos e as pastas `icons`, `tests`) e faça o *Commit*.
3. Vá em **Settings → Pages → Build and deployment**: *Source* = **Deploy from a branch**, *Branch* = **main** / **(root)** → *Save*.
4. Em ~1 minuto o app estará em `https://SEU-USUARIO.github.io/pontuador-karaoke/`.
5. Abra esse endereço **no celular**, permita o microfone e use **Adicionar à tela inicial** (ou o botão *Instalar*). Pronto: dali em diante abre sem internet.

> O microfone só funciona em página segura (`https`), por isso é preciso publicar; abrir o `index.html` direto do arquivo não funciona.
> Ao mudar algum arquivo, aumente o número em `CACHE` no `sw.js` para os celulares pegarem a versão nova.

## Como usar

**Com 2 celulares (melhor opção):** um toca o karaokê no YouTube; o outro fica com o app **perto da sua boca e longe da caixa de som**. Toque em *Começar a cantar*, cante, e ao fim (ou após 20 s de silêncio) a nota aparece.

**Com 1 celular:** use **fones de ouvido** para a música não entrar no microfone. Em navegadores compatíveis, o botão **🪟 Janela flutuante** abre uma mini-janela (Picture-in-Picture) com a nota por cima do YouTube. É experimental: depende do celular e do navegador.

> Nenhum site/PWA consegue desenhar por cima de outros aplicativos. Isso só é possível com um app nativo Android (permissão "sobrepor a outros apps").

## Como a nota é calculada

O app detecta o tom da voz a cada ~20 ms com o algoritmo **YIN** (erro típico menor que 3 cents nos testes) e depois:

1. agrupa o tom em **notas** estáveis (≥ 150 ms; a "escorregada" do início é ignorada);
2. **Afinação (75%)**: distância de cada nota até a nota musical mais próxima, em *cents* (100 cents = 1 semitom). Notas longas pesam mais. O acerto "por sorte" é descontado: cantar qualquer frequência rende nota ~0;
3. **Estabilidade (10%)**: firmeza ao sustentar a nota (vibrato suave não é punido);
4. **Escala (15%)**: as notas pertencem a uma mesma tonalidade?

Se você está firme, mas consistentemente um pouco acima/abaixo (até 20 cents), o app assume que a música está em outro diapasão e compensa (dá para desligar).

### Limites (importante)
- O app **não conhece a melodia** da música. Mede se você canta **afinado**, não se cantou **a melodia certa**. Quem canta outra melodia, mas afinada e na escala, tira nota boa.
- Música muito alta entrando no microfone atrapalha. Use fones, afaste o microfone da caixa, ou ajuste a *Sensibilidade*.
- As faixas (péssimo…excelente) foram calibradas com **cantores simulados** (veja `tests/test.mjs`), não com pessoas reais. Se achar o app muito rigoroso ou bonzinho, ajuste `PARAMS` em `score.js`.

## Arquivos

| Arquivo | Função |
|---|---|
| `index.html`, `style.css` | telas e visual |
| `app.js` | microfone, interface ao vivo, resultado |
| `worklet.js` + `yin.js` | detector de tom (roda na thread de áudio) |
| `score.js` | segmentação em notas e cálculo da nota |
| `sounds.js`, `fx.js` | sons sintetizados e animações |
| `pip.js` | janela flutuante (experimental) |
| `sw.js`, `manifest.webmanifest`, `icons/` | modo offline / instalação |
| `tests/test.mjs` | testes (`node tests/test.mjs`) |

## Testes

```bash
node tests/test.mjs
```
Verifica a precisão do detector, que a nota cai conforme a afinação piora, e o fluxo completo com áudio sintético.
