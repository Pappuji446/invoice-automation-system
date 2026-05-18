const pdfParse = require("pdf-parse");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const fs = require("fs");

async function testPdfParse() {
    console.log("Generating PDF...");
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([612, 792]);
    page.drawText("HELLO WORLD INVOICE 123", { x: 50, y: 700, size: 12 });
    const pdfBytes = await pdfDoc.save();
    
    console.log("Parsing PDF...");
    try {
        const data = await pdfParse(Buffer.from(pdfBytes));
        console.log("Extracted Text:", JSON.stringify(data.text));
        console.log("Text Length:", data.text.length);
    } catch (err) {
        console.error("Error parsing PDF:", err);
    }
}

testPdfParse();
