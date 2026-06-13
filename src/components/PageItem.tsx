import React from "react";
import { DocumentPage } from "../types";
import { 
  ImageIcon, 
  Loader2, 
  CheckCircle2, 
  AlertTriangle,
  Plus,
  Scissors
} from "lucide-react";

interface PageItemProps {
  page: DocumentPage;
  index: number;
  isActive: boolean;
  isBatchProcessing: boolean;
  isParsingPdf: boolean;
  onSelect: (id: string) => void;
  onRunOCR: (page: DocumentPage) => void;
  onDelete: (id: string) => void;
  onSplit: (id: string) => void;
}

export const PageItem = React.memo(({
  page,
  index,
  isActive,
  isBatchProcessing,
  isParsingPdf,
  onSelect,
  onRunOCR,
  onDelete,
  onSplit
}: PageItemProps) => {
  const hasImages = page.blocks.some(b => b.type === "image");
  const itemRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    // Only auto-scroll when in batch processing or when explicitly selected
    if (isActive && itemRef.current) {
      itemRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isActive]);

  return (
    <div
      ref={itemRef}
      onClick={() => onSelect(page.id)}
      className={`group relative flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
        isActive 
          ? "border-indigo-500/50 bg-indigo-950/20 shadow-md" 
          : "border-transparent hover:bg-gray-800/40 text-gray-400 hover:text-gray-200"
      }`}
    >
      {/* Thumbnail */}
      <div className={`relative w-12 h-16 bg-[#121217] rounded-md border overflow-hidden flex-shrink-0 transition-colors ${
        hasImages ? "border-indigo-500/40" : "border-gray-800"
      }`}>
        <img 
          src={page.image} 
          alt={page.name} 
          className="w-full h-full object-cover opacity-85 hover:opacity-100 transition-opacity"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
        <div className="absolute top-0.5 left-0.5 bg-black/60 text-white font-mono text-[9px] px-1 rounded-sm">
          #{index + 1}
        </div>
        {hasImages && (
          <div className="absolute bottom-0 right-0 bg-indigo-600 p-0.5 rounded-tl-sm shadow-sm" title="Trang có chứa hình ảnh">
            <ImageIcon className="w-2.5 h-2.5 text-white" />
          </div>
        )}
      </div>

      {/* Details */}
      <div className="flex-1 min-w-0 pr-6">
        <div className="flex items-center gap-1.5 mb-1">
          <h4 className={`text-xs font-semibold truncate transition-all ${
            isActive ? "text-indigo-200 font-bold" : "text-gray-300"
          }`}>
            {page.name}
          </h4>
          {hasImages && !isActive && <ImageIcon className="w-3 h-3 text-indigo-400 flex-shrink-0" />}
        </div>
        
        {/* Status badge */}
        <div className="flex items-center gap-1.5">
          {page.ocrStatus === "idle" && (
            <span className="inline-flex items-center gap-1 text-[10px] text-gray-400 bg-[#0F0F12] px-1.5 py-0.5 rounded border border-gray-800">
              Sẵn sàng OCR
            </span>
          )}
          {page.ocrStatus === "processing" && (
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-400 bg-amber-950/40 px-1.5 py-0.5 rounded font-medium border border-amber-800/30">
              <Loader2 className="w-2.5 h-2.5 animate-spin" />
              Đang nhận dạng...
            </span>
          )}
          {page.ocrStatus === "completed" && (
            <span className="inline-flex items-center gap-1 text-[10px] text-indigo-400 bg-indigo-950/40 px-1.5 py-0.5 rounded font-semibold border border-indigo-500/30">
              <CheckCircle2 className="w-2.5 h-2.5" />
              Đã OCR ({page.blocks.length} khối)
            </span>
          )}
          {page.ocrStatus === "failed" && (
            <span className="inline-flex items-center gap-1 text-[10px] text-rose-450 bg-rose-955/40 px-1.5 py-0.5 rounded font-medium border border-rose-850/30">
              <AlertTriangle className="w-2.5 h-2.5" />
              Lỗi OCR
            </span>
          )}
        </div>
      </div>

      {/* Action buttons */}
      <div className={`absolute right-2 top-2 flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10 ${(isBatchProcessing || isParsingPdf) ? "pointer-events-none" : ""}`}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm(`Bạn có chắc chắn muốn chia đôi trang sách "${page.name}" thành hai trang đơn lẻ (Trái & Phải) không?\nHành động này sẽ thay thế trang hiện tại bằng hai trang đã được cắt dọc chính giữa.`)) {
              onSplit(page.id);
            }
          }}
          disabled={isBatchProcessing || isParsingPdf}
          className="p-1.5 text-gray-400 hover:text-indigo-400 rounded-lg hover:bg-[#0F0F12] border border-transparent hover:border-gray-800 shadow-md bg-[#16161D]/90 disabled:opacity-30"
          title="Chia đôi trang sách quét (Scan đôi)"
        >
          <Scissors className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete(page.id);
          }}
          disabled={isBatchProcessing || isParsingPdf}
          className="p-1.5 text-gray-400 hover:text-rose-450 rounded-lg hover:bg-[#0F0F12] border border-transparent hover:border-gray-800 shadow-md bg-[#16161D]/90 disabled:opacity-30"
          title="Xóa trang"
        >
          <Plus className="w-3.5 h-3.5 rotate-45" />
        </button>
      </div>

      {/* Direct run OCR button if idle or failed */}
      {page.ocrStatus !== "processing" && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onSelect(page.id);
            onRunOCR(page);
          }}
          data-ocr-btn={page.id}
          disabled={isBatchProcessing || isParsingPdf}
          className={`absolute bottom-2 right-2 px-2 py-1 text-[10px] rounded-md font-medium border shadow-md transition-all disabled:opacity-30 ${
            page.ocrStatus === "completed"
              ? "bg-[#121217] border-gray-800 text-gray-450 hover:bg-gray-800 hover:text-gray-205 text-gray-400 hover:text-gray-200"
              : "bg-indigo-650 bg-indigo-600 border-indigo-650 border-indigo-600 text-white hover:bg-indigo-550 hover:bg-indigo-500"
          }`}
        >
          {page.ocrStatus === "completed" ? "Nhận dạng lại" : "Chạy OCR"}
        </button>
      )}
    </div>
  );
});
