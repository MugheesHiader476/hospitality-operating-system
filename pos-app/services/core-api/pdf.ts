import PDFDocument from 'pdfkit'
import type {PdfRenderer} from '../../packages/pos-core/reportService'

// The same repeatable-read report backs both the desktop print template and HTTP PDF.
export const renderPdf:PdfRenderer=async report=>{
  if(report.sales.length>5000 || report.products.length>5000) throw Error('Reduce date range')
  const pdf=new PDFDocument({size:'A4',margin:44,info:{Title:'Sales report'}})
  const chunks:Buffer[]=[]
  const done=new Promise<Buffer>((resolve,reject)=>{
    pdf.on('data',chunk=>chunks.push(chunk))
    pdf.on('end',()=>resolve(Buffer.concat(chunks)))
    pdf.on('error',reject)
  })
  try {
    pdf.font(process.env.POS_REPORT_FONT??'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
    const money=(amount:number)=>amount.toFixed(2)
    function section(title:string,labels:string,rows:string[][]){
      if(pdf.y>690)pdf.addPage()
      pdf.moveDown().fontSize(14).fillColor('#155a45').text(title)
      pdf.fontSize(9).fillColor('#506273').text(labels).moveDown(0.4)
      pdf.fillColor('#132634')
      for(const row of rows)pdf.text(row.join('    ·    '),{paragraphGap:4})
      if(!rows.length)pdf.text('No records')
    }
    pdf.fontSize(11).fillColor('#155a45').text(report.settings.ShopName)
    pdf.fontSize(23).fillColor('#132634').text('Sales report')
    pdf.fontSize(10).text(report.startDate+' to '+report.endDate+'    /    PKR    /    '+report.generatedAt)
    const s=report.summary
    section('Summary','Transactions    /    Net revenue    /    Collected    /    Outstanding    /    Gross profit',
      [[String(s.transactionCount),money(s.netRevenue),money(s.collectedAmount),money(s.outstandingAmount),money(s.grossProfit)]])
    section('Daily sales','Date    /    Transactions    /    Net revenue    /    Tax    /    Discount',
      report.daily.map(r=>[r.date,r.transactionCount,money(r.netRevenue),money(r.totalTax),money(r.totalDiscount)]))
    section('Products','Product    /    Units    /    Revenue    /    Gross profit',
      report.products.map(r=>[r.productName,r.totalQuantitySold,money(r.totalRevenue),money(r.grossProfit)]))
    section('Cashiers','Cashier    /    Collected    /    Outstanding',
      report.cashiers.map(r=>[r.cashierName,money(r.collectedAmount),money(r.outstandingAmount)]))
    section('Payments','Method    /    Count    /    Amount',
      report.payments.map(r=>[r.paymentMethod,r.paymentCount,money(r.totalAmount)]))
    section('Invoices','Invoice    /    Date    /    Cashier    /    Total    /    Collected    /    Outstanding',
      report.sales.map(r=>[r.invoiceNumber,r.saleDate,r.cashierName,money(r.netTotal),money(r.collectedAmount),money(r.amountDue)]))
    pdf.end()
  } catch(error) {
    pdf.destroy(error instanceof Error?error:new Error('Report rendering failed'))
  }
  return done
}
