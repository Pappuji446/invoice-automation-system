import { decide } from "../utils/validation";
import dataset from "./accuracy_dataset.json";

async function runAccuracyAudit() {
  console.log("📊 STARTING VALERON ACCURACY AUDIT");
  console.log("----------------------------------");

  let total = 0;
  let passed = 0;
  let failures = [];

  for (const item of dataset) {
    total++;
    
    // Prepare input for decision engine
    const input = {
      extracted: {
        invoiceNumber: item.invoice.invoiceNumber,
        vendor: item.invoice.vendor,
        amount: item.invoice.totalAmount,
        poNumber: item.invoice.poNumber,
        invoiceDate: "2024-01-01" // Mock date
      },
      candidates: [
        {
          poNumber: item.po.poNumber,
          vendor: item.po.vendor,
          amount: item.po.totalAmount
        }
      ]
    };

    const result = decide(input as any);

    const isMatch = result.status === item.expected;
    
    if (isMatch) {
      passed++;
      console.log(`✅ Case ${total}: Match [${item.expected}] - ${item.reason}`);
    } else {
      failures.push({
        case: total,
        expected: item.expected,
        actual: result.status,
        reason: item.reason,
        engineExplanation: result.explanation
      });
      console.log(`❌ Case ${total}: Mismatch! Expected ${item.expected}, got ${result.status}`);
      console.log(`   Logic: ${result.explanation}`);
    }
  }

  const accuracy = (passed / total * 100).toFixed(1);
  
  console.log("\n----------------------------------");
  console.log(`🏁 AUDIT COMPLETE`);
  console.log(`📈 Accuracy Rate: ${accuracy}% (${passed}/${total})`);
  
  if (failures.length > 0) {
    console.log("\n⚠️ FAILURES DETECTED:");
    failures.forEach(f => {
      console.log(`   [Case ${f.case}] Exp: ${f.expected}, Act: ${f.actual} | ${f.reason}`);
      console.log(`   Trace: ${f.engineExplanation}`);
    });
  }

  if (Number(accuracy) >= 90) {
    console.log("\n🌟 ACCURACY WITHIN PRODUCTION TOLERANCE (>=90%)");
  } else {
    console.log("\n🔴 ACCURACY BELOW PRODUCTION THRESHOLD. TUNING REQUIRED.");
  }
}

runAccuracyAudit();
