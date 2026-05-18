const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");
const { PDFDocument, StandardFonts } = require("pdf-lib");

async function testPdfJs() {
    console.log("Generating PDF...");
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    page.drawText("HELLO WORLD INVOICE 123 DATE: 2026-05-01", { x: 50, y: 700, size: 12 });
    const pdfBytes = await pdfDoc.save();
    
    console.log("Parsing PDF with pdfjs-dist...");
    try {
        const data = new Uint8Array(pdfBytes);
        const loadingTask = pdfjsLib.getDocument({
            data,
            useSystemFonts: true,
            disableFontFace: true
        });
        const pdf = await loadingTask.promise;
        console.log("Pages:", pdf.numPages);
        
        let fullText = "";
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const content = await page.getTextContent();
            const pageText = content.items.map((item) => item.str).join(" ");
            fullText += pageText + "\n";
        }
        
        console.log("Extracted Text:", JSON.stringify(fullText));
        console.log("Text Length:", fullText.length);
    } catch (err) {
        console.error("Error parsing PDF:", err);
    }
}

testPdfJs();
