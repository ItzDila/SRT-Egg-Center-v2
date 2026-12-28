import { jsPDF } from 'jspdf'
import type { PaymentReceipt, StatementEntry } from '../types/collections'
import { formatColomboDateTime, formatLkr, type Customer } from '../types/masterData'

export function buildPaymentReceiptPdf(receipt: PaymentReceipt): jsPDF {
  // A5 portrait: 148mm x 210mm
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' })
  const margin = 12
  const rightX = 148 - margin
  let y = 16

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('SRT Egg Center', margin, y)

  doc.setFontSize(12)
  doc.text('Payment Receipt', rightX, y, { align: 'right' })
  y += 6

  doc.setDrawColor(138, 44, 23)
  doc.setLineWidth(0.6)
  doc.line(margin, y, rightX, y)
  y += 8

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(`Receipt No: ${receipt.receipt_number}`, margin, y)
  doc.text(`Date: ${formatColomboDateTime(receipt.paid_at)}`, rightX, y, { align: 'right' })
  y += 6

  doc.text(`Received by: ${receipt.received_by_name}`, margin, y)
  if (receipt.status === 'voided') {
    doc.setFont('helvetica', 'bold')
    doc.text('VOIDED', rightX, y, { align: 'right' })
    doc.setFont('helvetica', 'normal')
  }
  y += 8

  doc.setFont('helvetica', 'bold')
  doc.text(`Customer: ${receipt.customer_name}`, margin, y)
  y += 5
  doc.setFont('helvetica', 'normal')
  if (receipt.customer_phone) {
    doc.text(`Phone: ${receipt.customer_phone}`, margin, y)
    y += 5
  }
  if (receipt.customer_address) {
    doc.text(`Address: ${receipt.customer_address}`, margin, y)
    y += 5
  }
  y += 5

  // Summary box
  doc.setFillColor(255, 243, 237)
  doc.rect(margin, y, 148 - margin * 2, 34, 'F')
  let boxY = y + 7

  doc.setFontSize(10.5)
  doc.text('Previous Balance:', margin + 4, boxY)
  doc.text(formatLkr(receipt.previous_balance), rightX - 4, boxY, { align: 'right' })
  boxY += 7

  doc.setFont('helvetica', 'bold')
  doc.text('Amount Paid:', margin + 4, boxY)
  doc.text(formatLkr(receipt.amount), rightX - 4, boxY, { align: 'right' })
  boxY += 7

  doc.setFont('helvetica', 'normal')
  const methodLabel =
    receipt.method === 'cheque'
      ? `Cheque (${receipt.reference}${receipt.cheque_date ? `, ${receipt.cheque_date}` : ''})`
      : receipt.method === 'bank'
      ? `Bank${receipt.reference ? ` (${receipt.reference})` : ''}`
      : 'Cash'
  doc.text(`Method: ${methodLabel}`, margin + 4, boxY)
  boxY += 8

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11.5)
  doc.text('Remaining Balance:', margin + 4, boxY)
  doc.text(formatLkr(receipt.new_balance), rightX - 4, boxY, { align: 'right' })

  y += 42
  if (receipt.note) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.text(`Note: ${receipt.note}`, margin, y)
  }

  const sigY = 178
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.line(margin, sigY, margin + 48, sigY)
  doc.text('Customer Signature', margin, sigY + 4.5)

  doc.line(rightX - 48, sigY, rightX, sigY)
  doc.text('Received By', rightX - 48, sigY + 4.5)

  return doc
}

export function downloadPaymentPdf(receipt: PaymentReceipt): void {
  buildPaymentReceiptPdf(receipt).save(`${receipt.receipt_number}.pdf`)
}

export async function sharePaymentPdf(receipt: PaymentReceipt): Promise<'shared' | 'downloaded'> {
  const doc = buildPaymentReceiptPdf(receipt)
  const blob = doc.output('blob')
  const file = new File([blob], `${receipt.receipt_number}.pdf`, { type: 'application/pdf' })

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      title: `Payment Receipt ${receipt.receipt_number}`,
      text: `${receipt.customer_name} - Paid ${formatLkr(receipt.amount)}`,
      files: [file],
    })
    return 'shared'
  }

  doc.save(`${receipt.receipt_number}.pdf`)
  return 'downloaded'
}

export function downloadCustomerStatementPdf(
  customer: Customer,
  entries: StatementEntry[],
  currentBalance: number
): void {
  // A4 portrait: 210mm x 297mm
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const margin = 14
  const rightX = 210 - margin
  let y = 16

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('SRT Egg Center', margin, y)
  doc.setFontSize(12)
  doc.text('Customer Statement', rightX, y, { align: 'right' })
  y += 6

  doc.setDrawColor(138, 44, 23)
  doc.setLineWidth(0.6)
  doc.line(margin, y, rightX, y)
  y += 7

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(customer.name, margin, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.text(`Opening Balance: ${formatLkr(customer.opening_balance)}`, rightX, y, { align: 'right' })
  y += 5
  if (customer.phone || customer.address) {
    doc.text([customer.phone, customer.address].filter(Boolean).join(' • '), margin, y)
  }
  doc.setFont('helvetica', 'bold')
  doc.text(`Current Balance: ${formatLkr(currentBalance)}`, rightX, y, { align: 'right' })
  y += 8

  // Table header
  doc.setFillColor(255, 243, 237)
  doc.rect(margin, y, 210 - margin * 2, 7, 'F')
  doc.setFontSize(9)
  doc.text('Date', margin + 2, y + 4.8)
  doc.text('Ref', 52, y + 4.8)
  doc.text('Details', 82, y + 4.8)
  doc.text('Delivery', 142, y + 4.8, { align: 'right' })
  doc.text('Paid', 168, y + 4.8, { align: 'right' })
  doc.text('Balance', rightX - 2, y + 4.8, { align: 'right' })
  y += 9

  doc.setFont('helvetica', 'normal')
  for (const e of entries) {
    if (y > 275) {
      doc.addPage()
      y = 18
    }
    const label = e.status === 'voided' ? `${e.description} (VOID)` : e.description
    doc.text(formatColomboDateTime(e.entry_at), margin + 2, y)
    doc.text(e.ref_number, 52, y)
    doc.text(label.slice(0, 28), 82, y)
    doc.text(e.debit > 0 ? formatLkr(e.debit) : '-', 142, y, { align: 'right' })
    doc.text(e.credit > 0 ? formatLkr(e.credit) : '-', 168, y, { align: 'right' })
    doc.text(formatLkr(e.running_balance), rightX - 2, y, { align: 'right' })
    y += 6
  }

  doc.save(`${customer.name.replace(/\s+/g, '_')}_Statement.pdf`)
}
