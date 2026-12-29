/* (owner, 29.12.2026) the branded picture sent with each shipping WhatsApp: TAKTIKA mark, the book cover,
   a headline per step and the parcel's details. Drawn as SVG and turned into a PNG with resvg (no browser on the server). */
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');
const DIR = path.join(__dirname, 'assets', 'card');
const FONTS = fs.readdirSync(DIR).filter(f => f.endsWith('.ttf')).map(f => path.join(DIR, f));
const b64 = f => fs.readFileSync(path.join(DIR, f)).toString('base64');
const COVER = 'data:image/jpeg;base64,' + b64('cover.jpg');
const LOGO = 'data:image/png;base64,' + b64('logo.png');
const x = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const HEAD = {
  recv:   ['ההזמנה התקבלה', 'הספר בדרך', 'אליך'],
  sent:   ['החבילה יצאה לדרך', 'הצופן הסודי', 'בדרך אליך'],
  pickup: ['החבילה שלך הגיעה', 'הצופן הסודי', 'מחכה לך'],
  check:  ['החבילה אמורה להגיע', 'הצופן הסודי', 'כמעט אצלך'],
  remind: ['תזכורת קטנה', 'הצופן הסודי', 'עדיין מחכה'],
  done:   ['שמחים שהגיע', 'קריאה', 'מהנה!'],
};

function cardPng(o, k) {
  const h = HEAD[k] || HEAD.sent;
  const first = String(o.name || '').trim().split(/[\s,]+/)[0] || '';
  const rows = [];
  if (o.spot) rows.push(['נקודת איסוף', o.spot]);
  if (o.shelf) rows.push(['מדף', o.shelf]);
  if (o.tracking) rows.push(['מספר חבילה', o.tracking]);
  if (!rows.length) rows.push(['הזמנה', '#' + (o.no || '')]);
  const boxH = 70 + rows.length * 88, boxY = 1200 - 150 - boxH;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1080" height="1200" viewBox="0 0 1080 1200">
  <defs>
    <radialGradient id="g1" cx="80%" cy="-10%" r="75%"><stop offset="0" stop-color="#3b2a7a"/><stop offset="1" stop-color="#3b2a7a" stop-opacity="0"/></radialGradient>
    <radialGradient id="g2" cx="-10%" cy="110%" r="70%"><stop offset="0" stop-color="#0f5e63"/><stop offset="1" stop-color="#0f5e63" stop-opacity="0"/></radialGradient>
    <linearGradient id="tx" x1="1" x2="0"><stop offset="0" stop-color="#8B5CF6"/><stop offset="1" stop-color="#3FD3C6"/></linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="28" stdDeviation="28" flood-color="#000" flood-opacity=".55"/></filter>
    <clipPath id="lc"><rect x="904" y="82" width="92" height="92" rx="24"/></clipPath>
  </defs>
  <rect width="1080" height="1200" fill="#0F162A"/><rect width="1080" height="1200" fill="url(#g1)"/><rect width="1080" height="1200" fill="url(#g2)"/>
  <image x="904" y="82" width="92" height="92" clip-path="url(#lc)" xlink:href="${LOGO}"/>
  <text x="878" y="122" text-anchor="end" font-family="Heebo" font-weight="700" font-size="40" letter-spacing="5" fill="#fff">TAKTIKA</text>
  <text x="878" y="166" text-anchor="end" direction="rtl" font-family="Heebo" font-size="26" fill="#9FB0D0">הוצאה לאור</text>
  <g transform="rotate(-3 805 435)" filter="url(#sh)"><image x="615" y="245" width="380" height="380" xlink:href="${COVER}"/></g>
  <text x="560" y="300" text-anchor="end" direction="rtl" font-family="Heebo" font-weight="700" font-size="30" fill="#7FE3D8">${x(first ? first + ', ' + h[0] : h[0])}</text>
  <text x="560" y="400" text-anchor="end" direction="rtl" font-family="Heebo" font-weight="900" font-size="88" fill="#fff">${x(h[1].split(' ')[0])}</text>
  <text x="560" y="495" text-anchor="end" direction="rtl" font-family="Heebo" font-weight="900" font-size="88" fill="#fff">${x(h[1].split(' ').slice(1).join(' '))}</text>
  <text x="560" y="590" text-anchor="end" direction="rtl" font-family="Heebo" font-weight="900" font-size="88" fill="url(#tx)">${x(h[2])}</text>
  <rect x="84" y="${boxY}" width="912" height="${boxH}" rx="30" fill="#fff" fill-opacity=".06" stroke="#fff" stroke-opacity=".12"/>
  ${rows.map((r, i) => { const y = boxY + 35 + 88 * i + 55; return `
  <text x="950" y="${y}" text-anchor="end" direction="rtl" font-family="Heebo" font-size="28" fill="#9FB0D0">${x(r[0])}</text>
  <text x="130" y="${y + 2}" text-anchor="start" direction="${/[\u0590-\u05FF]/.test(r[1]) ? 'rtl' : 'ltr'}" font-family="Heebo" font-weight="700" font-size="${String(r[1]).length > 26 ? 28 : 36}" fill="#fff">${x(r[1])}</text>
  ${i < rows.length - 1 ? `<rect x="130" y="${y + 32}" width="820" height="1" fill="#fff" fill-opacity=".08"/>` : ''}`; }).join('')}
  <text x="540" y="1110" text-anchor="middle" direction="rtl" font-family="Heebo" font-size="26" fill="#9FB0D0">${k === 'pickup' || k === 'remind' || k === 'check' ? 'החבילה נשמרת בנקודה כשבועיים · להביא תעודה מזהה' : 'הוצאת הספרים TAKTIKA · www.sabahaim.co.il'}</text>
</svg>`;
  return new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Heebo' }, fitTo: { mode: 'width', value: 1080 } }).render().asPng();
}
module.exports = { cardPng };
