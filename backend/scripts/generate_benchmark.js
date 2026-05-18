const fs = require('fs');

const data = JSON.parse(fs.readFileSync('scratch/extracted_pdfs.json'));

const poMap = new Map();
const mapping = {};
const metadata = {
  totalInvoices: 25,
  categories: {
    exactMatch: 0,
    vendorAlias: 0,
    amountMismatch: 0,
    reviewTrigger: 0
  }
};

let i = 0;
for (const [filename, text] of Object.entries(data)) {
  const isReviewTrigger = text.includes('$0.00Total:');
  
  let poNum = `PO-BM-${(i+1).toString().padStart(3, '0')}`;
  const orderIdMatch = text.match(/Order ID :\s*([A-Z0-9-]+)/);
  if (orderIdMatch) {
      poNum = orderIdMatch[1];
  }
  
  let vendor = "SuperStore";
  let amount = 0;
  
  if (!isReviewTrigger) {
    const amountMatch = text.match(/Balance Due:\s*\n*ItemQuantityRateAmount\n[\s\S]*Total:\s*\n*Terms:\nOrder ID :.*\$([0-9,.]+)/) || text.match(/\$([0-9,.]+)\nSubtotal/);
    if (amountMatch) {
      amount = parseFloat(amountMatch[1].replace(/,/g, ''));
    } else {
        // Fallback for amount extraction
        const lines = text.split('\n');
        for(let j=lines.length-1; j>=0; j--){
            if (lines[j].includes('Total:')){
                const amtStr = lines[j].match(/\$([0-9,.]+)/);
                if (amtStr) amount = parseFloat(amtStr[1].replace(/,/g, ''));
                break;
            }
        }
        if (amount === 0) {
            // Find Balance Due
            const bdMatch = text.match(/\$([0-9,.]+)\nDate:/);
            if (bdMatch) amount = parseFloat(bdMatch[1].replace(/,/g, ''));
        }
    }
  }

  let poVendor = vendor;
  let poAmount = amount;
  let category = '';

  if (isReviewTrigger) {
    category = 'review-trigger';
    poAmount = 1000; // PO expects something, but invoice is empty
    metadata.categories.reviewTrigger++;
  } else if (i % 4 === 0) {
    category = 'vendor-alias';
    poVendor = "S-STORE INC";
    metadata.categories.vendorAlias++;
  } else if (i % 4 === 1) {
    category = 'amount-mismatch';
    poAmount = amount + 50.0;
    metadata.categories.amountMismatch++;
  } else {
    category = 'exact-match';
    metadata.categories.exactMatch++;
  }

  if (poMap.has(poNum)) {
    const existing = poMap.get(poNum);
    if (category === 'exact-match' || category === 'vendor-alias') {
      existing.poVendor = poVendor;
      existing.poAmount = poAmount;
    }
  } else {
    poMap.set(poNum, { poNum, poVendor, poAmount, date: "2012-01-01" });
  }

  mapping[filename] = { poNum, category, expectedAmount: amount, expectedVendor: vendor };
  i++;
}

// Write PO CSV
let csv = "poNumber,vendor,amount,date\n";
for (const po of poMap.values()) {
  csv += `${po.poNum},"${po.poVendor}",${po.poAmount},${po.date}\n`;
}
fs.writeFileSync('po_registry.csv', csv);

// Write mappings and metadata
fs.writeFileSync('invoice_to_po_mapping.json', JSON.stringify(mapping, null, 2));
fs.writeFileSync('benchmark_metadata.json', JSON.stringify(metadata, null, 2));

console.log('Benchmark assets generated.');

