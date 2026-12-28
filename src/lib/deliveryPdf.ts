import { jsPDF } from 'jspdf'
import type { DeliveryReceipt } from '../types/deliveries'
import { formatColomboDateTime, formatLkr, formatQty } from '../types/masterData'

export function buildDeliveryPdf(
  receipt: DeliveryReceipt,
  options?: { isPendingOffline?: boolean }
): jsPDF {
  // A5 portrait: 148mm x 210mm
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' })
  const margin = 12
  const pageWidth = 148
  const rightX = pageWidth - margin
  let y = 14

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('SRT Egg Center', margin, y)

  doc.setFontSize(12)
  doc.text('Delivery Note', rightX, y, { align: 'right' })
  y += 6

  doc.setDrawColor(23, 97, 63)
  doc.setLineWidth(0.6)
  doc.line(margin, y, rightX, y)
  y += 6

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)

  doc.text(`No: ${receipt.delivery_number}`, margin, y)
  doc.text(`Date: ${formatColomboDateTime(receipt.delivered_at)}`, rightX, y, { align: 'right' })
  y += 5

  doc.text(`Delivered by: ${receipt.delivered_by_name}`, margin, y)
  if (options?.isPendingOffline) {
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(180, 83, 9)
    doc.text('PENDING (OFFLINE)', rightX, y, { align: 'right' })
    doc.setTextColor(0, 0, 0)
    doc.setFont('helvetica', 'normal')
  } else if (receipt.status === 'voided') {
    doc.setFont('helvetica', 'bold')
    doc.text('VOIDED', rightX, y, { align: 'right' })
    doc.setFont('helvetica', 'normal')
  }
  y += 7

  // Customer block
  doc.setFont('helvetica', 'bold')
  doc.text(`Customer: ${receipt.customer_name}`, margin, y)
  y += 4.5
  doc.setFont('helvetica', 'normal')
  if (receipt.customer_phone) {
    doc.text(`Phone: ${receipt.customer_phone}`, margin, y)
    y += 4.5
  }
  if (receipt.customer_address) {
    const addrLines = doc.splitTextToSize(`Address: ${receipt.customer_address}`, pageWidth - margin * 2)
    doc.text(addrLines, margin, y)
    y += addrLines.length * 4.5
  }
  y += 3

  // Table header
  doc.setFillColor(240, 246, 243)
  doc.rect(margin, y, pageWidth - margin * 2, 7, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  const colItem = margin + 2
  const colQty = 76
  const colPrice = 104
  const colAmt = rightX - 2

  doc.text('Item', colItem, y + 4.8)
  doc.text('Qty', colQty, y + 4.8, { align: 'right' })
  doc.text('Unit Price', colPrice, y + 4.8, { align: 'right' })
  doc.text('Amount', colAmt, y + 4.8, { align: 'right' })
  y += 9

  // Items
  doc.setFont('helvetica', 'normal')
  for (const item of receipt.items) {
    doc.text(item.product_name, colItem, y)
    doc.text(formatQty(item.qty, item.unit), colQty, y, { align: 'right' })
    doc.text(formatLkr(item.unit_price), colPrice, y, { align: 'right' })
    doc.text(formatLkr(item.line_total), colAmt, y, { align: 'right' })
    y += 6
  }

  doc.setDrawColor(180)
  doc.setLineWidth(0.3)
  doc.line(margin, y, rightX, y)
  y += 6

  // Totals & Balances (historical snapshot stored at delivery time)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Delivery Total:', 84, y)
  doc.text(formatLkr(receipt.total), colAmt, y, { align: 'right' })
  y += 5.5

  doc.setFont('helvetica', 'normal')
  doc.text('Previous Balance:', 84, y)
  doc.text(formatLkr(receipt.previous_balance), colAmt, y, { align: 'right' })
  y += 5.5

  doc.setFont('helvetica', 'bold')
  doc.text('New Balance:', 84, y)
  doc.text(formatLkr(receipt.new_balance), colAmt, y, { align: 'right' })
  y += 18

  // Signature lines
  const sigY = Math.max(y, 178)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.line(margin, sigY, margin + 48, sigY)
  doc.text('Customer Signature', margin, sigY + 4.5)

  doc.line(rightX - 48, sigY, rightX, sigY)
  doc.text('Driver Signature', rightX - 48, sigY + 4.5)

  return doc
}

export function downloadDeliveryPdf(
  receipt: DeliveryReceipt,
  options?: { isPendingOffline?: boolean }
): void {
  const doc = buildDeliveryPdf(receipt, options)
  doc.save(`${receipt.delivery_number}.pdf`)
}

export async function shareDeliveryPdf(
  receipt: DeliveryReceipt,
  options?: { isPendingOffline?: boolean }
): Promise<'shared' | 'downloaded'> {
  const doc = buildDeliveryPdf(receipt, options)
  const blob = doc.output('blob')
  const file = new File([blob], `${receipt.delivery_number}.pdf`, { type: 'application/pdf' })

  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      title: `Delivery Note ${receipt.delivery_number}`,
      text: `${receipt.customer_name} - Total ${formatLkr(receipt.total)}`,
      files: [file],
    })
    return 'shared'
  }

  doc.save(`${receipt.delivery_number}.pdf`)
  return 'downloaded'
}
