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
 * Invoices — Gravity Contractors' own invoice layout: navy company name and gold INVOICE heading, customer and
 * project boxes, a numbered scope-of-work table, payment schedule beside a gold financial summary, a note,
 * numbered terms, and a footer with the invoice number and page count.
 * t: the object made by invoiceTemplate() in core.js (the on-screen invoice uses the same object).
 */
export async function buildInvoicePdf(t) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${t.number} — ${t.company.name}`);
  pdf.setAuthor(t.company.name);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const GOLD = hex('#e0ad00'), BOX = hex('#cfd6df'), HEAD = hex('#f3f6fa'), NOTE = hex('#fff8db'), NOTE_BD = hex('#f0da8a'), NOTE_INK = hex('#7a5a00');
  const L = 52, R = W - 52, CW = R - L;
  const safe = (s, font) => [...String(s ?? '').replace(/\t/g, ' ').replace(/\r/g, '')].map(ch => { if (ch === '\n') return ch; try { font.encodeText(ch); return ch; } catch { return ''; } }).join('');
  const tw = (s, font, size) => font.widthOfTextAtSize(s, size);
  const wrap = (text, font, size, maxW) => {
    const out = [];
    for (const para of safe(text, font).split('\n')) {
      let line = '';
      for (const word of para.split(/ +/)) {
        const t2 = line ? line + ' ' + word : word;
        if (tw(t2, font, size) <= maxW) { line = t2; continue; }
        if (line) out.push(line);
        let w = word; while (tw(w, font, size) > maxW) { let i = w.length; while (i > 1 && tw(w.slice(0, i), font, size) > maxW) i--; out.push(w.slice(0, i)); w = w.slice(i); }
        line = w;
      }
      out.push(line);
    }
    return out;
  };
  let page, y;
  const text = (s, x, yy, { font = reg, size = 10, color = C.ink2, align = 'left' } = {}) => {
    const v = safe(s, font); const dx = align === 'right' ? -tw(v, font, size) : 0;
    page.drawText(v, { x: x + dx, y: yy, size, font, color });
  };
  const newPage = () => { page = pdf.addPage([W, H]); y = H - 50; };
  const ensure = need => { if (y - need < 60) { newPage(); return true; } return false; };
  const bar = (title, color = C.navy) => { page.drawRectangle({ x: L, y: y - 22, width: CW, height: 22, color }); text(title, L + 10, y - 15, { font: bold, size: 10.5, color: C.white }); y -= 22; };

  // ---------- header ----------
  newPage();
  text(t.company.display.toUpperCase(), L, y - 22, { font: bold, size: 24, color: C.navy });
  let hy = y - 40;
  for (const l of wrap(t.company.contactLine, reg, 9.5, 320)) { text(l, L, hy, { size: 9.5, color: C.muted }); hy -= 12; }
  if (t.company.hst) { text(`HST #: ${t.company.hst}`, L, hy, { size: 9.5, color: C.muted }); hy -= 12; }
  text('INVOICE', R, y - 22, { font: bold, size: 26, color: GOLD, align: 'right' });
  let ry = y - 40;
  for (const [lab, val] of t.meta) {
    const vw = tw(safe(val, bold), bold, 10);
    text(val, R, ry, { font: bold, size: 10, color: C.ink, align: 'right' });
    text(`${lab}:`, R - vw - 4, ry, { size: 10, color: C.ink, align: 'right' });
    ry -= 13.5;
  }
  y = Math.min(hy, ry) - 6;
  page.drawRectangle({ x: L, y, width: CW, height: 2, color: C.navy });
  y -= 14;

  // ---------- customer & project boxes ----------
  const boxW = (CW - 16) / 2;
  const boxRows = (rows, labelW) => rows.filter(r => r[1]).map(([lab, val]) => ({ lab, lines: wrap(val, reg, 9.5, boxW - labelW - 20) }));
  const cust = boxRows(t.customer, 64), proj = boxRows(t.project, 72);
  const rowsH = rows => rows.reduce((h, r) => h + Math.max(1, r.lines.length) * 12.5 + 3, 0);
  const boxH = 24 + 10 + Math.max(rowsH(cust), rowsH(proj), 30) + 4;
  ensure(boxH + 10);
  const drawBox = (x, title, rows, labelW) => {
    page.drawRectangle({ x, y: y - boxH, width: boxW, height: boxH, borderColor: BOX, borderWidth: 0.8, color: C.white });
    page.drawRectangle({ x: x + 0.4, y: y - 24, width: boxW - 0.8, height: 23.6, color: HEAD });
    page.drawLine({ start: { x, y: y - 24 }, end: { x: x + boxW, y: y - 24 }, thickness: 0.8, color: BOX });
    text(title, x + 10, y - 16, { font: bold, size: 9.5, color: C.navy });
    let by = y - 24 - 16;
    for (const r of rows) {
      text(`${r.lab}:`, x + 10, by, { font: bold, size: 9.5, color: C.ink });
      r.lines.forEach((l, i) => text(l, x + 10 + labelW, by - i * 12.5, { size: 9.5, color: C.ink2 }));
      by -= Math.max(1, r.lines.length) * 12.5 + 3;
    }
  };
  drawBox(L, 'CUSTOMER DETAILS', cust, 64);
  drawBox(L + boxW + 16, 'PROJECT DETAILS', proj, 72);
  y -= boxH + 12;

  // ---------- scope of work ----------
  const col = { n: L + 14, desc: L + 40, qty: R - 120, total: R - 10 };
  const tableHead = () => {
    bar('DETAILED SCOPE OF WORK & PRICING BREAKDOWN');
    text('#', col.n, y - 15, { font: bold, size: 9, color: C.ink });
    text('ITEM / SERVICE DESCRIPTION', col.desc, y - 15, { font: bold, size: 9, color: C.ink });
    text('QTY', col.qty, y - 15, { font: bold, size: 9, color: C.ink, align: 'right' });
    text('LINE TOTAL', col.total, y - 15, { font: bold, size: 9, color: C.ink, align: 'right' });
    y -= 22; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1.2, color: BOX });
  };
  ensure(80); tableHead();
  t.items.forEach((it, i) => {
    const lines = wrap(it.description, reg, 10, col.qty - col.desc - 40);
    const sub = it.detail ? 1 : 0;
    const h = 9 + (lines.length + sub) * 12.5;
    if (ensure(h)) tableHead();
    text(String(i + 1), col.n, y - 14.5, { size: 10, color: C.ink2 });
    lines.forEach((l, k) => text(l, col.desc, y - 14.5 - k * 12.5, { size: 10, color: C.ink }));
    if (sub) text(it.detail, col.desc, y - 14.5 - lines.length * 12.5, { size: 8.5, color: C.muted });
    text(String(it.qty), col.qty, y - 14.5, { size: 10, color: C.ink2, align: 'right' });
    text(it.lineTotal, col.total, y - 14.5, { size: 10, color: C.ink, align: 'right' });
    y -= h; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 0.7, color: BOX });
  });
  ensure(26);
  const scopeVal = t.scopeTotal;
  text(scopeVal, col.total, y - 17, { font: bold, size: 11, color: C.ink, align: 'right' });
  text('Total Scope Amount:', col.total - tw(scopeVal, bold, 11) - 14, y - 17, { font: bold, size: 11, color: C.ink, align: 'right' });
  y -= 28;

  // ---------- payment schedule + financial summary ----------
  const lw = CW * 0.5 - 6, rw = CW * 0.5 - 6, rx = R - rw;
  const schedRows = t.schedule.map(r => ({ stage: wrap(r[0], bold, 9, 70), pct: r[1], desc: wrap(r[2], reg, 9, lw - 130) }));
  const schedH = 22 + 20 + schedRows.reduce((h, r) => h + Math.max(r.stage.length, r.desc.length) * 11.5 + 12, 0);
  const rowH = t.summary.length > 3 ? 19 : 22;
  const sumH = 22 + t.summary.length * rowH + 26;
  ensure(Math.max(schedH, sumH) + 10);
  const top = y;
  // payment schedule
  page.drawRectangle({ x: L, y: top - schedH, width: lw, height: schedH, borderColor: BOX, borderWidth: 0.8, color: C.white });
  page.drawRectangle({ x: L, y: top - 22, width: lw, height: 22, color: C.navy });
  text('PAYMENT SCHEDULE & STATUS', L + 10, top - 15, { font: bold, size: 10.5, color: C.white });
  let sy = top - 22;
  page.drawRectangle({ x: L + 0.4, y: sy - 20, width: lw - 0.8, height: 20, color: HEAD });
  text('Stage', L + 10, sy - 14, { font: bold, size: 9, color: C.ink }); text('%', L + 92, sy - 14, { font: bold, size: 9, color: C.ink }); text('Description', L + 130, sy - 14, { font: bold, size: 9, color: C.ink });
  sy -= 20; page.drawLine({ start: { x: L, y: sy }, end: { x: L + lw, y: sy }, thickness: 0.8, color: BOX });
  for (const r of schedRows) {
    const h = Math.max(r.stage.length, r.desc.length) * 11.5 + 12;
    r.stage.forEach((l, k) => text(l, L + 10, sy - 15 - k * 11.5, { font: bold, size: 9, color: C.ink }));
    text(r.pct, L + 92, sy - 15, { size: 9, color: C.ink2 });
    r.desc.forEach((l, k) => text(l, L + 130, sy - 15 - k * 11.5, { size: 9, color: C.ink2 }));
    sy -= h;
  }
  // financial summary
  page.drawRectangle({ x: rx, y: top - sumH, width: rw, height: sumH, borderColor: BOX, borderWidth: 0.8, color: C.white });
  page.drawRectangle({ x: rx, y: top - 22, width: rw, height: 22, color: GOLD });
  text('FINANCIAL SUMMARY', rx + 10, top - 15, { font: bold, size: 10.5, color: C.white });
  let fy = top - 22;
  for (const [lab, val] of t.summary) {
    text(lab, rx + 10, fy - rowH + 7, { size: 10, color: C.ink2 }); text(val, rx + rw - 12, fy - rowH + 7, { size: 10, color: C.ink2, align: 'right' });
    fy -= rowH; page.drawLine({ start: { x: rx, y: fy }, end: { x: rx + rw, y: fy }, thickness: 0.5, color: hex('#eceff3') });
  }
  page.drawRectangle({ x: rx, y: fy - 26, width: rw, height: 26, color: C.navy });
  text(t.grand[0], rx + 10, fy - 17, { font: bold, size: 11.5, color: C.white });
  text(t.grand[1], rx + rw - 12, fy - 17, { font: bold, size: 11.5, color: C.white, align: 'right' });
  y = top - Math.max(schedH, sumH) - 12;

  // ---------- note ----------
  if (t.note) {
    const lines = wrap(`Note: ${t.note}`, reg, 9, CW - 24);
    const h = lines.length * 12 + 14;
    ensure(h + 10);
    page.drawRectangle({ x: L, y: y - h, width: CW, height: h, color: NOTE, borderColor: NOTE_BD, borderWidth: 0.8 });
    lines.forEach((l, i) => {
      const ly = y - 17 - i * 12;
      if (i === 0) { text('Note:', L + 12, ly, { font: bold, size: 9, color: NOTE_INK }); text(l.slice(5), L + 12 + tw('Note:', bold, 9), ly, { size: 9, color: NOTE_INK }); }
      else text(l, L + 12, ly, { size: 9, color: NOTE_INK });
    });
    y -= h + 12;
  }

  // ---------- terms ----------
  if (t.terms.length) {
    const termLines = t.terms.map((term, i) => wrap(term, reg, 8.5, CW - 48).map((l, k) => [k === 0 ? `${i + 1}.` : '', l]));
    ensure(22 + 12 + termLines[0].length * 11.5);
    bar('TERMS & CONDITIONS');
    let boxTop = y;
    const closeBox = bottom => page.drawRectangle({ x: L, y: bottom, width: CW, height: boxTop - bottom, borderColor: BOX, borderWidth: 0.8 });
    y -= 8;
    for (const tl of termLines) {
      for (const [num, l] of tl) {
        if (y - 11.5 < 60) { closeBox(y - 4); newPage(); boxTop = y; y -= 8; }
        if (num) text(num, L + 14, y - 9, { size: 8.5, color: C.ink2 });
        text(l, L + 28, y - 9, { size: 8.5, color: C.ink2 });
        y -= 11.5;
      }
    }
    closeBox(y - 6); y -= 6;
  }

  // ---------- footer on every page ----------
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    page = p;
    p.drawLine({ start: { x: L, y: 48 }, end: { x: R, y: 48 }, thickness: 0.8, color: BOX });
    text(`${t.company.display} — Invoice ${t.number}`, L, 32, { size: 9, color: C.muted });
    text(`Page ${i + 1} of ${pages.length}`, R, 32, { size: 9, color: C.muted, align: 'right' });
  });
  return pdf.save();
}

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
