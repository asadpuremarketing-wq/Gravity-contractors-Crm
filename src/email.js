// Branded emails (quotes, invoices, test message). Built with tables and inline styles — the only layout that
// renders reliably in Gmail, Outlook and phone mail apps. The logo is embedded (cid:gc-logo), so it shows
// even when the mail app blocks remote images.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAVY = '#1e3756', YELLOW = '#fdd403', FONT = "font-family:Arial,Helvetica,sans-serif;";

/**
 * { company, preheader, heading, message (plain text, the sender's own words), summary: [[label, value, strong]],
 *   button: {label, url} | null, attachmentName }
 * returns { html, text }
 */
export function brandedEmail({ company: co, preheader = '', heading, message = '', summary = [], button = null, attachmentName = '' }) {
  const name = co.company_name || 'Gravity Contractors Ltd.';
  const paras = String(message).trim().split(/\n{2,}/).map(p => `<p style="margin:0 0 14px;${FONT}font-size:15px;line-height:1.6;color:#374151">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const rows = summary.map(([l, v, strong]) => strong
    ? `<tr><td style="padding:12px 16px;background:${YELLOW};${FONT}font-size:16px;font-weight:bold;color:${NAVY}">${esc(l)}</td><td align="right" style="padding:12px 16px;background:${YELLOW};${FONT}font-size:16px;font-weight:bold;color:${NAVY}">${esc(v)}</td></tr>`
    : `<tr><td style="padding:9px 16px;border-bottom:1px solid #e5e7eb;${FONT}font-size:14px;color:#6b7280">${esc(l)}</td><td align="right" style="padding:9px 16px;border-bottom:1px solid #e5e7eb;${FONT}font-size:14px;font-weight:bold;color:${NAVY}">${esc(v)}</td></tr>`).join('');
  const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px"><tr><td style="background:${YELLOW};border-radius:8px">
      <a href="${esc(button.url)}" style="display:inline-block;padding:14px 28px;${FONT}font-size:16px;font-weight:bold;color:${NAVY};text-decoration:none">${esc(button.label)}</a></td></tr></table>` : '';
  const contact = [co.company_phone, co.company_email].filter(Boolean).map(esc).join(' &nbsp;·&nbsp; ');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#eef1f5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5"><tr><td align="center" style="padding:24px 12px">
 <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
  <tr><td style="background:${NAVY};padding:22px 26px">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td width="76" valign="middle"><div style="background:#ffffff;border-radius:10px;width:68px;height:68px;text-align:center"><img src="cid:gc-logo" width="64" height="64" alt="${esc(name)}" style="display:block;margin:0 auto;padding-top:2px;border:0"></div></td>
    <td valign="middle" style="padding-left:14px;${FONT}font-size:19px;font-weight:bold;color:#ffffff">${esc(name)}</td>
   </tr></table></td></tr>
  <tr><td style="height:6px;background:${YELLOW};font-size:0;line-height:0">&nbsp;</td></tr>
  <tr><td style="padding:28px 28px 8px">
   <h1 style="margin:0 0 18px;${FONT}font-size:22px;line-height:1.3;color:${NAVY}">${esc(heading)}</h1>
   ${paras}
   ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;background:#f6f8fb;border-radius:8px;overflow:hidden">${rows}</table>` : ''}
   ${btn}
   ${attachmentName ? `<p style="margin:16px 0 0;${FONT}font-size:13px;color:#6b7280">The full document is attached as a PDF: <b style="color:${NAVY}">${esc(attachmentName)}</b></p>` : ''}
  </td></tr>
  <tr><td style="padding:22px 28px 26px"><p style="margin:0;${FONT}font-size:14px;color:#374151">Thank you,<br><b style="color:${NAVY}">${esc(name)}</b></p></td></tr>
  <tr><td style="background:${NAVY};border-top:4px solid ${YELLOW};padding:16px 28px;${FONT}font-size:12px;line-height:1.6;color:#c9d4e3">
   <b style="color:#ffffff">${esc(name)}</b>${contact ? `<br>${contact}` : ''}${co.company_address ? `<br>${esc(co.company_address).replace(/\n/g, ', ')}` : ''}${co.hst_number ? `<br>HST # ${esc(co.hst_number)}` : ''}
  </td></tr>
 </table>
</td></tr></table></body></html>`;
  const text = [heading, '', String(message).trim(), '', ...summary.map(([l, v]) => `${l}: ${v}`), button ? `\n${button.label}: ${button.url}` : '', attachmentName ? `\nAttached: ${attachmentName}` : '', '', `Thank you,`, name, [co.company_phone, co.company_email].filter(Boolean).join(' · ')].join('\n');
  return { html, text };
}
