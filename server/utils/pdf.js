const PDFDocument = require('pdfkit');
const { formatPaise } = require('./math');

function streamInvoicePdf(res, { company, invoice, customer, lines }) {
  const doc = new PDFDocument({ margin: 40, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${invoice.invoice_no.replace(/\//g, '-')}.pdf"`);
  doc.pipe(res);

  // Header
  doc.fontSize(16).font('Helvetica-Bold').text(company.name, { align: 'left' });
  doc.fontSize(9).font('Helvetica').text(company.address);
  doc.text(`GSTIN: ${company.gstin}   |   State: ${company.state_name} (${company.state_code})   |   Phone: ${company.phone || ''}`);
  doc.moveDown(0.5);
  doc.moveTo(40, doc.y).lineTo(555, doc.y).stroke();
  doc.moveDown(0.5);

  // Title & Meta
  doc.fontSize(13).font('Helvetica-Bold').text('TAX INVOICE', { align: 'center' });
  doc.moveDown(0.4);

  const topY = doc.y;
  doc.fontSize(9).font('Helvetica-Bold').text('Bill To:', 40, topY);
  doc.font('Helvetica').text(customer.name, 40, topY + 13);
  doc.text(customer.address || '', 40, topY + 25, { width: 250 });
  doc.text(`GSTIN: ${customer.gstin || 'Unregistered'}`, 40, doc.y + 2);
  doc.text(`State: ${customer.state_name} (${customer.state_code})`, 40, doc.y + 2);

  doc.font('Helvetica-Bold').text(`Invoice No: ${invoice.invoice_no}`, 330, topY);
  doc.font('Helvetica').text(`Date: ${invoice.invoice_date}`, 330, topY + 13);
  doc.text(`Place of Supply: ${invoice.place_of_supply_state} (${invoice.place_of_supply_code})`, 330, topY + 25);
  doc.text(`Supply Type: ${invoice.is_interstate ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}`, 330, topY + 37);
  doc.text(`Status: ${invoice.status}`, 330, topY + 49);

  doc.y = Math.max(doc.y, topY + 75);
  doc.moveDown(0.5);

  // Table Header
  const tableTop = doc.y;
  doc.rect(40, tableTop, 515, 20).fill('#f1f5f9').stroke('#cbd5e1');
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.5);
  doc.text('#', 46, tableTop + 6);
  doc.text('Product / HSN', 66, tableTop + 6);
  doc.text('Qty', 235, tableTop + 6, { width: 40, align: 'right' });
  doc.text('Rate', 280, tableTop + 6, { width: 55, align: 'right' });
  doc.text('Taxable', 340, tableTop + 6, { width: 65, align: 'right' });
  doc.text('GST', 410, tableTop + 6, { width: 65, align: 'right' });
  doc.text('Total', 480, tableTop + 6, { width: 70, align: 'right' });

  let rowY = tableTop + 24;
  doc.font('Helvetica').fontSize(8.5);
  lines.forEach((line, idx) => {
    const gstAmt = line.cgst_paise + line.sgst_paise + line.igst_paise;
    const gstPct = (line.gst_rate_bps / 100).toFixed(1) + '%';
    doc.text(String(idx + 1), 46, rowY);
    doc.text(`${line.item_name} (HSN: ${line.hsn_code || '-'})`, 66, rowY, { width: 165 });
    doc.text(`${line.qty_packets} pkt`, 235, rowY, { width: 40, align: 'right' });
    doc.text(formatPaise(line.unit_price_paise), 280, rowY, { width: 55, align: 'right' });
    doc.text(formatPaise(line.taxable_paise), 340, rowY, { width: 65, align: 'right' });
    doc.text(`${formatPaise(gstAmt)} (${gstPct})`, 410, rowY, { width: 65, align: 'right' });
    doc.text(formatPaise(line.total_paise), 480, rowY, { width: 70, align: 'right' });
    rowY += 22;
  });

  doc.moveTo(40, rowY + 4).lineTo(555, rowY + 4).stroke();
  rowY += 14;

  // Totals
  const sumX = 340;
  doc.font('Helvetica').fontSize(9);
  doc.text('Taxable Value:', sumX, rowY);
  doc.text(formatPaise(invoice.taxable_paise), 460, rowY, { width: 90, align: 'right' });
  rowY += 15;

  if (invoice.is_interstate) {
    doc.text('IGST:', sumX, rowY);
    doc.text(formatPaise(invoice.igst_paise), 460, rowY, { width: 90, align: 'right' });
    rowY += 15;
  } else {
    doc.text('CGST:', sumX, rowY);
    doc.text(formatPaise(invoice.cgst_paise), 460, rowY, { width: 90, align: 'right' });
    rowY += 15;
    doc.text('SGST:', sumX, rowY);
    doc.text(formatPaise(invoice.sgst_paise), 460, rowY, { width: 90, align: 'right' });
    rowY += 15;
  }

  doc.font('Helvetica-Bold').fontSize(10.5);
  doc.text('Invoice Total:', sumX, rowY);
  doc.text(formatPaise(invoice.total_paise), 460, rowY, { width: 90, align: 'right' });
  rowY += 18;

  doc.font('Helvetica').fontSize(9);
  doc.text('Amount Paid:', sumX, rowY);
  doc.text(formatPaise(invoice.paid_paise), 460, rowY, { width: 90, align: 'right' });
  rowY += 15;

  doc.font('Helvetica-Bold').text('Balance Due:', sumX, rowY);
  doc.text(formatPaise(invoice.total_paise - invoice.paid_paise), 460, rowY, { width: 90, align: 'right' });

  doc.moveDown(3);
  doc.fontSize(8).font('Helvetica').fillColor('#64748b')
    .text(`For ${company.name}`, 40, rowY + 40)
    .text('Authorised Signatory', 40, rowY + 65);

  doc.end();
}

module.exports = { streamInvoicePdf };
