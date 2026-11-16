// Branded PDF quotes and invoices — same design as the on-screen documents (navy header with the logo,
// yellow/navy hazard stripe, navy table header, yellow total). Pure JavaScript, so it runs on every host.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { LOGO_PNG_BASE64 } from './brand-logo.js';

const hex = h => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  navy: hex('#1e3756'), yellow: hex('#fdd403'), yellowSoft: hex('#fff6c9'), navySoft: hex('#e9eef5'),
  ink: hex('#0b0c0e'), ink2: hex('#374151'), muted: hex('#6b7280'), line: hex('#e5e7eb'), zebra: hex('#fafbfc'),
  white: rgb(1, 1, 1), light: hex('#c9d4e3'), green: hex('#15803d'), greenBg: hex('#e9f7ee'), red: hex('#b91c1c'), redBg: hex('#fdecec')
};
const W = 612, H = 792, M = 40, FOOTER = 40;
const moneyFmt = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });
export const money = n => moneyFmt.format(Number(n) || 0);
const fromB64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/**
 * doc: { kind, number, company, clientLabel, client:{name,address,city,phone,email}, dates:[[label,value]], title,
 *        sections:[[heading, text]], items:[{description,qty,unit_price}], tax_rate, subtotal, tax, total,
 *        after:[[label, value, strong]], terms, stamp:{text, tone:'ok'|'no'} | null, signature: bool }
 */
export async function buildDocumentPdf(doc) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.kind} ${doc.number} — ${doc.company.company_name || 'Gravity Contractors Ltd.'}`);
  pdf.setAuthor(doc.company.company_name || 'Gravity Contractors Ltd.');
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(fromB64(LOGO_PNG_BASE64));

  // the built-in PDF fonts can't draw every character (e.g. emoji); quietly leave those out instead of failing
  const safe = (text, font) => [...String(text ?? '').replace(/\t/g, ' ').replace(/\r/g, '')].map(ch => {
    if (ch === '\n') return ch;
    try { font.encodeText(ch); return ch; } catch { return ''; }
  }).join('').replace(/ +$/gm, '');
  const width = (t, font, size) => font.widthOfTextAtSize(t, size);
  const wrap = (text, font, size, maxW) => {
    const out = [];
    for (const para of safe(text, font).split('\n')) {
      let line = '';
      for (const word of para.split(/ +/)) {
        const tryLine = line ? line + ' ' + word : word;
        if (width(tryLine, font, size) <= maxW) { line = tryLine; continue; }
        if (line) out.push(line);
        // a single word longer than the line: break it up
        let w = word;
        while (width(w, font, size) > maxW) { let i = w.length; while (i > 1 && width(w.slice(0, i), font, size) > maxW) i--; out.push(w.slice(0, i)); w = w.slice(i); }
        line = w;
      }
      out.push(line);
    }
    return out;
  };

  let page, y;
  const text = (t, x, yy, { font = reg, size = 10, color = C.ink2, align = 'left' } = {}) => {
    const s = safe(t, font);
    const dx = align === 'right' ? -width(s, font, size) : align === 'center' ? -width(s, font, size) / 2 : 0;
    page.drawText(s, { x: x + dx, y: yy, size, font, color });
  };
  const label = (t, x, yy) => { page.drawRectangle({ x, y: yy + 2.5, width: 12, height: 3.5, color: C.yellow }); text(t.toUpperCase(), x + 18, yy, { font: bold, size: 8.5, color: C.navy }); };
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M; };
  const ensure = need => { if (y - need < FOOTER + 20) { newPage(); return true; } return false; };

  // ---------- header ----------
  newPage();
  const co = doc.company;
  page.drawRectangle({ x: 0, y: H - 130, width: W, height: 130, color: C.navy });
  page.drawRectangle({ x: M, y: H - 118, width: 100, height: 100, color: C.white, borderColor: C.white, borderWidth: 0 });
  page.drawImage(logo, { x: M + 5, y: H - 113, width: 90, height: 90 });
  text(co.company_name || 'Gravity Contractors Ltd.', M + 116, H - 52, { font: bold, size: 16, color: C.white });
  let cy = H - 68;
  for (const l of [co.company_address, co.company_phone, co.company_email, co.hst_number ? `HST # ${co.hst_number}` : ''].flatMap(v => String(v || '').split('\n')).filter(Boolean).slice(0, 5)) {
    text(l, M + 116, cy, { size: 8.5, color: C.light }); cy -= 11;
  }
  text(doc.kind.toUpperCase(), W - M, H - 62, { font: bold, size: 30, color: C.yellow, align: 'right' });
  text(doc.number, W - M, H - 82, { font: bold, size: 12, color: C.white, align: 'right' });
  // hazard stripe
  page.drawRectangle({ x: 0, y: H - 138, width: W, height: 8, color: C.yellow });
  for (let x = 6; x < W + 10; x += 30) page.drawSvgPath(`M ${x} 0 L ${x + 12} 0 L ${x + 4} 8 L ${x - 8} 8 Z`, { x: 0, y: H - 130, color: C.navy });
  y = H - 168;

  // ---------- client & dates ----------
  label(doc.clientLabel, M, y);
  let ly = y - 18;
  text(doc.client.name, M, ly, { font: bold, size: 13, color: C.ink }); ly -= 15;
  for (const l of [doc.client.address, doc.client.city, doc.client.phone, doc.client.email].filter(Boolean)) { text(l, M, ly, { size: 9.5, color: C.muted }); ly -= 12.5; }
  let dy = y + 6;
  for (const [l, v] of doc.dates) {
    page.drawRectangle({ x: W - M - 210, y: dy - 16, width: 210, height: 20, color: C.navySoft });
    text(l, W - M - 200, dy - 10, { size: 9, color: C.muted });
    text(v, W - M - 10, dy - 10, { font: bold, size: 9.5, color: C.navy, align: 'right' });
    dy -= 24;
  }
  y = Math.min(ly, dy) - 14;

  // ---------- project title ----------
  if (doc.title) {
    const lines = wrap(doc.title, bold, 11.5, W - 2 * M - 30);
    const h = 26 + lines.length * 14;
    page.drawRectangle({ x: M, y: y - h, width: W - 2 * M, height: h, color: C.yellowSoft });
    page.drawRectangle({ x: M, y: y - h, width: 4, height: h, color: C.yellow });
    text('PROJECT', M + 16, y - 14, { font: bold, size: 8, color: C.navy });
    lines.forEach((l, i) => text(l, M + 16, y - 29 - i * 14, { font: bold, size: 11.5, color: C.ink }));
    y -= h + 18;
  }

  // ---------- text sections (scope of work, notes) ----------
  for (const [heading, body] of (doc.sections || []).filter(s => s[1])) {
    ensure(40); label(heading, M, y); y -= 16;
    for (const l of wrap(body, reg, 9.5, W - 2 * M)) { if (ensure(14)) y -= 4; text(l, M, y, { size: 9.5, color: C.ink2 }); y -= 13.5; }
    y -= 10;
  }

  // ---------- line items ----------
  const col = { desc: M + 10, qty: M + 345, unit: M + 435, amt: W - M - 10 };
  const tableHeader = () => {
    page.drawRectangle({ x: M, y: y - 22, width: W - 2 * M, height: 22, color: C.navy });
    text('DESCRIPTION', col.desc, y - 14.5, { font: bold, size: 8, color: C.white });
    text('QTY', col.qty, y - 14.5, { font: bold, size: 8, color: C.white, align: 'right' });
    text('UNIT PRICE', col.unit, y - 14.5, { font: bold, size: 8, color: C.white, align: 'right' });
    text('AMOUNT', col.amt, y - 14.5, { font: bold, size: 8, color: C.white, align: 'right' });
    y -= 22;
  };
  ensure(60); tableHeader();
  (doc.items || []).forEach((it, i) => {
    const lines = wrap(it.description || '', reg, 9.5, 300);
    const h = 10 + lines.length * 12.5;
    if (ensure(h)) tableHeader();
    if (i % 2) page.drawRectangle({ x: M, y: y - h, width: W - 2 * M, height: h, color: C.zebra });
    lines.forEach((l, k) => text(l, col.desc, y - 15 - k * 12.5, { size: 9.5, color: C.ink }));
    text(String(it.qty), col.qty, y - 15, { size: 9.5, align: 'right', color: C.ink });
    text(money(it.unit_price), col.unit, y - 15, { size: 9.5, align: 'right', color: C.ink });
    text(money(it.qty * it.unit_price), col.amt, y - 15, { size: 9.5, align: 'right', color: C.ink });
    page.drawLine({ start: { x: M, y: y - h }, end: { x: W - M, y: y - h }, thickness: 0.6, color: C.line });
    y -= h;
  });

  // ---------- totals ----------
  y -= 14;
  const tx = W - M - 230;
  const row = (l, v, { strong = false, grand = false } = {}) => {
    const h = grand ? 28 : 20;
    if (ensure(h + 4)) y -= 4;
    if (grand) page.drawRectangle({ x: tx, y: y - h + 4, width: 230, height: h, color: C.yellow });
    if (strong) page.drawLine({ start: { x: tx, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 1.5, color: C.navy });
    const f = grand || strong ? bold : reg, size = grand ? 13 : 10, color = grand || strong ? C.navy : C.ink2;
    text(l, tx + 10, y - (grand ? 13 : 10), { font: f, size, color });
    text(v, W - M - 10, y - (grand ? 13 : 10), { font: f, size, color, align: 'right' });
    y -= h + (grand ? 6 : 0);
  };
  row('Subtotal', money(doc.subtotal));
  row(`HST (${doc.tax_rate}%)`, money(doc.tax));
  row('Total', money(doc.total), { grand: true });
  for (const [l, v, strong] of doc.after || []) row(l, v, { strong });
  y -= 14;

  // ---------- terms ----------
  if (doc.terms) {
    ensure(40); label('Terms & conditions', M, y); y -= 15;
    for (const l of wrap(doc.terms, reg, 8, W - 2 * M)) { if (ensure(11)) y -= 4; text(l, M, y, { size: 8, color: C.muted }); y -= 10.5; }
    y -= 10;
  }

  // ---------- acceptance ----------
  if (doc.stamp) {
    ensure(40);
    const ok = doc.stamp.tone === 'ok';
    page.drawRectangle({ x: M, y: y - 28, width: W - 2 * M, height: 28, color: ok ? C.greenBg : C.redBg, borderColor: ok ? C.green : C.red, borderWidth: 0.8 });
    text(doc.stamp.text, M + 12, y - 18, { font: bold, size: 10.5, color: ok ? C.green : C.red });
    y -= 40;
  } else if (doc.signature) {
    ensure(44); y -= 28;
    page.drawLine({ start: { x: M, y }, end: { x: M + 330, y }, thickness: 1, color: C.ink2 });
    page.drawLine({ start: { x: M + 360, y }, end: { x: W - M, y }, thickness: 1, color: C.ink2 });
    text('Client signature', M, y - 12, { size: 8.5, color: C.muted });
    text('Date', M + 360, y - 12, { size: 8.5, color: C.muted });
  }

  // ---------- footer on every page ----------
  const pages = pdf.getPages();
  const contact = [co.company_phone, co.company_email].filter(Boolean).join('   ·   ');
  pages.forEach((p, i) => {
    page = p;
    p.drawRectangle({ x: 0, y: 0, width: W, height: 30, color: C.navy });
    p.drawRectangle({ x: 0, y: 30, width: W, height: 3, color: C.yellow });
    text(`Thank you for choosing ${co.company_name || 'Gravity Contractors'}`, M, 11, { font: bold, size: 8.5, color: C.white });
    text(pages.length > 1 ? `${contact}${contact ? '   ·   ' : ''}Page ${i + 1} of ${pages.length}` : contact, W - M, 11, { size: 8.5, color: C.light, align: 'right' });
  });
  return pdf.save();
}
