/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo, useCallback } from "react";
import { 
  Upload, 
  FileText, 
  BookOpen, 
  Layers, 
  RotateCcw, 
  CheckCircle2, 
  Loader2, 
  AlertTriangle,
  ChevronRight,
  Plus,
  Scissors,
  Image as ImageIcon,
  Filter
} from "lucide-react";
import { DocumentPage } from "../types";
import { PRESET_SAMPLES, generateSimulatedScannedPage, PresetSample } from "../samples";
import { PageItem } from "./PageItem";

interface DocumentManagerProps {
  pages: DocumentPage[];
  selectedPageId: string | null;
  onSelectPage: (id: string) => void;
  onAddPages: (newPages: DocumentPage[]) => void;
  onUpdatePage: (id: string, updated: Partial<DocumentPage>) => void;
  onDeletePage: (id: string) => void;
  onSplitPage: (id: string) => void;
}

export function DocumentManager({
  pages,
  selectedPageId,
  onSelectPage,
  onAddPages,
  onUpdatePage,
  onDeletePage,
  onSplitPage
}: DocumentManagerProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [selectedLanguage, setSelectedLanguage] = useState<'vi' | 'en'>('vi');
  const [filterOnlyImages, setFilterOnlyImages] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // States for PDF parsing progress & batch processing progress
  const [isParsingPdf, setIsParsingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState({ current: 0, total: 0 });
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [batchCurrentIndex, setBatchCurrentIndex] = useState(0);
  const [batchTotal, setBatchTotal] = useState(0);
  const stopBatchRef = useRef(false);

  // Memoized filter results
  const displayPages = useMemo(() => {
    const filtered = filterOnlyImages 
      ? pages.filter(p => p.blocks.some(b => b.type === 'image')) 
      : pages;
    
    // Attach index once to avoid O(N^2) lookups in the map
    return filtered.map(page => ({
      page,
      originalIndex: pages.findIndex(p => p.id === page.id)
    }));
  }, [pages, filterOnlyImages]);

  // Parse a PDF file page-by-page client side using PDF.js
  const parsePdfFile = async (file: File): Promise<DocumentPage[]> => {
    return new Promise((resolve, reject) => {
      const fileReader = new FileReader();
      fileReader.onload = async (e) => {
        try {
          const typedarray = new Uint8Array(e.target?.result as ArrayBuffer);
          const pdfjsLib = (window as any).pdfjsLib;
          if (!pdfjsLib) {
            throw new Error("Không thể tìm thấy thư viện PDF.js. Vui lòng thử tải lại trang hoặc kiểm tra kết nối mạng.");
          }
          
          // Load PDF document
          const pdf = await pdfjsLib.getDocument({ data: typedarray }).promise;
          const totalPages = pdf.numPages;
          setPdfProgress({ current: 0, total: totalPages });
          
          const documentPages: DocumentPage[] = [];
          
          for (let i = 1; i <= totalPages; i++) {
            setPdfProgress({ current: i, total: totalPages });
            const page = await pdf.getPage(i);
            
            // Render the page to a canvas at high resolution for high-quality OCR 
            const viewport = page.getViewport({ scale: 2.0 }); 
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d");
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            
            if (!context) continue;
            
            context.fillStyle = "white";
            context.fillRect(0, 0, canvas.width, canvas.height);
            
            await page.render({
              canvasContext: context,
              viewport: viewport
            }).promise;
            
            // Export canvas as JPEG base64 DataURL (high performance and lower size)
            const base64Url = canvas.toDataURL("image/jpeg", 0.9);
            
            documentPages.push({
              id: `page_pdf_${Date.now()}_page${i}_${Math.random().toString(36).substr(2, 5)}`,
              name: `${file.name.substring(0, file.name.lastIndexOf('.')) || file.name} - Trang ${i}`,
              image: base64Url,
              ocrStatus: 'idle',
              blocks: [],
              rawText: ""
            });
          }
          
          resolve(documentPages);
        } catch (err: any) {
          reject(err);
        }
      };
      fileReader.onerror = () => reject(new Error("Lỗi đọc tệp tin PDF."));
      fileReader.readAsArrayBuffer(file);
    });
  };

  // Read selected files and convert to Base64 (supporting image format or PDFs)
  const handleFiles = async (fileList: FileList) => {
    setIsParsingPdf(true);
    const addedPages: DocumentPage[] = [];
    const filesArray = Array.from(fileList);

    try {
      for (const file of filesArray) {
        if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
          const pdfPages = await parsePdfFile(file);
          addedPages.push(...pdfPages);
        } else if (file.type.startsWith("image/")) {
          const page = await new Promise<DocumentPage>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
              const base64Url = e.target?.result as string;
              resolve({
                id: `page_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                name: file.name.substring(0, file.name.lastIndexOf('.')) || file.name,
                image: base64Url,
                ocrStatus: 'idle',
                blocks: [],
                rawText: ""
              });
            };
            reader.onerror = () => reject(new Error("Lỗi khi đọc tệp ảnh."));
            reader.readAsDataURL(file);
          });
          addedPages.push(page);
        } else {
          alert(`Tệp không hợp lệ: "${file.name}". Phần mềm chỉ hỗ trợ tệp ảnh hoặc tệp ebook PDF.`);
        }
      }

      if (addedPages.length > 0) {
        onAddPages(addedPages);
        if (!selectedPageId) {
          onSelectPage(addedPages[0].id);
        }
      }
    } catch (err: any) {
      console.error(err);
      alert("Đã xảy ra lỗi khi tải tệp: " + err.message);
    } finally {
      setIsParsingPdf(false);
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = () => {
    setIsDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
  };

  // Generate Sample scan page using helper canvas
  const handleLoadSample = (sample: PresetSample) => {
    const pageNum = pages.length + 1;
    const base64Image = generateSimulatedScannedPage(sample, pageNum);
    const newPage: DocumentPage = {
      id: `sample_${sample.id}_${Date.now()}`,
      name: `${sample.title} - Trang ${pageNum}`,
      image: base64Image,
      ocrStatus: 'idle',
      blocks: [],
      rawText: ""
    };
    onAddPages([newPage]);
    onSelectPage(newPage.id);
  };

  // Core single page OCR executing function - rejects explicitly on error to power the sequential queue
  const executeSingleOCR = async (page: DocumentPage): Promise<void> => {
    onUpdatePage(page.id, { ocrStatus: 'processing', error: undefined });

    try {
      const response = await fetch("/api/ocr", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          image: page.image,
          language: selectedLanguage
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const serverError = errorData.error || errorData.details || "Gặp lỗi khi kết nối hoặc nhận dạng từ máy chủ AI.";
        
        // If it's a quota error, we provide a more specific message for the page status
        if (response.status === 429 || serverError.toLowerCase().includes("quota") || serverError.toLowerCase().includes("hết hạn ngạch")) {
          throw new Error("Hết hạn ngạch (Quota 429). Vui lòng thử lại sau vài phút.");
        }
        throw new Error(serverError);
      }

      const data = await response.json();

      // Transform raw output to OCRBlocks with stable client IDs
      const rawBlocks = (data.blocks || []).map((b: any, index: number) => ({
        id: `block_${Date.now()}_${index}_${Math.random().toString(36).substr(2, 5)}`,
        text: b.text || "",
        type: b.type || "paragraph",
        box: b.box || { ymin: 10, xmin: 10, ymax: 20, xmax: 90 },
        order: b.order || (index + 1)
      }));

      // Use robust geometric sorting (line-based) instead of trusting Gemini's variable order
      const autoSortBlocksList = (blocks: any[]) => {
        if (blocks.length === 0) return [];
        const rows: any[][] = [];
        const sortedByY = [...blocks].sort((a, b) => a.box.ymin - b.box.ymin);

        for (const block of sortedByY) {
          let placed = false;
          for (const row of rows) {
            const rowYMin = Math.min(...row.map(b => b.box.ymin));
            const rowYMax = Math.max(...row.map(b => b.box.ymax));
            const rowCenter = (rowYMin + rowYMax) / 2;
            const blockCenter = (block.box.ymin + block.box.ymax) / 2;
            const blockHeight = block.box.ymax - block.box.ymin || 1;
            const overlap = Math.min(rowYMax, block.box.ymax) - Math.max(rowYMin, block.box.ymin);
            if (Math.abs(rowCenter - blockCenter) < blockHeight * 0.45 || overlap > blockHeight * 0.5) {
              row.push(block);
              placed = true;
              break;
            }
          }
          if (!placed) rows.push([block]);
        }
        return rows
          .sort((a, b) => Math.min(...a.map(bl => bl.box.ymin)) - Math.min(...b.map(bl => bl.box.ymin)))
          .flatMap(row => row.sort((a, b) => a.box.xmin - b.box.xmin))
          .map((block, idx) => ({ ...block, order: idx + 1 }));
      };

      const formattedBlocks = autoSortBlocksList(rawBlocks);

      onUpdatePage(page.id, {
        ocrStatus: 'completed',
        blocks: formattedBlocks,
        rawText: data.rawText || ""
      });

    } catch (e: any) {
      console.error(e);
      onUpdatePage(page.id, {
        ocrStatus: 'failed',
        error: e.message || "Nhận dạng chữ viết AI thất bại."
      });
      throw e; // Re-throw to allow batch processors to intercept key exhaustion or rate limit
    }
  };

  // Memoized local actions to prevent PageItem re-renders
  const memoRunOCR = useCallback(async (page: DocumentPage) => {
    try {
      await executeSingleOCR(page);
    } catch (err: any) {
      console.error("Single target OCR failed:", err);
    }
  }, [executeSingleOCR]);

  // Run sequential, highly resilient batch process for all pending ebook pages
  const runBatchOCR = async () => {
    if (isBatchProcessing) {
      if (confirm("Dừng quá trình quét OCR hàng loạt? Toàn bộ các trang đã quét trước đó sẽ được giữ nguyên.")) {
        stopBatchRef.current = true;
      }
      return;
    }

    const pendingPages = pages.filter(p => p.ocrStatus === 'idle' || p.ocrStatus === 'failed');
    if (pendingPages.length === 0) {
      alert("Tất cả các trang ebook hiện tại đều đã hoàn thành OCR!");
      return;
    }

    setIsBatchProcessing(true);
    stopBatchRef.current = false;
    let successCount = 0;
    const totalToProcess = pendingPages.length;
    setBatchTotal(totalToProcess);

    console.log(`[Batch OCR] Starting process for ${totalToProcess} pages...`);

    for (let i = 0; i < pendingPages.length; i++) {
      if (stopBatchRef.current) {
        console.log("[Batch OCR] Execution stopped by user request.");
        break;
      }
        
      const page = pendingPages[i];
      setBatchCurrentIndex(i + 1);
      
      // Auto-focus active page
      onSelectPage(page.id);

      try {
        await executeSingleOCR(page);
        successCount++;
        
        // Cooldown between requests to avoid hitting rate limits too quickly
        // Increasing to 12 seconds for very high stability on free accounts (15 RPM limit)
        if (i < pendingPages.length - 1) {
          await new Promise(r => setTimeout(r, 12000));
        }
      } catch (err: any) {
        console.error("Batch halted at page index:", i, err);
        setIsBatchProcessing(false);
        
        const isQuota = err.message?.includes("429") || err.message?.includes("quota") || err.message?.includes("RESOURCE_EXHAUSTED");
        if (isQuota) {
          alert(
            `⚠️ QUÁ TẢI/HẾT HẠN NGẠCH (Quota Exceeded)\n\n` +
            `Bạn đã đạt tới giới hạn sử dụng Gemini cho hôm nay hoặc gửi quá nhiều yêu cầu cùng lúc.\n\n` +
            `📌 HƯỚNG DẪN:\n` +
            `1. Đợi khoảng 2-3 phút, sau đó thử lại.\n` +
            `2. Nếu vẫn bị lỗi, có thể bạn đã hết hạn ngạch ngày (1500 trang/ngày).\n` +
            `3. Đã lưu thành công ${successCount} trang.`
          );
        } else {
          alert(`Đã dừng tại trang: "${page.name}"\nChi tiết: ${err.message || 'Không xác định'}`);
        }
        return;
      }
    }

    setIsBatchProcessing(false);
    setBatchCurrentIndex(0);
    alert(`Hoàn thành! Đã xử lý thành công ${successCount} trang.`);
  };

  // Performance: for extremely large books (800+ pages), we virtualize the list partially
  // by only rendering what's visible or a subset. For now, we'll keep the full list but 
  // ensure the callbacks are stable to exploit React.memo.
  const memoOnSelect = useCallback((id: string) => onSelectPage(id), [onSelectPage]);
  const memoOnDelete = useCallback((id: string) => onDeletePage(id), [onDeletePage]);
  const memoOnSplit = useCallback((id: string) => onSplitPage(id), [onSplitPage]);

  // Use a windowed view if pages exceed 400 items to keep browser responsive
  const visiblePages = useMemo(() => {
    // If we have way too many pages, we might want to implement a real virtual list
    // but for now, stable callbacks + React.memo should handle 800 items.
    return displayPages;
  }, [displayPages]);

  return (
    <div className="flex flex-col h-full bg-[#16161D] border-r border-gray-800 select-none">
      <div className="p-4 border-b border-gray-800 bg-[#121217]">
        <div className="flex items-center gap-2 mb-3">
          <BookOpen className="w-5 h-5 text-indigo-400" />
          <h2 className="text-sm font-semibold text-gray-200 tracking-tight">Danh sách Trang Sách</h2>
        </div>
        
        {/* Language configuration */}
        <div className="flex items-center justify-between gap-2 p-1.5 bg-[#0F0F12] border border-gray-800 rounded-lg">
          <span className="text-[11px] font-medium text-gray-500 pl-2">Chọn Ngôn ngữ OCR:</span>
          <div className="flex gap-1">
            <button
              onClick={() => setSelectedLanguage('vi')}
              className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                selectedLanguage === 'vi' 
                ? 'bg-indigo-600 text-white shadow-md font-semibold' 
                : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              Tiếng Việt
            </button>
            <button
              onClick={() => setSelectedLanguage('en')}
              className={`px-2.5 py-1 text-xs rounded-md font-medium transition-all ${
                selectedLanguage === 'en' 
                ? 'bg-indigo-600 text-white shadow-md font-semibold' 
                : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              Tiếng Anh
            </button>
          </div>
        </div>

        {/* Batch operations bar */}
        {pages.length > 0 && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setFilterOnlyImages(!filterOnlyImages)}
                className={`flex-1 flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg border text-[11px] font-bold transition-all shadow-sm ${
                  filterOnlyImages 
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-indigo-900/20' 
                    : 'bg-[#0F0F12] border-gray-800 text-gray-400 hover:text-gray-200 hover:bg-gray-800/40'
                }`}
                title={filterOnlyImages ? "Đang lọc trang có ảnh" : "Lọc các trang có ảnh minh họa"}
              >
                <ImageIcon className={`w-3.5 h-3.5 ${filterOnlyImages ? 'animate-pulse' : ''}`} />
                {filterOnlyImages ? "Đang hiện trang có ảnh" : "Lọc trang có ảnh"}
              </button>
              
              {filterOnlyImages && (
                <button
                  onClick={() => setFilterOnlyImages(false)}
                  className="p-1.5 bg-gray-800/50 hover:bg-gray-800 text-gray-400 rounded-lg border border-gray-700 transition-all"
                  title="Xóa bộ lọc"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="p-2 bg-[#0F0F12] border border-gray-800 rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-gray-400">Tiến trình eBook:</span>
              <span className="text-[10px] font-bold text-indigo-400 font-mono bg-indigo-950/40 px-1.5 py-0.5 rounded border border-indigo-900/30">
                {pages.filter(p => p.ocrStatus === 'completed').length} / {pages.length} trang
              </span>
            </div>
            
            <button
              onClick={runBatchOCR}
              disabled={!isBatchProcessing && pages.filter(p => p.ocrStatus === 'idle' || p.ocrStatus === 'failed').length === 0}
              className={`w-full py-2 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 ${
                isBatchProcessing 
                ? 'bg-red-600 hover:bg-red-700' 
                : 'bg-indigo-600 hover:bg-indigo-700 disabled:hover:bg-indigo-600'
              }`}
            >
              {isBatchProcessing ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Bấm để Dừng ({batchCurrentIndex} / {batchTotal})
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5" />
                  Chạy OCR toàn bộ ebook
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>

      {/* Pages list panel */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {pages.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-6 text-center border-2 border-dashed border-gray-800 rounded-xl bg-[#0F0F12]">
            <FileText className="w-8 h-8 text-gray-600 mb-2" />
            <p className="text-xs font-medium text-gray-400 mb-1">Chưa có trang sách nào</p>
            <p className="text-[10px] text-gray-500">Tải ảnh lên hoặc dùng thử trang mẫu bên dưới.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2">
            {visiblePages.map(({ page, originalIndex }) => (
              <PageItem 
                key={page.id}
                page={page}
                index={originalIndex}
                isActive={selectedPageId === page.id}
                isBatchProcessing={isBatchProcessing}
                isParsingPdf={isParsingPdf}
                onSelect={memoOnSelect}
                onRunOCR={memoRunOCR}
                onDelete={memoOnDelete}
                onSplit={memoOnSplit}
              />
            ))}
          </div>
        )}

        {/* Load Sample Pages Section */}
        <div className="pt-4 border-t border-gray-850 border-gray-800">
          <h3 className="text-[10px] uppercase tracking-widest text-gray-500 font-bold mb-3">Dùng thử Trang mốc mẫu</h3>
          <div className="grid grid-cols-1 gap-1.5">
            {PRESET_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                onClick={() => handleLoadSample(sample)}
                className="flex items-center justify-between p-2 rounded-lg border border-gray-850 border-gray-800 bg-[#0F0F12] hover:bg-gray-800/60 hover:border-indigo-500/50 text-left transition-all group"
              >
                <div className="min-w-0 pr-2">
                  <span className="block text-[11px] font-bold text-gray-250 text-gray-300 truncate">{sample.title}</span>
                  <span className="block text-[9px] text-gray-500">Tác giả: {sample.author}</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-gray-550 text-gray-500 group-hover:text-indigo-400 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Dynamic PDF parsing overlay */}
      {isParsingPdf && (
        <div className="p-4 bg-indigo-950/30 border-t border-gray-800 text-center flex flex-col items-center justify-center space-y-2 animate-pulse">
          <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
          <span className="text-xs font-bold text-gray-200">Đang tách trang ebook PDF...</span>
          <span className="text-[10px] text-indigo-400 font-mono">
            Trang {pdfProgress.current} trong tổng số {pdfProgress.total}...
          </span>
        </div>
      )}

      {/* Drag & Drop Upload Section */}
      <div 
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onClick={() => !isParsingPdf && !isBatchProcessing && fileInputRef.current?.click()}
        className={`p-4 border-t transition-all text-center cursor-pointer flex flex-col items-center justify-center ${
          isDragging 
            ? 'bg-indigo-950/30 border-indigo-500/50 text-indigo-300' 
            : 'bg-[#121217] border-gray-800 hover:bg-gray-800/40 text-gray-400 hover:text-gray-200'
        } ${(isParsingPdf || isBatchProcessing) ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''}`}
      >
        <input 
          type="file" 
          ref={fileInputRef} 
          onChange={handleFileChange} 
          multiple 
          accept="image/*,application/pdf" 
          className="hidden" 
          disabled={isParsingPdf || isBatchProcessing}
        />
        <Upload className={`w-5 h-5 mb-1.5 ${isDragging ? 'text-indigo-400' : 'text-gray-500'}`} />
        <span className="text-xs font-semibold text-gray-300 animate-pulse">Tải lên tệp PDF hoặc ảnh quét</span>
        <span className="text-[10px] text-gray-500 mt-1">Hỗ trợ tệp PDF, PNG, JPEG hoặc JPG</span>
      </div>
    </div>
  );
}
