// pip.js — janela flutuante (EXPERIMENTAL) mostrando nota/tom sobre outros apps.
//
// Um site não pode desenhar por cima de outros aplicativos. O truque aqui é
// desenhar o placar num <canvas>, transformá-lo em vídeo e abrir esse vídeo em
// Picture-in-Picture, que flutua sobre o YouTube em navegadores compatíveis.
// Depende do navegador/sistema do celular; se não abrir, use o modo 2 celulares.

export function createPip(getState) {
  const cv = document.createElement('canvas');
  cv.width = 360;
  cv.height = 360;
  const g = cv.getContext('2d');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'position:fixed;left:-10px;top:-10px;width:2px;height:2px;opacity:0;pointer-events:none';
  document.body.appendChild(video);
  let timer = 0;
  let stream = null;

  const supported = !!(
    cv.captureStream &&
    (document.pictureInPictureEnabled || video.webkitSupportsPresentationMode)
  );

  function draw() {
    const s = getState();
    g.fillStyle = '#12082b';
    g.fillRect(0, 0, 360, 360);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#c4b5fd';
    g.font = '700 26px system-ui, sans-serif';
    g.fillText(s.title, 180, 34);

    g.fillStyle = s.color;
    g.font = '900 150px system-ui, sans-serif';
    g.fillText(s.big, 180, 150);

    g.fillStyle = '#fff';
    g.font = '700 30px system-ui, sans-serif';
    g.fillText(s.small, 180, 238);

    // medidor de cents
    const x0 = 40;
    const w = 280;
    g.fillStyle = '#2a1a55';
    g.fillRect(x0, 290, w, 16);
    g.fillStyle = '#1f7a4d';
    g.fillRect(x0 + w * 0.4, 290, w * 0.2, 16);
    if (s.cents !== null) {
      const px = x0 + w * (0.5 + Math.max(-50, Math.min(50, s.cents)) / 100);
      g.fillStyle = Math.abs(s.cents) < 15 ? '#4ade80' : Math.abs(s.cents) < 30 ? '#facc15' : '#f87171';
      g.fillRect(px - 5, 280, 10, 36);
    }
  }

  async function open() {
    if (!supported) throw new Error('Este navegador não oferece janela flutuante.');
    draw();
    if (!stream) {
      stream = cv.captureStream(15);
      video.srcObject = stream;
    }
    await video.play();
    clearInterval(timer);
    timer = setInterval(draw, 66);
    if (video.requestPictureInPicture) await video.requestPictureInPicture();
    else video.webkitSetPresentationMode('picture-in-picture');
  }

  async function close() {
    clearInterval(timer);
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (video.webkitPresentationMode === 'picture-in-picture') video.webkitSetPresentationMode('inline');
    } catch {}
    video.pause();
  }

  video.addEventListener('leavepictureinpicture', () => clearInterval(timer));
  return { supported, open, close };
}
