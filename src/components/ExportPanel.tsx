/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { 
  Download, 
  FileCode, 
  BookOpen, 
  Layers, 
  Settings, 
  Check, 
  Loader2, 
  Info,
  Text,
  Compass
} from "lucide-react";
import { DocumentPage, ExportSettings, OCRBlock, BoundingBox } from "../types";
import { jsPDF } from "jspdf";
import JSZip from "jszip";

// Helper to crop an image from the raw base64 data to get just the segmented illustration
const cropBlockImage = (imageSrc: string, box: { ymin: number; xmin: number; ymax: number; xmax: number }): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(imageSrc);
          return;
        }

        // Convert percentages (0-100) to pixel dimensions
        const x = (box.xmin / 100) * img.width;
        const y = (box.ymin / 100) * img.height;
        const w = ((box.xmax - box.xmin) / 100) * img.width;
        const h = ((box.ymax - box.ymin) / 100) * img.height;

        // Ensure safe widths/heights
        const targetW = Math.max(1, Math.round(w));
        const targetH = Math.max(1, Math.round(h));

        canvas.width = targetW;
        canvas.height = targetH;

        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, targetW, targetH);

        ctx.drawImage(img, x, y, targetW, targetH, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL("image/jpeg", 0.95)); // high quality jpeg crop
      } catch (e) {
        console.error("Failed to crop block image:", e);
        resolve(imageSrc); // Fallback to raw if fails
      }
    };
    img.onerror = () => {
      resolve(imageSrc);
    };
    img.src = imageSrc;
  });
};

// Helper to parse data URL into mimetype, extension, and pure base64 payload
const parseDataUrl = (dataUrl: string) => {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.*)$/);
  if (!match) {
    return {
      mime: "image/jpeg",
      ext: "jpg",
      base64: dataUrl
    };
  }
  const mime = match[1];
  const base64 = match[2];
  let ext = "jpg";
  if (mime.includes("png")) ext = "png";
  else if (mime.includes("gif")) ext = "gif";
  else if (mime.includes("webp")) ext = "webp";
  else if (mime.includes("svg")) ext = "svg";
  return { mime, ext, base64 };
};

const isPlaceholderOrEmpty = (text: string | undefined): boolean => {
  if (!text) return true;
  const trimmed = text.trim();
  return (
    trimmed === "" ||
    trimmed.includes("Phân vùng vẽ tay mới") ||
    trimmed.includes("Nhập nội dung khối văn bản") ||
    trimmed.includes("Hãy chỉnh sửa văn bản") ||
    trimmed.includes("Hãy cập nhật nội dung hoặc chọn loại")
  );
};

const sortBlocksByLayout = (blocks: OCRBlock[]): OCRBlock[] => {
  return [...blocks].sort((a, b) => a.order - b.order);
};

interface ExportPanelProps {
  pages: DocumentPage[];
}

export function ExportPanel({ pages }: ExportPanelProps) {
  const [settings, setSettings] = useState<ExportSettings>({
    title: "Sách Số Hóa",
    author: "Tác Giả Khuyết Danh",
    subject: "Tài liệu học tập",
    language: "vi",
    format: "docx",
    fontSize: 12,
    lineHeight: 1.5,
    margins: "normal"
  });

  const [embedFullScans, setEmbedFullScans] = useState<boolean>(false);
  const [exporting, setExporting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const completedPages = pages.filter(p => p.ocrStatus === 'completed');

  const updateSetting = (key: keyof ExportSettings, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  // Compile Searchable PDF layout or digital styled Reflow content containing illustration layout
  const handleExportPDF = async () => {
    if (completedPages.length === 0) {
      alert("Chưa có trang nào hoàn thành nhận dạng OCR.");
      return;
    }

    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4" // A4 is 210mm x 297mm
    });

    const isSearchable = settings.format === 'pdf-searchable';

    for (let i = 0; i < completedPages.length; i++) {
      const page = completedPages[i];
      if (i > 0) {
        doc.addPage();
      }

      const pdfWidth = 210;
      const pdfHeight = 297;

      if (isSearchable) {
        // --- 1. SEARCHABLE PDF (Image background + Invisible Text overlay) ---
        // Render scanned background page
        try {
          doc.addImage(page.image, 'JPEG', 0, 0, pdfWidth, pdfHeight);
        } catch (e) {
          console.error("PDF image add failure:", e);
        }

        // Draw selectable text layer over coordinates
        // Save state to set text opacity or matching positions
        doc.setFont("Helvetica", "normal");
        
        // Loop through OCRBlocks sorted by natural order
        const textBlocks = sortBlocksByLayout(page.blocks).filter(b => b.type !== 'noise' && !isPlaceholderOrEmpty(b.text));
        
        textBlocks.forEach(block => {
          const { ymin, xmin, ymax, xmax } = block.box;
          const blockX = (xmin / 100) * pdfWidth;
          const blockY = (ymin / 100) * pdfHeight;
          const blockW = ((xmax - xmin) / 100) * pdfWidth;
          const blockH = ((ymax - ymin) / 100) * pdfHeight;

          // Process and scale the select targets dynamically to fit the coordinates!
          // S_initial = 10 pt
          doc.setFontSize(10);
          const initialSplit = doc.splitTextToSize(block.text, blockW);
          const lineCount = Math.max(1, initialSplit.length);
          
          // 1 mm is 2.83465 points
          const boxHeightInPoints = blockH * 2.83465;
          // Calculate font size required to span this box height for `lineCount` lines
          const fontHeightInPoints = boxHeightInPoints / (lineCount * 1.15);
          
          // Clamp font size to reasonable limits for copyability
          const finalFontSize = Math.max(5, Math.min(36, fontHeightInPoints));
          doc.setFontSize(finalFontSize);
          
          // Split text again at perfect font size for precise wrap calculations
          const splitText = doc.splitTextToSize(block.text, blockW);

          // Render with standard PDF 'invisible' mode (renderingMode: 'invisible')
          // This keeps the original background scan pristine, but layers standard vector-selectable characters on top.
          doc.text(splitText, blockX, blockY, {
            renderingMode: "invisible",
            baseline: "top"
          });
        });

      } else {
        // --- 2. DIGITAL STYLE PDF (Beautiful dual-pane split-page layout: Left-side resized image, Right-side selectable digital text) ---
        // Render digital book header
        doc.setFont("Helvetica", "oblique");
        doc.setFontSize(8);
        doc.setTextColor(120, 120, 120);
        doc.text(`${settings.title} — ${settings.author}`, 15, 12);
        doc.line(15, 14, 195, 14);

        // Body formatting
        let currentY = 18;
        let textLeftMargin = 15;
        let textWidth = 180;

        // Render the original page scanned image on the left as a beautiful illustration card
        try {
          // Centered image or left-hand column illustration
          // Place illustration on the left (X: 15, Width: 65, Height: 92)
          doc.addImage(page.image, 'JPEG', 15, 18, 65, 92);
          doc.setDrawColor(210, 215, 220);
          doc.setLineWidth(0.2);
          doc.rect(15, 18, 65, 92);
          
          doc.setFont("Helvetica", "oblique");
          doc.setFontSize(8);
          doc.setTextColor(140, 140, 140);
          doc.text(`[Ảnh minh họa Trang ${i + 1}]`, 47.5, 115, { align: "center" });

          // Start text flow on the right column
          textLeftMargin = 88;
          textWidth = 107;
          currentY = 18;
        } catch (e) {
          console.error("Failed to add illustration to digital PDF:", e);
        }

        doc.setTextColor(40, 40, 40);

        const currentBlocks = sortBlocksByLayout(page.blocks)
          .filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number' && (b.type === 'image' || !isPlaceholderOrEmpty(b.text)));

        if (currentBlocks.length === 0) {
          doc.setFont("Helvetica", "oblique");
          doc.setFontSize(settings.fontSize);
          doc.text("(Trang này chưa được hiệu đính nhận dạng)", textLeftMargin, currentY + 10);
        } else {
          // Group blocks into physical rows for the PDF export to handle side-by-side content (e.g. Header + Page number)
          const rows: OCRBlock[][] = [];
          const sortedBlocks = [...currentBlocks].sort((a, b) => a.order - b.order);
          
          for (const block of sortedBlocks) {
            let placed = false;
            for (const row of rows) {
              const rowYMin = Math.min(...row.map(b => b.box.ymin));
              const rowYMax = Math.max(...row.map(b => b.box.ymax));
              const rowCenter = (rowYMin + rowYMax) / 2;
              const blockCenter = (block.box.ymin + block.box.ymax) / 2;
              const blockHeight = block.box.ymax - block.box.ymin || 2;
              
              const verticalOverlap = Math.min(rowYMax, block.box.ymax) - Math.max(rowYMin, block.box.ymin);
              const isAligned = Math.abs(rowCenter - blockCenter) < blockHeight * 0.4 || verticalOverlap > blockHeight * 0.4;
              
              if (isAligned) {
                row.push(block);
                placed = true;
                break;
              }
            }
            if (!placed) rows.push([block]);
          }

          // Sort rows by Y
          rows.sort((a, b) => Math.min(...a.map(bl => bl.box.ymin)) - Math.min(...b.map(bl => bl.box.ymin)));

          for (const row of rows) {
            // Determine starting Y for this row based on its geometric position or the current flowing Y
            const rowYTarget = (Math.min(...row.map(b => b.box.ymin)) / 100) * 260 + 20;
            if (rowYTarget > currentY) currentY = rowYTarget;
            
            let maxRowHeight = 0;
            const lineY = currentY;

            // Sort blocks within row by X
            const sortedRowBlocks = [...row].sort((a, b) => a.box.xmin - b.box.xmin);

            for (const block of sortedRowBlocks) {
              let blockHeight = 0;
              const startX = 15 + (block.box.xmin / 100) * 180;
              const blockW = ((block.box.xmax - block.box.xmin) / 100) * 180;
              const actualW = blockW > 20 ? blockW : 180 - (block.box.xmin / 100 * 180);

              if (block.type === 'heading1') {
                doc.setFont("Helvetica", "bold");
                doc.setFontSize(settings.fontSize + 4);
                const textLines = doc.splitTextToSize(block.text, actualW);
                blockHeight = (textLines.length * (settings.fontSize + 4) * 0.4) + 6;
                
                if (lineY + blockHeight > 280) {
                  doc.addPage();
                  currentY = 20;
                  // Re-draw on new page logic simplified for brevity - in reality we'd need to handle overflow gracefully
                }
                doc.text(textLines, startX, lineY + 3);
              } else if (block.type === 'heading2') {
                doc.setFont("Helvetica", "bold");
                doc.setFontSize(settings.fontSize + 2);
                const textLines = doc.splitTextToSize(block.text, actualW);
                blockHeight = (textLines.length * (settings.fontSize + 2) * 0.4) + 5;
                doc.text(textLines, startX, lineY + 2);
              } else if (block.type === 'image') {
                try {
                  const croppedBase64 = await cropBlockImage(page.image, block.box);
                  const aspect = (block.box.ymax - block.box.ymin) / (block.box.xmax - block.box.xmin || 1);
                  const imgH = actualW * aspect;
                  blockHeight = imgH + 6;
                  doc.addImage(croppedBase64, 'JPEG', startX, lineY + 2, actualW, imgH);
                  
                  if (!isPlaceholderOrEmpty(block.text)) {
                    doc.setFont("Helvetica", "oblique");
                    doc.setFontSize(settings.fontSize - 3);
                    doc.setTextColor(140, 140, 140);
                    const captionLines = doc.splitTextToSize(block.text, actualW);
                    doc.text(captionLines, startX, lineY + imgH + 3);
                    blockHeight += (captionLines.length * (settings.fontSize - 3) * 0.4) + 2;
                  }
                  doc.setTextColor(0, 0, 0);
                } catch (e) { console.error(e); }
              } else {
                doc.setFont("Helvetica", "normal");
                doc.setFontSize(settings.fontSize);
                const textLines = doc.splitTextToSize(block.text, actualW);
                blockHeight = (textLines.length * settings.fontSize * 0.35 * settings.lineHeight) + 3.5;
                doc.text(textLines, startX, lineY + 1);
              }
              
              if (blockHeight > maxRowHeight) maxRowHeight = blockHeight;
            }
            
            currentY += maxRowHeight;
          }
        }

        // Running page footer at bottom center
        doc.setFont("Helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`Trang ${i + 1}`, 105, 288, { align: "center" });
      }
    }

    doc.save(`${settings.title.toLowerCase().replace(/\s+/g, "_")}.pdf`);
  };

  // Compile highly structured standards-compliant EPUB file inside browser containing embedded illustration figures
  const handleExportEPUB = async () => {
    if (completedPages.length === 0) {
      alert("Chưa có trang nào hoàn thành nhận dạng OCR.");
      return;
    }

    const zip = new JSZip();

    // 1. mimetype: Must be uncompressed first entry in archive
    zip.file("mimetype", "application/epub+zip", { compression: "STORE" });

    // 2. META-INF/container.xml
    zip.file("META-INF/container.xml", `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`);

    // Crop image blocks and gather all images to package
    const croppedImagesMap: Record<string, string> = {};
    const imagesToPack: { id: string; base64: string; name: string }[] = [];

    for (const page of completedPages) {
      const pageBlocks = page.blocks.filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number');
      const hasImageBlocks = pageBlocks.some(b => b.type === 'image');

      for (const block of page.blocks) {
        if (block.type === 'image' && page.image) {
          try {
            const croppedBase64 = await cropBlockImage(page.image, block.box);
            croppedImagesMap[block.id] = croppedBase64;
            imagesToPack.push({
              id: block.id,
              base64: croppedBase64,
              name: `block_img_${block.id}`
            });
          } catch (e) {
            console.error("Error cropping block:", block.id, e);
          }
        }
      }

      // If page has no cropped image blocks and we want to embed the full scan image as fallout
      if (!hasImageBlocks && embedFullScans && page.image) {
        imagesToPack.push({
          id: page.id,
          base64: page.image,
          name: `page_full_${page.id}`
        });
      }
    }

    // Pack all compiled images in zip with correct mime resolution
    imagesToPack.forEach(img => {
      try {
        const { ext, base64 } = parseDataUrl(img.base64);
        zip.file(`OEBPS/images/${img.name}.${ext}`, base64, { base64: true });
      } catch (err) {
        console.error("Failed to pack image resource for EPUB:", img.name, err);
      }
    });

    // 3. Compile semantic book chapter pages with embedded images
    let htmlContent = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${settings.language}">
<head>
  <title>${settings.title}</title>
  <style type="text/css">
    body { font-family: sans-serif; line-height: ${settings.lineHeight}; margin: 2em; }
    h1 { font-family: serif; text-align: center; margin-top: 2em; margin-bottom: 1em; }
    h2 { font-family: serif; margin-top: 1.5em; margin-bottom: 0.8em; }
    p { text-indent: 1.5em; margin-bottom: 1em; text-align: justify; font-size: ${settings.fontSize}px; }
    .header-tag { font-style: italic; text-align: center; border-bottom: 1px solid currentColor; padding-bottom: 5px; margin-bottom: 2em; opacity: 0.7; }
    .epub-card { border: 1px solid currentColor; padding: 15px; border-radius: 8px; margin-bottom: 1.5em; text-align: center; opacity: 0.9; }
    .epub-card img { max-width: 90%; max-height: 400px; border-radius: 4px; }
  </style>
</head>
<body>
  <div class="header-tag">${settings.author} &mdash; ${settings.title}</div>
`;

    // Process all document pages in reader order & package image blocks inside OEBPS/images
    completedPages.forEach((page, pageIdx) => {
      htmlContent += `<div class="page" id="page-${pageIdx + 1}">\n`;
      
      const pageBlocks = sortBlocksByLayout(page.blocks)
        .filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number');

      const hasImageBlocks = pageBlocks.some(b => b.type === 'image');

      if (!hasImageBlocks && embedFullScans && page.image) {
        const { ext } = parseDataUrl(page.image);
        htmlContent += `  <div class="epub-card">\n`;
        htmlContent += `    <img src="images/page_full_${page.id}.${ext}" alt="Ảnh chụp nguyên bản trang ${pageIdx + 1}" />\n`;
        htmlContent += `    <div style="font-size: 11px; color: #888; font-style: italic; margin-top: 8px;">Ảnh chụp nguyên bản trang ${pageIdx + 1}</div>\n`;
        htmlContent += `  </div>\n`;
      }

      let lastYMax = 0;
      pageBlocks.forEach(block => {
        const gap = Math.max(0, block.box.ymin - lastYMax);
        const mt = gap > 2 ? `${gap}%` : '0';
        lastYMax = block.box.ymax;

        if (block.type === 'heading1') {
          if (!isPlaceholderOrEmpty(block.text)) {
            const ml = Math.max(0, block.box.xmin);
            htmlContent += `  <h1 style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</h1>\n`;
          }
        } else if (block.type === 'heading2') {
          if (!isPlaceholderOrEmpty(block.text)) {
            const ml = Math.max(0, block.box.xmin);
            htmlContent += `  <h2 style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</h2>\n`;
          }
        } else if (block.type === 'image') {
          const croppedBase64 = croppedImagesMap[block.id] || page.image;
          const { ext } = parseDataUrl(croppedBase64);
          const ml = Math.max(0, block.box.xmin);
          const w = Math.min(100, block.box.xmax - block.box.xmin);
          htmlContent += `  <div class="epub-card" style="margin-left: ${ml}%; width: ${w}%; margin-top: ${mt};">\n`;
          htmlContent += `    <img src="images/block_img_${block.id}.${ext}" alt="${isPlaceholderOrEmpty(block.text) ? 'Hình minh họa' : block.text}" style="width: 100%; display: block;" />\n`;
          if (!isPlaceholderOrEmpty(block.text)) {
            htmlContent += `    <div style="font-size: 11px; color: #888; font-style: italic; margin-top: 8px; text-align: center;">${block.text}</div>\n`;
          }
          htmlContent += `  </div>\n`;
        } else {
          // Wrap normal paragraphs nicely
          if (!isPlaceholderOrEmpty(block.text)) {
            const ml = Math.max(0, block.box.xmin);
            htmlContent += `  <p style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</p>\n`;
          }
        }
      });
      htmlContent += `</div>\n<hr style="border:0; border-top:1px dashed #ccc; margin: 3em auto; width: 50%;" />\n`;
    });

    htmlContent += `</body>\n</html>`;

    zip.file("OEBPS/content.html", htmlContent);

    // Build image items entries for manifest
    let manifestImageItems = "";
    imagesToPack.forEach(img => {
      const { mime, ext } = parseDataUrl(img.base64);
      manifestImageItems += `    <item id="image_${img.id}" href="images/${img.name}.${ext}" media-type="${mime}"/>\n`;
    });

    // 4. OEBPS/content.opf description metadata index
    zip.file("OEBPS/content.opf", `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>${settings.title}</dc:title>
    <dc:creator>${settings.author}</dc:creator>
    <dc:language>${settings.language}</dc:language>
    <dc:subject>${settings.subject}</dc:subject>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="content" href="content.html" media-type="application/xhtml+xml"/>
${manifestImageItems}  </manifest>
  <spine toc="ncx">
    <itemref idref="content"/>
  </spine>
</package>`);

    // 5. OEBPS/toc.ncx XML TOC
    zip.file("OEBPS/toc.ncx", `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE ncx PUBLIC "-//NISO//DTD Z39.86-2005//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="urn:uuid:scanned-ebook-ocr-converter"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="${completedPages.length}"/>
    <meta name="dtb:maxPageNumber" content="${completedPages.length}"/>
  </head>
  <docTitle>
    <text>${settings.title}</text>
  </docTitle>
  <navMap>
    <navPoint id="navpoint-1" playOrder="1">
      <navLabel>
        <text>Nội dung chính</text>
      </navLabel>
      <content src="content.html"/>
    </navPoint>
  </navMap>
</ncx>`);

    // Generate zip blob and save as .epub
    const blob = await zip.generateAsync({ type: "blob" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${settings.title.toLowerCase().replace(/\s+/g, "_")}.epub`;
    link.click();
  };

  // Stand-alone responsive single file HTML export supporting layout with clean reading flowing text and embedded cropped figures
  const handleExportHTML = async () => {
    if (completedPages.length === 0) {
      alert("Chưa có trang nào hoàn thành nhận dạng OCR.");
      return;
    }

    // Crop image blocks
    const croppedImagesMap: Record<string, string> = {};
    for (const page of completedPages) {
      for (const block of page.blocks) {
        if (block.type === 'image' && page.image) {
          try {
            const croppedBase64 = await cropBlockImage(page.image, block.box);
            croppedImagesMap[block.id] = croppedBase64;
          } catch (e) {
            console.error("Error cropping block:", block.id, e);
          }
        }
      }
    }

    let html = `<!DOCTYPE html>
<html lang="${settings.language}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${settings.title}</title>
  <style>
    body {
      font-family: 'Helvetica Neue', Arial, sans-serif;
      background-color: #0b0b0e;
      color: #e2e8f0;
      line-height: ${settings.lineHeight};
      margin: 0;
      padding: 0;
    }
    .container {
      max-width: 800px;
      margin: 0 auto;
      padding: 40px 20px;
    }
    header {
      text-align: center;
      margin-bottom: 50px;
      border-bottom: 1px solid #1e293b;
      padding-bottom: 30px;
    }
    h1 {
      font-size: 2.5rem;
      color: #f8fafc;
      margin: 0 0 10px 0;
    }
    .author {
      font-size: 1.2rem;
      color: #94a3b8;
      font-weight: 300;
    }
    .page-card {
      background: #121217;
      border: 1px solid #1e293b;
      border-radius: 16px;
      margin-bottom: 40px;
      overflow: hidden;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    }
    .page-header {
      background: #16161d;
      padding: 15px 25px;
      border-bottom: 1px solid #1e293b;
      font-weight: bold;
      color: #818cf8;
      display: flex;
      justify-content: space-between;
    }
    .page-content {
      padding: 30px;
    }
    .text-pane {
      font-size: ${settings.fontSize}px;
    }
    .block-h1 {
      font-size: 1.8em;
      font-weight: bold;
      color: #ffffff;
      margin-top: 0;
      margin-bottom: 15px;
      text-align: center;
    }
    .block-h2 {
      font-size: 1.4em;
      font-weight: bold;
      color: #cbd5e1;
      margin-top: 20px;
      margin-bottom: 10px;
    }
    .block-p {
      margin-top: 0;
      margin-bottom: 15px;
      text-align: justify;
      color: #cbd5e1;
      text-indent: 1.5em;
    }
    .image-box {
      text-align: center;
      margin: 25px 0;
    }
    .image-box img {
      max-width: 100%;
      max-height: 480px;
      border: 1px solid #1e293b;
      padding: 4px;
      background-color: #1c1c24;
      border-radius: 8px;
    }
    .caption {
      font-size: 11px;
      color: #94a3b8;
      font-style: italic;
      margin-top: 8px;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>${settings.title}</h1>
      <div class="author">Tác giả: ${settings.author}</div>
    </header>

    <main>
`;

    completedPages.forEach((page, idx) => {
      html += `      <div class="page-card">
        <div class="page-header">
          <span>Trang ${idx + 1}</span>
          <span>${page.name}</span>
        </div>
        <div class="page-content">
          <div class="text-pane">
`;

      const pageBlocks = sortBlocksByLayout(page.blocks)
        .filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number');

      const hasImageBlocks = pageBlocks.some(b => b.type === 'image');

      if (!hasImageBlocks && embedFullScans && page.image) {
        html += `            <div class="image-box">
              <img src="${page.image}" alt="Ảnh chụp nguyên bản trang ${idx + 1}" />
              <div class="caption">Ảnh chụp nguyên bản trang ${idx + 1}</div>
            </div>\n`;
      }

      if (pageBlocks.length === 0) {
        html += `            <p style="color: #64748b; font-style: italic;">Chưa có văn bản được hiệu đính cho trang này.</p>\n`;
      } else {
        let lastYMax = 0;
        pageBlocks.forEach(block => {
          const gap = Math.max(0, block.box.ymin - lastYMax);
          const mt = gap > 2 ? `${gap}%` : '0';
          lastYMax = block.box.ymax;

          if (block.type === 'heading1') {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              html += `            <h1 class="block-h1" style="margin-left: ${ml}%; margin-top: ${mt}; text-align: left;">${block.text}</h1>\n`;
            }
          } else if (block.type === 'heading2') {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              html += `            <h2 class="block-h2" style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</h2>\n`;
            }
          } else if (block.type === 'image') {
            const croppedBase64 = croppedImagesMap[block.id] || page.image;
            const ml = Math.max(0, block.box.xmin);
            const w = Math.min(100, block.box.xmax - block.box.xmin);
            html += `            <div class="image-box" style="margin-left: ${ml}%; width: ${w}%; margin-top: ${mt};">
              <img src="${croppedBase64}" alt="${isPlaceholderOrEmpty(block.text) ? 'Hình minh họa' : block.text}" style="width: 100%; display: block;" />\n`;
            if (!isPlaceholderOrEmpty(block.text)) {
              html += `              <div class="caption">${block.text}</div>\n`;
            }
            html += `            </div>\n`;
          } else {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              html += `            <p class="block-p" style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</p>\n`;
            }
          }
        });
      }

      html += `          </div>
        </div>
      </div>\n`;
    });

    html += `    </main>
  </div>
</body>
</html>`;

    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${settings.title.toLowerCase().replace(/\s+/g, "_")}.html`;
    link.click();
  };

  // Plain-text TXT transcriptions output
  const handleExportTXT = () => {
    if (completedPages.length === 0) {
      alert("Chưa có trang nào hoàn thành nhận dạng OCR.");
      return;
    }

    let fullTxt = `==================================================\n`;
    fullTxt += `SÁCH SỐ HÓA: ${settings.title.toUpperCase()}\n`;
    fullTxt += `TÁC GIẢ: ${settings.author.toUpperCase()}\n`;
    fullTxt += `NGÔN NGỮ: ${settings.language === 'vi' ? 'Tiếng Việt' : 'Tiếng Anh'}\n`;
    fullTxt += `==================================================\n\n`;

    completedPages.forEach((page, index) => {
      fullTxt += `--- TRANG ${index + 1} ---\n\n`;
      const orderedBlocks = sortBlocksByLayout(page.blocks)
        .filter(b => b.type !== 'noise' && !isPlaceholderOrEmpty(b.text));

      orderedBlocks.forEach(b => {
        fullTxt += `${b.text}\n\n`;
      });
      fullTxt += `\n`;
    });

    const blob = new Blob([fullTxt], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${settings.title.toLowerCase().replace(/\s+/g, "_")}.txt`;
    link.click();
  };

  // Compile highly compatible and beautiful Microsoft Word editable file format (via MHTML MIME multipart/related format to support fully embedded offline cropped images)
  const handleExportDOCX = async () => {
    if (completedPages.length === 0) {
      alert("Chưa có trang nào hoàn thành nhận dạng OCR.");
      return;
    }

    // Crop image blocks and gather all images to pack with exact mime resolutions
    const imagesToPack: { id: string; base64: string; filename: string; mime: string }[] = [];

    for (const page of completedPages) {
      const pageBlocks = [...page.blocks]
        .filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number')
        .sort((a, b) => a.order - b.order);
        
      const hasImageBlocks = pageBlocks.some(b => b.type === 'image');

      // Crop specific image blocks if they exist
      for (const block of pageBlocks) {
        if (block.type === 'image' && page.image) {
          try {
            const croppedBase64 = await cropBlockImage(page.image, block.box);
            const { mime, ext, base64 } = parseDataUrl(croppedBase64);
            imagesToPack.push({
              id: block.id,
              base64,
              filename: `block_img_${block.id}.${ext}`,
              mime
            });
          } catch (e) {
            console.error("Error cropping block:", block.id, e);
          }
        }
      }

      // If page has no cropped image blocks and embedFullScans is enabled
      if (!hasImageBlocks && embedFullScans && page.image) {
        try {
          const { mime, ext, base64 } = parseDataUrl(page.image);
          imagesToPack.push({
            id: page.id,
            base64,
            filename: `page_full_${page.id}.${ext}`,
            mime
          });
        } catch (e) {
          console.error("Error processing full page scan:", page.id, e);
        }
      }
    }

    const boundary = "NEXT_PART_BOUNDARY_9ff8";
    let mhtml = `MIME-Version: 1.0\r\n`;
    mhtml += `Content-Type: multipart/related; boundary="${boundary}"; type="text/html"\r\n\r\n`;

    // --- Part 1: Main HTML Document ---
    mhtml += `--${boundary}\r\n`;
    mhtml += `Content-Type: text/html; charset="utf-8"\r\n`;
    mhtml += `Content-Transfer-Encoding: 8bit\r\n`;
    mhtml += `Content-Location: document.html\r\n\r\n`;

    let docHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" 
          xmlns:w="urn:schemas-microsoft-com:office:word" 
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <title>${settings.title}</title>
      <meta charset="utf-8">
      <!--[if gte mso 9]>
      <xml>
        <w:WordDocument>
          <w:View>Print</w:View>
          <w:Zoom>100</w:Zoom>
          <w:DoNotOptimizeForBrowser/>
        </w:WordDocument>
      </xml>
      <![endif]-->
      <style>
        body {
          font-family: 'Segoe UI', Arial, sans-serif;
          font-size: 11pt;
          line-height: ${settings.lineHeight};
          color: #1a1a1a;
          margin: 1in;
          background: #ffffff;
        }
        h1 {
          font-family: 'Segoe UI Semibold', Arial, sans-serif;
          font-size: 24pt;
          color: #1e3a8a;
          text-align: center;
          margin-top: 50px;
          margin-bottom: 12pt;
        }
        .author {
          font-family: Arial, sans-serif;
          font-size: 13pt;
          text-align: center;
          color: #4b5563;
          margin-bottom: 60px;
        }
        h2 {
          font-family: 'Segoe UI Semibold', Arial, sans-serif;
          font-size: 15pt;
          color: #1e3a8a;
          border-bottom: 1px solid #e5e7eb;
          padding-bottom: 4pt;
          margin-top: 22pt;
          margin-bottom: 8pt;
        }
        h3 {
          font-family: 'Segoe UI Semibold', Arial, sans-serif;
          font-size: 13pt;
          color: #374151;
          margin-top: 14pt;
          margin-bottom: 6pt;
        }
        p {
          margin-top: 0;
          margin-bottom: 10pt;
          text-align: justify;
          text-indent: 0.5in;
        }
        .image-box {
          text-align: center;
          margin: 18pt 0;
        }
        .image-box img {
          max-width: 5.5in;
          height: auto;
          border: 1px solid #d1d5db;
          padding: 4px;
          background-color: #ffffff;
        }
        .caption {
          font-size: 9pt;
          color: #4b5563;
          font-style: italic;
          text-align: center;
          margin-top: 5pt;
        }
      </style>
    </head>
    <body>
      <h1>${settings.title}</h1>
      <div class="author">Tác giả: ${settings.author}</div>
      <br clear="all" style="page-break-before: always" />
    `;

    completedPages.forEach((page, idx) => {
      if (idx > 0) {
        docHtml += `<br clear="all" style="page-break-before: always" />`;
      }
      
      docHtml += `<div class="page-section">`;
      // We omit the visible header tag "[ --- NỘI DUNG SỐ HÓA - TRANG X --- ]" to keep the exported document clean and fluid

      const pageBlocks = sortBlocksByLayout(page.blocks)
        .filter(b => b.type !== 'noise' && b.type !== 'header' && b.type !== 'footer' && b.type !== 'page-number');

      const hasImageBlocks = pageBlocks.some(b => b.type === 'image');

      if (!hasImageBlocks && embedFullScans) {
        const imgItem = imagesToPack.find(img => img.id === page.id);
        if (imgItem) {
          docHtml += `<p align="center" style="margin-top: 18pt; margin-bottom: 18pt; text-align: center;">
            <img src="${imgItem.filename}" alt="Ảnh chụp đối chiếu trang ${idx + 1}" style="max-width: 5.5in; height: auto;" />
            <br/><span style="font-size: 9pt; color: #666; font-style: italic;">Ảnh quét chụp gốc (Trang ${idx + 1})</span>
          </p>`;
        }
      }

      if (pageBlocks.length === 0) {
        docHtml += `<p style="color: #6b7280; font-style: italic; text-align: center; text-indent: 0;">(Trang này không có khối văn bản nhận dạng được)</p>`;
      } else {
        let lastYMax = 0;
        pageBlocks.forEach(block => {
          const gap = Math.max(0, block.box.ymin - lastYMax);
          const mt = gap > 2 ? `${gap * 0.1}in` : '0';
          lastYMax = block.box.ymax;

          if (block.type === 'heading1') {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              docHtml += `<h2 style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</h2>`;
            }
          } else if (block.type === 'heading2') {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              docHtml += `<h3 style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</h3>`;
            }
          } else if (block.type === 'image') {
            const imgItem = imagesToPack.find(img => img.id === block.id);
            const fname = imgItem ? imgItem.filename : `block_img_${block.id}.jpg`;
            const ml = Math.max(0, block.box.xmin);
            const w = Math.min(100, block.box.xmax - block.box.xmin);
            docHtml += `<p style="margin-top: ${mt}; margin-left: ${ml}%; width: ${w}%;">
              <img src="${fname}" alt="${isPlaceholderOrEmpty(block.text) ? 'Hình minh họa' : block.text}" style="width: 100%; height: auto; display: block;" />`;
            if (!isPlaceholderOrEmpty(block.text)) {
              docHtml += `<br/><span style="font-size: 9pt; color: #666; font-style: italic; text-align: center; display: block;">${block.text}</span>`;
            }
            docHtml += `</p>`;
          } else {
            if (!isPlaceholderOrEmpty(block.text)) {
              const ml = Math.max(0, block.box.xmin);
              docHtml += `<p style="margin-left: ${ml}%; margin-top: ${mt};">${block.text}</p>`;
            }
          }
        });
      }
      docHtml += `</div>`;
    });

    docHtml += `</body></html>\r\n\r\n`;
    mhtml += docHtml;

    // --- Part 2: Image Attachments ---
    imagesToPack.forEach((item) => {
      // Line-wrap base64 data to 76 chars to adhere strictly to MIME standard limits
      const formattedBase64 = item.base64.replace(/(.{76})/g, "$1\r\n");
      
      mhtml += `--${boundary}\r\n`;
      mhtml += `Content-Type: ${item.mime}\r\n`;
      mhtml += `Content-Transfer-Encoding: base64\r\n`;
      mhtml += `Content-Location: ${item.filename}\r\n\r\n`;
      mhtml += formattedBase64 + `\r\n\r\n`;
    });

    mhtml += `--${boundary}--\r\n`;

    // UTF-8 BOM helps solve accents issues in Microsoft Word on Windows & macOS
    const blob = new Blob(['\ufeff' + mhtml], { type: 'application/msword;charset=utf-8' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${settings.title.toLowerCase().replace(/\s+/g, "_")}.doc`;
    link.click();
  };

  // Compile formats triggers
  const executeExport = async () => {
    setExporting(true);
    setSuccessMsg(null);
    try {
      if (settings.format.startsWith("pdf")) {
        await handleExportPDF();
      } else if (settings.format === "epub") {
        await handleExportEPUB();
      } else if (settings.format === "txt") {
        await handleExportTXT();
      } else if (settings.format === "html") {
        await handleExportHTML();
      } else if (settings.format === "docx") {
        await handleExportDOCX();
      }
      setSuccessMsg(`Xuất tệp "${settings.title}" định dạng ${settings.format.toUpperCase()} thành công!`);
    } catch (e: any) {
      alert("Lỗi xuất ebook: " + e.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="bg-[#121217] border border-gray-800 rounded-2xl p-5 shadow-2xl">
      <div className="flex items-center gap-2.5 mb-4">
        <Compass className="w-5 h-5 text-indigo-400 animate-pulse" />
        <h3 className="text-sm font-semibold text-gray-200 tracking-tight">Cấu hình xuất bản Ebook</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        {/* Book Title */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Tiêu đề Ebook</label>
          <input
            type="text"
            value={settings.title}
            onChange={(e) => updateSetting("title", e.target.value)}
            className="w-full text-xs p-2.5 bg-[#0F0F12] border border-gray-800 rounded-lg text-gray-300 font-medium focus:border-indigo-500 outline-none"
            placeholder="Tên cuốn sách..."
          />
        </div>

        {/* Tác Giả */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Tác giả</label>
          <input
            type="text"
            value={settings.author}
            onChange={(e) => updateSetting("author", e.target.value)}
            className="w-full text-xs p-2.5 bg-[#0F0F12] border border-gray-800 rounded-lg text-gray-300 font-medium focus:border-indigo-500 outline-none"
            placeholder="Tên tác giả..."
          />
        </div>

        {/* ĐỊnh dạng Xuất */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Định dạng File</label>
          <select
            value={settings.format}
            onChange={(e) => updateSetting("format", e.target.value)}
            className="w-full text-xs p-2.5 bg-[#0F0F12] border border-gray-800 rounded-lg text-gray-300 font-semibold focus:border-indigo-500 outline-none"
          >
            <option value="docx">Tài liệu Word Microsoft (.DOC Sửa đổi được)</option>
            <option value="pdf-searchable">PDF Tìm kiếm được (OCR Layer)</option>
            <option value="pdf-digital">PDF Chữ kỹ thuật số (Văn bản & Ảnh minh họa)</option>
            <option value="epub">EPUB Di động (Kèm theo hình ảnh)</option>
            <option value="html">Trang web HTML (Văn bản & Ảnh song song)</option>
            <option value="txt">Văn bản thuần túy (TXT)</option>
          </select>
        </div>

        {/* Font size / line spacing configuration */}
        <div className="space-y-1">
          <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block font-semibold">Cỡ chữ & Giao diện</label>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={settings.fontSize}
              onChange={(e) => updateSetting("fontSize", Number(e.target.value))}
              className="text-[11px] p-2 bg-[#0F0F12] border border-gray-800 rounded-lg text-gray-300 focus:border-indigo-500 outline-none"
              title="Cỡ chữ"
            >
              <option value={10}>Cỡ chữ: 10px</option>
              <option value={12}>Cỡ chữ: 12px</option>
              <option value={14}>Cỡ chữ: 14px</option>
              <option value={16}>Cỡ chữ: 16px</option>
            </select>

            <select
              value={settings.lineHeight}
              onChange={(e) => updateSetting("lineHeight", Number(e.target.value))}
              className="text-[11px] p-2 bg-[#0F0F12] border border-gray-800 rounded-lg text-gray-300 focus:border-indigo-500 outline-none"
              title="Chiều cao dòng"
            >
              <option value={1.2}>Dòng: 1.2x</option>
              <option value={1.5}>Dòng: 1.5x</option>
              <option value={1.8}>Dòng: 1.8x</option>
            </select>
          </div>
        </div>
      </div>

      {/* Embedded page scan helper toggle */}
      <div className="mt-1 mb-5 p-3.5 bg-[#0F0F12] border border-gray-800 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3 animate-fade-in">
        <div className="flex items-start gap-3">
          <input
            id="embed-full-toggle"
            type="checkbox"
            checked={embedFullScans}
            onChange={(e) => setEmbedFullScans(e.target.checked)}
            className="w-4 h-4 mt-0.5 rounded border-gray-800 text-indigo-600 bg-black focus:ring-indigo-505 focus:ring-offset-[#121217] cursor-pointer"
          />
          <div className="space-y-0.5 cursor-pointer select-none">
            <label htmlFor="embed-full-toggle" className="text-xs text-gray-200 font-semibold cursor-pointer block">
              Nhúng toàn bộ trang ảnh gốc đối chiếu (Nếu trang không có khối Hình ảnh riêng)
            </label>
            <p className="text-[11px] text-gray-500 leading-normal">
              Khi được bật, nếu trang sách không có phân vùng "Hình ảnh / Minh họa" tự vẽ, ebook sẽ chèn toàn bộ ảnh chụp cả trang sách. Khuyên dùng khi tài liệu chứa quá nhiều bảng biểu, công thức toán hoặc sơ đồ chằng chịt mà bạn chưa kịp phân vùng thủ công.
            </p>
          </div>
        </div>
        <div className="text-[10px] text-gray-400 font-mono bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-md self-start md:self-auto flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-gray-600"></span>
          Mặc định: Tắt
        </div>
      </div>

      {/* Export status triggers bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-800">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <p className="text-[11px] text-gray-400 leading-normal">
            Hỗ trợ xuất sang nhiều định dạng. Để đạt được kết quả chất lượng cao nhất, vui lòng xóa hoặc đánh dấu các khối bị nhiễu (header/footer thừa, bụi bẩn) sang loại <strong>"Nhiễu / Bỏ qua"</strong> trước khi xuất file.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto">
          <div className="text-right mr-2 hidden lg:block">
            <span className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wide">Trạng thái số hóa</span>
            <span className="text-xs font-bold text-gray-300">{completedPages.length} / {pages.length} trang hoàn thành</span>
          </div>

          <button
            onClick={executeExport}
            disabled={exporting || completedPages.length === 0}
            className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {exporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang biên dịch file...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Tải Xuất Bản Ebook ({settings.format.toUpperCase()})
              </>
            )}
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="mt-4 p-3 bg-indigo-950/40 border border-indigo-900/40 rounded-xl text-indigo-300 text-xs font-semibold flex items-center gap-2 animate-fadeIn">
          <Check className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          {successMsg}
        </div>
      )}
    </div>
  );
}
