/*
 * TYMA greeting card renderer.
 * One SVG design is used for the on-screen card, printing, and the downloaded PNG/JPG.
 * Downloads embed the Amiri fonts and the TYMA logo, so the file never depends on the
 * device having the right font or on an image loading later.
 */
(function () {
  const W = 1080, H = 1440;
  const GOLD = '#e4b85a', GOLD_LIGHT = '#f7dc96', CREAM = '#fff6dc', MINT = '#8fe3c4', DEEP = '#06261f';
  const FAMILY = "Amiri, 'Noto Serif', Georgia, serif";
  const BISMILLAH = 'بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ';
  let measureCtx = null;
  const cache = { embedded: null };

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function measure(text, size, weight) {
    if (!measureCtx) {
      const canvas = document.createElement('canvas');
      measureCtx = canvas.getContext('2d');
    }
    measureCtx.font = `${weight} ${size}px ${FAMILY}`;
    return measureCtx.measureText(text).width;
  }

  // Word wrap with a fallback that breaks very long words.
  function wrap(text, maxW, size, weight) {
    const words = String(text ?? '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const trial = line ? line + ' ' + word : word;
      if (measure(trial, size, weight) <= maxW) { line = trial; continue; }
      if (line) lines.push(line);
      if (measure(word, size, weight) <= maxW) { line = word; continue; }
      let part = '';
      for (const ch of word) {
        if (part && measure(part + ch, size, weight) > maxW) { lines.push(part); part = ch; }
        else part += ch;
      }
      line = part;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  // Sizes that keep the whole card balanced. Every combination is tried before the smallest is accepted.
  function layout(d, titleSize, msgSize) {
    const titleLines = wrap(d.title, 860, titleSize, 700);
    const titleLH = titleSize * 1.12;
    let y = 664 + (titleLines.length - 1) * titleLH;
    let arabicY = null;
    if (d.arabic) { arabicY = y + 70; y = arabicY; }
    const dearY = y + 70;
    const boxTop = dearY + 32;
    const msgLines = wrap(d.message, 740, msgSize, 400);
    const msgLH = msgSize * 1.5;
    const boxH = 58 + msgLines.length * msgLH + 24;
    const senderY = boxTop + boxH + 66;
    return { titleLines, titleLH, arabicY, dearY, boxTop, boxH, msgLines, msgLH, senderY };
  }

  function chooseLayout(d) {
    const titleSizes = [104, 98, 92, 86, 80, 74, 68, 62, 56];
    const msgSizes = [40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20];
    let best = null;
    for (const ts of titleSizes) {
      for (const ms of msgSizes) {
        const l = layout(d, ts, ms);
        best = { ...l, titleSize: ts, msgSize: ms };
        if (l.senderY <= 1262) return best;
      }
    }
    return best;
  }

  function starPoints(cx, cy, R, r, points) {
    const out = [];
    for (let i = 0; i < points * 2; i++) {
      const ang = (Math.PI / points) * i - Math.PI / 2;
      const rad = i % 2 === 0 ? R : r;
      out.push(`${(cx + rad * Math.cos(ang)).toFixed(2)},${(cy + rad * Math.sin(ang)).toFixed(2)}`);
    }
    return out.join(' ');
  }

  // Eight-pointed Islamic rosette: two overlapping squares plus a centre.
  function rosette(cx, cy, r, uid) {
    const sq = (rot) => {
      const pts = [];
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI / 2) * i + rot;
        pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
      }
      return pts.join(' ');
    };
    return `<g>
      <polygon points="${sq(0)}" fill="none" stroke="${GOLD}" stroke-width="2.4"/>
      <polygon points="${sq(Math.PI / 4)}" fill="none" stroke="${GOLD}" stroke-width="2.4"/>
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.36).toFixed(2)}" fill="${GOLD}"/>
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.18).toFixed(2)}" fill="#0b4a3b"/>
    </g>`;
  }

  function crescentDivider(cx, cy) {
    return `
      <line x1="${cx - 300}" y1="${cy}" x2="${cx - 52}" y2="${cy}" stroke="${GOLD}" stroke-width="2" opacity=".75"/>
      <line x1="${cx + 52}" y1="${cy}" x2="${cx + 300}" y2="${cy}" stroke="${GOLD}" stroke-width="2" opacity=".75"/>
      <circle cx="${cx - 10}" cy="${cy}" r="17" fill="${GOLD}"/>
      <circle cx="${cx - 3}" cy="${cy - 6}" r="15" fill="#0b4a3b"/>
      <polygon points="${starPoints(cx + 18, cy, 13, 5.5, 5)}" fill="${GOLD}"/>`;
  }

  function badge(text, uid) {
    const label = String(text || '').toUpperCase();
    const w = Math.min(560, Math.max(240, measure(label, 22, 700) + 70));
    return `<rect x="${(540 - w / 2).toFixed(1)}" y="12" width="${w.toFixed(1)}" height="54" rx="27" fill="${GOLD}"/>
      <text x="540" y="46" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="2.5" fill="${DEEP}">${esc(label)}</text>`;
  }

  function buildSvg(data, opts = {}) {
    const d = {
      title: data.title || 'A Special Message',
      arabic: data.arabic || '',
      recipient: data.recipient || 'Friend',
      message: data.message || '',
      sender: data.sender || '',
      ref: data.ref || 'TYMA-PREVIEW',
      edition: data.edition || 'Camp Edition',
      topArabic: opts.topArabic !== false
    };
    const uid = (opts.uid || 'c' + Math.random().toString(36).slice(2, 8));
    const L = chooseLayout(d);
    const logoHref = opts.embedded ? opts.embedded.logo : '/tyma-logo.jpg';
    const fontCss = opts.embedded ? opts.embedded.fonts : '';

    const titleText = L.titleLines.map((line, i) =>
      `<text x="540" y="${(664 + i * L.titleLH).toFixed(1)}" text-anchor="middle" font-size="${L.titleSize}" font-weight="700" fill="${CREAM}">${esc(line)}</text>`).join('');
    const arabicText = L.arabicY ? `<text x="540" y="${L.arabicY.toFixed(1)}" text-anchor="middle" font-size="46" fill="${GOLD}">${esc(d.arabic)}</text>` : '';
    const msgText = L.msgLines.map((line, i) =>
      `<text x="540" y="${(L.boxTop + 58 + i * L.msgLH).toFixed(1)}" text-anchor="middle" font-size="${L.msgSize}" fill="${CREAM}">${esc(line)}</text>`).join('');
    const footerY = 1344;

    const pattern = `<pattern id="geo-${uid}" width="120" height="120" patternUnits="userSpaceOnUse">
        <polygon points="${starPoints(60, 60, 42, 19, 8)}" fill="none" stroke="${GOLD}" stroke-width="1.2" opacity=".10"/>
        <circle cx="60" cy="60" r="12" fill="none" stroke="${GOLD}" stroke-width="1" opacity=".10"/>
      </pattern>`;

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="TYMA greeting card">
  <defs>
    ${fontCss ? `<style>${fontCss}</style>` : ''}
    <linearGradient id="bg-${uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0f5a47"/><stop offset=".55" stop-color="#0b4a3b"/><stop offset="1" stop-color="#062a22"/>
    </linearGradient>
    <radialGradient id="glow-${uid}" cx=".5" cy=".3" r=".65">
      <stop offset="0" stop-color="#1f7a62" stop-opacity=".55"/><stop offset="1" stop-color="#1f7a62" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="logo-${uid}"><circle cx="540" cy="300" r="80"/></clipPath>
    ${pattern}
  </defs>
  <rect x="34" y="34" width="1012" height="1372" rx="44" fill="url(#bg-${uid})"/>
  <rect x="34" y="34" width="1012" height="1372" rx="44" fill="url(#glow-${uid})"/>
  <rect x="48" y="48" width="984" height="1344" rx="36" fill="url(#geo-${uid})"/>
  <rect x="34" y="34" width="1012" height="1372" rx="44" fill="none" stroke="${GOLD}" stroke-width="10"/>
  <rect x="62" y="62" width="956" height="1316" rx="28" fill="none" stroke="${GOLD}" stroke-width="2" opacity=".7"/>

  ${rosette(104, 104, 30)}${rosette(976, 104, 30)}${rosette(104, 1336, 30)}${rosette(976, 1336, 30)}
  ${rosette(100, 720, 18)}${rosette(980, 720, 18)}

  ${badge(d.edition, uid)}
  ${d.topArabic ? `<text x="540" y="150" text-anchor="middle" font-size="44" fill="${GOLD_LIGHT}">${esc(BISMILLAH)}</text>` : ''}

  <circle cx="540" cy="300" r="94" fill="none" stroke="${GOLD}" stroke-width="2" opacity=".6"/>
  <circle cx="540" cy="300" r="86" fill="${CREAM}" stroke="${GOLD}" stroke-width="6"/>
  <image href="${logoHref}" x="460" y="220" width="160" height="160" preserveAspectRatio="xMidYMid slice" clip-path="url(#logo-${uid})"/>

  <text x="540" y="440" text-anchor="middle" font-size="30" font-weight="700" letter-spacing="3" fill="${GOLD_LIGHT}">THE YOUNG MUSLIM ASSOCIATION</text>
  <text x="540" y="480" text-anchor="middle" font-size="22" letter-spacing="4" fill="${MINT}">TYMA · OYO-OGBOMOSHO ZONE</text>
  ${crescentDivider(540, 526)}
  <text x="540" y="590" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="6" fill="${GOLD}">A SPECIAL MESSAGE FROM CAMP</text>

  ${titleText}
  ${arabicText}
  <text x="540" y="${L.dearY.toFixed(1)}" text-anchor="middle" font-size="40" fill="${GOLD_LIGHT}">Dear ${esc(d.recipient)},</text>

  <rect x="130" y="${L.boxTop.toFixed(1)}" width="820" height="${L.boxH.toFixed(1)}" rx="26" fill="#03261f" fill-opacity=".62" stroke="${GOLD}" stroke-width="2"/>
  ${msgText}

  <text x="950" y="${L.senderY.toFixed(1)}" text-anchor="end" font-size="34" font-weight="700" fill="${GOLD}">— With love, ${esc(d.sender)}</text>

  <line x1="168" y1="1300" x2="912" y2="1300" stroke="${GOLD}" stroke-width="1.6" opacity=".8"/>
  <text x="168" y="${footerY}" font-size="22" letter-spacing="1.5" fill="${MINT}">Verification ref  ${esc(d.ref)}</text>
  <text x="912" y="${footerY}" text-anchor="end" font-size="22" font-weight="700" letter-spacing="2" fill="${GOLD}">TYMA · OYO-OGBOMOSHO</text>
</svg>`;
  }

  function toBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  // Loads the fonts and logo as data URIs, once per page.
  async function embeddedAssets() {
    if (!cache.embedded) {
      cache.embedded = (async () => {
        const css = await (await fetch('/fonts/fonts.css')).text();
        const faces = css.match(/@font-face\{[^}]+\}/g) || [];
        let fonts = '';
        for (const face of faces) {
          const file = face.match(/url\(([^)]+)\)/)[1];
          const range = face.match(/unicode-range:([^;]+);/)[1];
          const weight = face.match(/font-weight:(\d+)/)[1];
          const buf = await (await fetch('/fonts/' + file)).arrayBuffer();
          const family = face.match(/font-family:'([^']+)'/)[1];
          fonts += `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${toBase64(buf)}) format('woff2');unicode-range:${range};}`;
        }
        const logoBuf = await (await fetch('/tyma-logo.jpg')).arrayBuffer();
        return { fonts, logo: 'data:image/jpeg;base64,' + toBase64(logoBuf) };
      })();
    }
    return cache.embedded;
  }

  async function renderImageBlob(data, type) {
    const embedded = await embeddedAssets();
    const svg = buildSvg(data, { embedded, uid: 'export' });
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('The card could not be prepared. Please try again.'));
        img.src = url;
      });
      if (img.decode) { try { await img.decode(); } catch (e) { /* onload already confirmed the image */ } }
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = W * scale;
      canvas.height = H * scale;
      const ctx = canvas.getContext('2d');
      if (type === 'jpg') { ctx.fillStyle = '#0b4a3b'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('The card image could not be saved.'))),
          type === 'jpg' ? 'image/jpeg' : 'image/png', 0.95);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  window.TymaCard = { buildSvg, renderImageBlob, embeddedAssets, wrap, esc, W, H };
})();
