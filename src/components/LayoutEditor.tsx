/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { 
  Plus, 
  Trash2, 
  ArrowUp, 
  ArrowDown, 
  Type as FontIcon, 
  Layout, 
  Grid, 
  ChevronLeft, 
  ChevronRight, 
  Settings,
  X,
  RefreshCw,
  Eye,
  EyeOff,
  Maximize2,
  Loader2,
  AlertTriangle,
  Scissors
} from "lucide-react";
import { DocumentPage, OCRBlock, BlockType } from "../types";

interface LayoutEditorProps {
  page: DocumentPage | null;
  onUpdatePage: (id: string, updated: Partial<DocumentPage>) => void;
  onSplitPage: (id: string) => void;
}

const TYPE_COLORS: Record<BlockType, { border: string; bg: string; text: string; label: string }> = {
  heading1: { border: "border-red-500", bg: "bg-red-500/10", text: "text-red-700", label: "Tiêu đề lớn (Chapter)" },
  heading2: { border: "border-orange-500", bg: "bg-orange-500/10", text: "text-orange-700", label: "Tiêu đề nhỏ (Section)" },
  paragraph: { border: "border-emerald-500", bg: "bg-emerald-500/10", text: "text-emerald-700", label: "Đoạn văn" },
  header: { border: "border-purple-500", bg: "bg-purple-500/10", text: "text-purple-700", label: "Tiêu đề trang (Header)" },
  footer: { border: "border-blue-500", bg: "bg-blue-500/10", text: "text-blue-700", label: "Ghi chú chân trang (Footer)" },
  "page-number": { border: "border-amber-500", bg: "bg-amber-500/10", text: "text-amber-700", label: "Số trang" },
  noise: { border: "border-dashed border-gray-400 font-normal", bg: "bg-gray-400/5", text: "text-gray-500", label: "Nhiễu / Bỏ qua" },
  image: { border: "border-sky-500", bg: "bg-sky-500/10", text: "text-sky-700", label: "Hình ảnh / Minh họa" }
};

// Helper to visually re-index and re-sort blocks from top-to-bottom & left-to-right with high geometric accuracy
const autoSortBlocksList = (blocks: OCRBlock[]): OCRBlock[] => {
  if (blocks.length === 0) return [];

  // Group into logical "lines" or "rows" based on vertical overlap/alignment
  const rows: OCRBlock[][] = [];
  const sortedByY = [...blocks].sort((a, b) => a.box.ymin - b.box.ymin);

  for (const block of sortedByY) {
    let placed = false;
    for (const row of rows) {
      const rowYMin = Math.min(...row.map(b => b.box.ymin));
      const rowYMax = Math.max(...row.map(b => b.box.ymax));
      const rowCenter = (rowYMin + rowYMax) / 2;
      
      const blockCenter = (block.box.ymin + block.box.ymax) / 2;
      const blockHeight = block.box.ymax - block.box.ymin || 1;
      
      const verticalOverlap = Math.min(rowYMax, block.box.ymax) - Math.max(rowYMin, block.box.ymin);
      const isVerticallyAligned = Math.abs(rowCenter - blockCenter) < blockHeight * 0.45;
      const hasSignificantOverlap = verticalOverlap > blockHeight * 0.5;

      if (isVerticallyAligned || hasSignificantOverlap) {
        row.push(block);
        placed = true;
        break;
      }
    }
    if (!placed) {
      rows.push([block]);
    }
  }

  // Final sort: Top-to-bottom lines, then Left-to-right within lines
  return rows
    .sort((a, b) => {
      const aY = Math.min(...a.map(bl => bl.box.ymin));
      const bY = Math.min(...b.map(bl => bl.box.ymin));
      return aY - bY;
    })
    .flatMap(row => row.sort((a, b) => a.box.xmin - b.box.xmin))
    .map((block, idx) => ({
      ...block,
      order: idx + 1
    }));
};

export function LayoutEditor({ page, onUpdatePage, onSplitPage }: LayoutEditorProps) {
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [showOverlays, setShowOverlays] = useState<boolean>(true);
  const [isZoomedImage, setIsZoomedImage] = useState<boolean>(false);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const visualStageRef = useRef<HTMLDivElement>(null);

  // Keep a stable up-to-date ref of current page for asynchronous mouse drag handlers
  const pageRef = useRef(page);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  const [dragState, setDragState] = useState<{
    mode: 'move' | 'resize-nw' | 'resize-ne' | 'resize-sw' | 'resize-se' | 'create';
    startPercentX: number;
    startPercentY: number;
    blockId: string;
    originalBox: { ymin: number; xmin: number; ymax: number; xmax: number };
  } | null>(null);

  const dragStateRef = useRef(dragState);
  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  // Get active block
  const activeBlock = page?.blocks.find(b => b.id === selectedBlockId);

  // Auto-select first block when page updates
  useEffect(() => {
    if (page && page.blocks.length > 0 && !selectedBlockId) {
      // Find lowest order block
      const sorted = [...page.blocks].sort((a, b) => a.order - b.order);
      setSelectedBlockId(sorted[0].id);
    } else if (!page || page.blocks.length === 0) {
      setSelectedBlockId(null);
    }
  }, [page, selectedBlockId]);

  // Handle visual dragging & resizing window bindings
  useEffect(() => {
    if (!dragState || !visualStageRef.current) return;

    const handleMouseMove = (e: MouseEvent) => {
      const currentDrag = dragStateRef.current;
      const currentPage = pageRef.current;
      if (!currentDrag || !visualStageRef.current || !currentPage) return;

      const rect = visualStageRef.current.getBoundingClientRect();
      const percentX = ((e.clientX - rect.left) / rect.width) * 100;
      const percentY = ((e.clientY - rect.top) / rect.height) * 100;

      const dx = percentX - currentDrag.startPercentX;
      const dy = percentY - currentDrag.startPercentY;
      const { originalBox, blockId, mode } = currentDrag;

      let newBox = { ...originalBox };

      if (mode === 'move') {
        const width = originalBox.xmax - originalBox.xmin;
        const height = originalBox.ymax - originalBox.ymin;

        let newXmin = originalBox.xmin + dx;
        let newYmin = originalBox.ymin + dy;

        // Keep inside bounds 0-100
        if (newXmin < 0) newXmin = 0;
        if (newYmin < 0) newYmin = 0;
        if (newXmin + width > 100) newXmin = 100 - width;
        if (newYmin + height > 100) newYmin = 100 - height;

        newBox = {
          xmin: newXmin,
          ymin: newYmin,
          xmax: newXmin + width,
          ymax: newYmin + height,
        };
      } else if (mode === 'create') {
        const currentY = Math.max(0, Math.min(100, percentY));
        const currentX = Math.max(0, Math.min(100, percentX));

        newBox = {
          ymin: Math.min(currentDrag.startPercentY, currentY),
          xmin: Math.min(currentDrag.startPercentX, currentX),
          ymax: Math.max(currentDrag.startPercentY, currentY),
          xmax: Math.max(currentDrag.startPercentX, currentX),
        };
      } else if (mode === 'resize-se') {
        newBox.xmax = Math.max(originalBox.xmin + 1, Math.min(100, originalBox.xmax + dx));
        newBox.ymax = Math.max(originalBox.ymin + 1, Math.min(100, originalBox.ymax + dy));
      } else if (mode === 'resize-sw') {
        newBox.xmin = Math.max(0, Math.min(originalBox.xmax - 1, originalBox.xmin + dx));
        newBox.ymax = Math.max(originalBox.ymin + 1, Math.min(100, originalBox.ymax + dy));
      } else if (mode === 'resize-ne') {
        newBox.xmax = Math.max(originalBox.xmin + 1, Math.min(100, originalBox.xmax + dx));
        newBox.ymin = Math.max(0, Math.min(originalBox.ymax - 1, originalBox.ymin + dy));
      } else if (mode === 'resize-nw') {
        newBox.xmin = Math.max(0, Math.min(originalBox.xmax - 1, originalBox.xmin + dx));
        newBox.ymin = Math.max(0, Math.min(originalBox.ymax - 1, originalBox.ymin + dy));
      }

      // Round to 1 decimal place to prevent fractional floating points
      newBox.xmin = Math.round(newBox.xmin * 10) / 10;
      newBox.xmax = Math.round(newBox.xmax * 10) / 10;
      newBox.ymin = Math.round(newBox.ymin * 10) / 10;
      newBox.ymax = Math.round(newBox.ymax * 10) / 10;

      const nextBlocks = currentPage.blocks.map(b => {
        if (b.id === blockId) {
          return { ...b, box: newBox };
        }
        return b;
      });
      onUpdatePage(currentPage.id, { blocks: nextBlocks });
    };

    const handleMouseUp = () => {
      const currentDrag = dragStateRef.current;
      const currentPage = pageRef.current;
      if (currentDrag && currentPage) {
        const { blockId, mode } = currentDrag;
        const targetBlock = currentPage.blocks.find(b => b.id === blockId);
        if (targetBlock) {
          if (mode === 'create') {
            const w = targetBlock.box.xmax - targetBlock.box.xmin;
            const h = targetBlock.box.ymax - targetBlock.box.ymin;
            // Delete accidental tiny clicks/micro-drags
            if (w < 1.5 || h < 1.5) {
              const filtered = currentPage.blocks.filter(b => b.id !== blockId);
              const sorted = [...filtered].sort((a,b) => a.order - b.order);
              const reindexed = sorted.map((b, idx) => ({ ...b, order: idx + 1 }));
              onUpdatePage(currentPage.id, { blocks: reindexed });
              setSelectedBlockId(reindexed[0]?.id || null);
            }
            // Keep the manually drawn block's order without auto-scrambling the list
          }
          // Do not automatically re-sort layout order when moving or resizing, protecting user's manual overrides!
        }
      }
      setDragState(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragState, onUpdatePage]);

  if (!page) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#121217] p-8 text-center h-full">
        <Layout className="w-12 h-12 text-gray-700 mb-3 animate-pulse" />
        <h3 className="text-sm font-semibold text-gray-400 mb-1">Chưa chọn trang sách</h3>
        <p className="text-xs text-gray-500 max-w-sm">Tạo hoặc lựa chọn một trang sách từ danh sách bên trái để bắt đầu hiệu chỉnh OCR và bố cục.</p>
      </div>
    );
  }

  const handleUpdateBlock = (blockId: string, updatedBlock: Partial<OCRBlock>) => {
    const nextBlocks = page.blocks.map(block => {
      if (block.id === blockId) {
        return { ...block, ...updatedBlock };
      }
      return block;
    });
    onUpdatePage(page.id, { blocks: nextBlocks });
  };

  const handleMoveBlockOrder = (blockId: string, direction: 'up' | 'down') => {
    const blocksCopy = [...page.blocks].sort((a, b) => a.order - b.order);
    const index = blocksCopy.findIndex(b => b.id === blockId);
    if (index === -1) return;

    if (direction === 'up' && index > 0) {
      const current = blocksCopy[index];
      const prev = blocksCopy[index - 1];
      const tempOrder = current.order;
      current.order = prev.order;
      prev.order = tempOrder;
    } else if (direction === 'down' && index < blocksCopy.length - 1) {
      const current = blocksCopy[index];
      const next = blocksCopy[index + 1];
      const tempOrder = current.order;
      current.order = next.order;
      next.order = tempOrder;
    }

    onUpdatePage(page.id, { blocks: blocksCopy });
  };

  const handleDeleteBlock = (blockId: string) => {
    const filtered = page.blocks.filter(b => b.id !== blockId);
    const sorted = [...filtered].sort((a, b) => a.order - b.order);
    const reindexed = sorted.map((b, idx) => ({ ...b, order: idx + 1 }));

    onUpdatePage(page.id, { blocks: reindexed });
    if (selectedBlockId === blockId) {
      setSelectedBlockId(reindexed[0]?.id || null);
    }
  };

  const handleAddBlock = () => {
    const newBlock: OCRBlock = {
      id: `man_block_${Date.now()}`,
      text: "",
      type: "paragraph",
      box: { ymin: 40, xmin: 20, ymax: 50, xmax: 80 }, // Center
      order: page.blocks.length + 1
    };
    const reordered = autoSortBlocksList([...page.blocks, newBlock]);
    onUpdatePage(page.id, { blocks: reordered });
    setSelectedBlockId(newBlock.id);
  };

  // Fine-tune bounding-boxes with nudgers
  const nudgeBox = (side: 'ymin' | 'xmin' | 'ymax' | 'xmax', amount: number) => {
    if (!activeBlock) return;
    const box = { ...activeBlock.box };
    box[side] = Math.max(0, Math.min(100, box[side] + amount));
    handleUpdateBlock(activeBlock.id, { box });
  };

  // Drag on image background to draw a new block
  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (page.ocrStatus !== 'completed' || !visualStageRef.current) return;

    // Check if we clicked directly on the image background or spacer wrapper
    const targetHtml = e.target as HTMLElement;
    if (targetHtml.tagName === 'IMG' || targetHtml === e.currentTarget) {
      e.preventDefault();
      const rect = visualStageRef.current.getBoundingClientRect();
      const percentX = ((e.clientX - rect.left) / rect.width) * 100;
      const percentY = ((e.clientY - rect.top) / rect.height) * 100;

      const newId = `man_block_${Date.now()}`;
      const newOrder = page.blocks.length + 1;
      const initialBox = {
        ymin: Math.round(Math.max(0, Math.min(100, percentY)) * 10) / 10,
        xmin: Math.round(Math.max(0, Math.min(100, percentX)) * 10) / 10,
        ymax: Math.round(Math.max(0, Math.min(100, percentY)) * 10) / 10,
        xmax: Math.round(Math.max(0, Math.min(100, percentX)) * 10) / 10,
      };

      const newBlock: OCRBlock = {
        id: newId,
        text: "",
        type: "paragraph",
        box: initialBox,
        order: newOrder
      };

      onUpdatePage(page.id, { blocks: [...page.blocks, newBlock] });
      setSelectedBlockId(newId);

      setDragState({
        mode: 'create',
        startPercentX: percentX,
        startPercentY: percentY,
        blockId: newId,
        originalBox: initialBox
      });
    }
  };

  // Drag block body to reposition it
  const handleBlockMouseDown = (e: React.MouseEvent, blockId: string, box: { ymin: number; xmin: number; ymax: number; xmax: number }) => {
    e.stopPropagation();
    if (page.ocrStatus !== 'completed' || !visualStageRef.current) return;

    setSelectedBlockId(blockId);

    const rect = visualStageRef.current.getBoundingClientRect();
    const percentX = ((e.clientX - rect.left) / rect.width) * 100;
    const percentY = ((e.clientY - rect.top) / rect.height) * 100;

    setDragState({
      mode: 'move',
      startPercentX: percentX,
      startPercentY: percentY,
      blockId,
      originalBox: { ...box }
    });
  };

  // Drag corner resizer handles to co-duỗi/scale
  const handleResizeMouseDown = (
    e: React.MouseEvent,
    blockId: string,
    box: { ymin: number; xmin: number; ymax: number; xmax: number },
    mode: 'resize-nw' | 'resize-ne' | 'resize-sw' | 'resize-se'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (page.ocrStatus !== 'completed' || !visualStageRef.current) return;

    const rect = visualStageRef.current.getBoundingClientRect();
    const percentX = ((e.clientX - rect.left) / rect.width) * 100;
    const percentY = ((e.clientY - rect.top) / rect.height) * 100;

    setDragState({
      mode,
      startPercentX: percentX,
      startPercentY: percentY,
      blockId,
      originalBox: { ...box }
    });
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row h-full min-h-0 bg-[#0F0F12]">
      {/* LEFT: Scanned Page and Canvas Bounding-box Overlay */}
      <div className="flex-1 flex flex-col border-r border-gray-800 bg-[#121217] relative min-h-[300px] md:min-h-0 p-4 select-none">
        {/* Visual Tip banner */}
        <div className="mb-2 bg-[#0F0F12] px-3 py-1.5 rounded-lg border border-gray-800 text-[11px] text-gray-400 flex items-center gap-1.5 select-none">
          <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-pulse"></span>
          <span><strong>Bản đồ bố cục:</strong> Kéo chuột trên ảnh để tự vẽ ô chọn mới. Kéo giãn ở 4 góc của ô đang chọn để tinh chỉnh tùy ý.</span>
        </div>

        <div className="flex items-center justify-between mb-3 bg-[#16161D] p-2 rounded-xl shadow-md border border-gray-800">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-gray-300">Trình xem ảnh quét gốc</span>
            <span className="px-1.5 py-0.5 bg-[#0F0F12] text-[10px] text-indigo-400 rounded font-semibold border border-indigo-900/30">Sắp xếp: Tự động</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                if (confirm(`Bạn có chắc chắn muốn chia đôi trang sách quét "${page.name}" thành hai trang đơn lẻ (Trái & Phải) không?\nHành động này tự động cắt dọc chính giữa hình ảnh và lưu thành hai trang mới độc lập.`)) {
                  onSplitPage(page.id);
                }
              }}
              className="p-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-all bg-indigo-950/50 border-indigo-500/40 text-indigo-300 hover:bg-indigo-900/50 cursor-pointer"
              title="Cắt dọc phân chia trang sách scan kép thành trang trái & trang phải"
            >
              <Scissors className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              <span>Cắt đôi trang sách</span>
            </button>

            <button
              onClick={() => setShowOverlays(!showOverlays)}
              className={`p-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition-all ${
                showOverlays 
                  ? 'bg-indigo-950/40 border-indigo-500/30 text-indigo-300' 
                  : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'
              }`}
              title="Hiện/Ẩn khung bao nhận dạng"
            >
              {showOverlays ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>Khung bao</span>
            </button>

            <button
              onClick={() => setIsZoomedImage(!isZoomedImage)}
              className={`p-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition-all ${
                isZoomedImage
                  ? 'bg-indigo-950/40 border-indigo-500/30 text-indigo-300' 
                  : 'bg-gray-800 border-gray-700 text-gray-300 hover:bg-gray-700'
              }`}
              title="Phóng to ảnh quét"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Page status header if processing/failed */}
        {page.ocrStatus === "processing" && (
          <div className="absolute inset-0 bg-[#0F0F12]/85 backdrop-blur-xs z-20 flex flex-col items-center justify-center p-4">
            <Loader2 className="w-10 h-10 text-indigo-500 animate-spin mb-3" />
            <span className="text-sm font-semibold text-gray-200">Trí tuệ Nhân tạo đang đọc trang này...</span>
            <span className="text-xs text-indigo-400 font-semibold mt-1 bg-indigo-950/40 px-2 py-1 rounded border border-indigo-500/30 text-center max-w-sm">
              Sử dụng Gemini 3.5 Flash để nhận dạng tiếng Việt, rà bố cục.
            </span>
            <span className="text-[10px] text-gray-500 mt-2 bg-[#121217] px-2.5 py-1 rounded border border-gray-800 text-center max-w-xs leading-relaxed">
              * Hệ thống tự động xử lý và thử lại (Auto-Retry) nếu máy chủ AI đang tải nặng. Vui lòng giữ kết nối.
            </span>
          </div>
        )}

        {page.ocrStatus === "failed" && (
          <div className="absolute inset-0 bg-[#0F0F12]/95 z-20 flex flex-col items-center justify-center p-6 text-center">
            <AlertTriangle className="w-12 h-12 text-rose-500 mb-3" />
            <h4 className="text-sm font-bold text-gray-200 mb-2">Thao tác OCR không thành công</h4>
            <p className="text-xs text-rose-400 max-w-md mb-4 bg-rose-955/20 p-3 rounded-lg border border-rose-900/30 text-left font-mono whitespace-pre-wrap">
              {page.error || "Gặp sự cố không mong muốn."}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  onUpdatePage(page.id, { ocrStatus: 'idle', error: undefined });
                }}
                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-xl text-xs font-semibold border border-gray-700 transition-all"
              >
                Hủy bỏ
              </button>
              <button
                onClick={() => {
                  // This is tricky as we need to trigger the OCR runner in DocumentManager
                  // But we can just set status back to idle and the user can click 'Chạy OCR' 
                  // or we can expose a retry function. For now, let's just make it easier to reach.
                  const btn = document.querySelector(`[data-ocr-btn="${page.id}"]`) as HTMLButtonElement;
                  if (btn) btn.click();
                  else onUpdatePage(page.id, { ocrStatus: 'idle', error: undefined });
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-lg transition-all flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Thử lại trang này
              </button>
            </div>
          </div>
        )}

        {/* The visual canvas viewport */}
        <div 
          ref={imageContainerRef}
          className="flex-1 overflow-auto flex items-center justify-center relative bg-[#0F0F12] rounded-xl border border-gray-800 p-2 min-h-0"
        >
          <div 
            ref={visualStageRef}
            onMouseDown={handleStageMouseDown}
            className={`relative max-h-full ${isZoomedImage ? 'w-[120%] h-[120%] max-h-none' : 'h-full max-h-[82vh]'} aspect-[8/11]`}
          >
            {/* Scanned JPEG Image */}
            <img 
              src={page.image} 
              alt={page.name} 
              className="w-full h-full object-contain pointer-events-none rounded bg-[#16161D] shadow-2xl border border-gray-850"
              referrerPolicy="no-referrer"
            />

            {/* Geometry bounding boxes layer overlay */}
            {showOverlays && page.ocrStatus === "completed" && page.blocks.map((block) => {
              const { ymin, xmin, ymax, xmax } = block.box;
              const style = TYPE_COLORS[block.type] || TYPE_COLORS.paragraph;
              const isSelected = selectedBlockId === block.id;

              return (
                <div
                  key={block.id}
                  onMouseDown={(e) => handleBlockMouseDown(e, block.id, block.box)}
                  style={{
                    position: "absolute",
                    top: `${ymin}%`,
                    left: `${xmin}%`,
                    height: `${ymax - ymin}%`,
                    width: `${xmax - xmin}%`,
                  }}
                  className={`border-2 ${style.border} ${style.bg} ${
                    isSelected ? "ring-2 ring-indigo-500 ring-offset-2 ring-offset-[#0F0F12] z-10 cursor-move" : "opacity-75 hover:opacity-100 cursor-pointer"
                  } rounded transition-all`}
                >
                  {/* Small tag sequence bubble */}
                  <div className={`absolute top-0.5 left-0.5 ${isSelected ? 'bg-indigo-600' : 'bg-[#0F0F12]/80'} text-white font-mono font-bold text-[9px] w-4.5 h-4.5 rounded-full flex items-center justify-center shadow-md`}>
                    {block.order}
                  </div>

                  {/* Quick-action format pill */}
                  {isSelected && (
                    <div className="absolute -top-6 left-0 bg-[#0F0F12] border border-gray-700 text-[9px] text-gray-300 rounded px-1.5 py-0.5 shadow-xl flex items-center gap-1.5 z-30 select-none">
                      <span className="font-semibold text-[#a5b4fc] uppercase">{block.type === 'image' ? '🖼️ Hình' : '📝 Chữ'}</span>
                      <div className="h-2 w-px bg-gray-800"></div>
                      {block.type !== 'image' ? (
                        <button
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleUpdateBlock(block.id, { type: 'image' });
                          }}
                          className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
                        >
                          Đặt làm hình
                        </button>
                      ) : (
                        <button
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleUpdateBlock(block.id, { type: 'paragraph' });
                          }}
                          className="text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                        >
                          Đặt làm chữ
                        </button>
                      )}
                    </div>
                  )}

                  {/* Drag resizing corner grabbers */}
                  {isSelected && (
                    <>
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block.id, block.box, 'resize-nw')}
                        className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-full cursor-nwse-resize z-25 hover:scale-125 transition-transform"
                      />
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block.id, block.box, 'resize-ne')}
                        className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-full cursor-nesw-resize z-25 hover:scale-125 transition-transform"
                      />
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block.id, block.box, 'resize-sw')}
                        className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-full cursor-nesw-resize z-25 hover:scale-125 transition-transform"
                      />
                      <div
                        onMouseDown={(e) => handleResizeMouseDown(e, block.id, block.box, 'resize-se')}
                        className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-indigo-600 rounded-full cursor-nwse-resize z-25 hover:scale-125 transition-transform"
                      />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT: Bounding box data and inline text corrector */}
      <div className="w-full md:w-[420px] bg-[#16161D] flex flex-col h-full min-w-0">
        <div className="p-4 border-b border-gray-800 bg-[#121217] flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2">
            <Settings className="w-4.5 h-4.5 text-gray-400" />
            <h3 className="text-sm font-semibold text-gray-200">Thông tin & Chỉnh sửa OCR</h3>
          </div>
          <div className="flex gap-1.5 flex-wrap">
            <button
              onClick={() => {
                const reordered = autoSortBlocksList(page.blocks);
                onUpdatePage(page.id, { blocks: reordered });
              }}
              disabled={page.ocrStatus !== 'completed' || page.blocks.length === 0}
              className="px-2 py-1.5 text-[11px] rounded-lg font-medium border border-gray-700 bg-[#1e1e24] text-gray-350 hover:bg-gray-700 hover:text-white flex items-center gap-1 cursor-pointer disabled:opacity-40 transition-all"
              title="Tập hợp tự động lưu sắp xếp lại thứ tự đọc từ trên xuống theo tọa độ hình học"
            >
              <RefreshCw className="w-3 h-3 text-indigo-400" /> Sắp xếp vị trí
            </button>
            <button
              onClick={handleAddBlock}
              disabled={page.ocrStatus !== 'completed'}
              className="px-2 py-1.5 text-[11px] rounded-lg font-medium border border-gray-700 bg-gray-800 text-gray-200 hover:bg-gray-700 flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-all"
            >
              <Plus className="w-3 h-3 text-indigo-400" /> Thêm khối
            </button>
          </div>
        </div>

        {/* List of blocks or editable layout detail container */}
        {page.ocrStatus === 'idle' ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <Grid className="w-10 h-10 text-gray-600 mb-2" />
            <h4 className="text-xs font-semibold text-gray-400 mb-1">Chưa có dữ liệu nhận dạng</h4>
            <p className="text-[11px] text-gray-505 text-gray-500">Click nút "Chạy OCR" ở cột bên trái để AI tiến hành quét chữ trên trang này.</p>
          </div>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Blocks flow navigation row */}
            <div className="p-3 border-b border-gray-800 bg-[#16161D] flex-shrink-0">
              <span className="text-[10px] uppercase font-bold text-gray-500 tracking-wider block mb-2">Thứ tự đọc ({page.blocks.length} khối)</span>
              <div className="flex gap-1.5 overflow-x-auto pb-1 max-w-[380px] scrollbar-thin">
                {[...page.blocks].sort((a,b)=> a.order - b.order).map((block) => {
                  const style = TYPE_COLORS[block.type] || TYPE_COLORS.paragraph;
                  const isSelected = selectedBlockId === block.id;
                  return (
                    <button
                      key={block.id}
                      onClick={() => setSelectedBlockId(block.id)}
                      className={`px-3 py-1 text-xs rounded-full border flex-shrink-0 transition-all cursor-pointer font-medium ${
                        isSelected 
                          ? 'border-indigo-500 bg-indigo-600 text-white font-semibold shadow-md' 
                          : 'border-gray-800 bg-[#0F0F12] text-gray-400 hover:bg-gray-800 hover:text-gray-200'
                      }`}
                    >
                      #{block.order} {block.type === 'noise' ? '[noise]' : block.text.slice(0, 10) + '...'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Block content and properties editor */}
            {activeBlock ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#121217] min-h-0 flex flex-col">
                {/* Block general metrics */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">Định dạng khối</label>
                      <select
                        value={activeBlock.type}
                        onChange={(e) => handleUpdateBlock(activeBlock.id, { type: e.target.value as BlockType })}
                        className="w-full text-xs p-2 border border-gray-750 border-gray-700 bg-[#0F0F12] font-semibold text-gray-300 outline-none focus:border-indigo-500"
                      >
                        {Object.entries(TYPE_COLORS).map(([type, colorConfig]) => (
                          <option key={type} value={type}>{colorConfig.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-end justify-between border border-gray-800 bg-[#0F0F12] rounded-lg p-1">
                      <div className="flex-1 flex flex-col justify-center pl-1.5">
                        <span className="text-[9px] font-semibold text-gray-500">Trình tự đọc</span>
                        <span className="text-xs font-bold text-gray-200">Vị trí #{activeBlock.order}</span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <button
                          onClick={() => handleMoveBlockOrder(activeBlock.id, 'up')}
                          className="p-1 hover:bg-gray-800 rounded-md text-gray-400 hover:text-white cursor-pointer transition-all"
                          title="Di chuyển lên"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleMoveBlockOrder(activeBlock.id, 'down')}
                          className="p-1 hover:bg-gray-800 rounded-md text-gray-400 hover:text-white cursor-pointer transition-all"
                          title="Di chuyển xuống"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Manual coordinates adjustments */}
                  <div className="p-3 bg-[#0F0F12] rounded-xl border border-gray-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Tọa độ khung bao (%)</span>
                      <span className="text-[10px] font-mono text-indigo-400 bg-indigo-950/40 border border-indigo-900/30 px-1.5 py-0.5 rounded">
                        T:{Math.round(activeBlock.box.ymin)}% L:{Math.round(activeBlock.box.xmin)}%
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94a3b8] mb-1">Trên (Y<sub>min</sub>)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Math.round(activeBlock.box.ymin)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value)));
                            const box = { ...activeBlock.box, ymin: val };
                            handleUpdateBlock(activeBlock.id, { box });
                          }}
                          className="w-full text-center text-xs p-1 bg-[#0F0F12] text-gray-200 border border-gray-800 rounded mb-1 outline-none focus:border-indigo-500"
                        />
                        <div className="flex gap-0.5 justify-center flex-wrap">
                          <button onClick={() => nudgeBox('ymin', -5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Lùi 5%">-5</button>
                          <button onClick={() => nudgeBox('ymin', -1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Lùi 1%">-1</button>
                          <button onClick={() => nudgeBox('ymin', 1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Tăng 1%">+1</button>
                          <button onClick={() => nudgeBox('ymin', 5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Tăng 5%">+5</button>
                        </div>
                      </div>

                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94a3b8] mb-1">Dưới (Y<sub>max</sub>)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Math.round(activeBlock.box.ymax)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value)));
                            const box = { ...activeBlock.box, ymax: val };
                            handleUpdateBlock(activeBlock.id, { box });
                          }}
                          className="w-full text-center text-xs p-1 bg-[#0F0F12] text-gray-200 border border-gray-800 rounded mb-1 outline-none focus:border-indigo-500"
                        />
                        <div className="flex gap-0.5 justify-center flex-wrap">
                          <button onClick={() => nudgeBox('ymax', -5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Lùi 5%">-5</button>
                          <button onClick={() => nudgeBox('ymax', -1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Lùi 1%">-1</button>
                          <button onClick={() => nudgeBox('ymax', 1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Tăng 1%">+1</button>
                          <button onClick={() => nudgeBox('ymax', 5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Tăng 5%">+5</button>
                        </div>
                      </div>

                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94a3b8] mb-1">Trái (X<sub>min</sub>)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Math.round(activeBlock.box.xmin)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value)));
                            const box = { ...activeBlock.box, xmin: val };
                            handleUpdateBlock(activeBlock.id, { box });
                          }}
                          className="w-full text-center text-xs p-1 bg-[#0F0F12] text-gray-200 border border-gray-800 rounded mb-1 outline-none focus:border-indigo-500"
                        />
                        <div className="flex gap-0.5 justify-center flex-wrap">
                          <button onClick={() => nudgeBox('xmin', -5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Lùi 5%">-5</button>
                          <button onClick={() => nudgeBox('xmin', -1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Lùi 1%">-1</button>
                          <button onClick={() => nudgeBox('xmin', 1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Tăng 1%">+1</button>
                          <button onClick={() => nudgeBox('xmin', 5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Tăng 5%">+5</button>
                        </div>
                      </div>

                      <div className="flex flex-col items-center">
                        <span className="text-[9px] text-[#94a3b8] mb-1">Phải (X<sub>max</sub>)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Math.round(activeBlock.box.xmax)}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value)));
                            const box = { ...activeBlock.box, xmax: val };
                            handleUpdateBlock(activeBlock.id, { box });
                          }}
                          className="w-full text-center text-xs p-1 bg-[#0F0F12] text-gray-200 border border-gray-800 rounded mb-1 outline-none focus:border-indigo-500"
                        />
                        <div className="flex gap-0.5 justify-center flex-wrap">
                          <button onClick={() => nudgeBox('xmax', -5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Lùi 5%">-5</button>
                          <button onClick={() => nudgeBox('xmax', -1)} className="px-1 py-0.5 text-[9px] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Lùi 1%">-1</button>
                          <button onClick={() => nudgeBox('xmax', 1)} className="px-1 py-0.5 text-[9px] bg-[#1d1d23] bg-gray-800 hover:bg-gray-700 text-white rounded border border-gray-750" title="Tăng 1%">+1</button>
                          <button onClick={() => nudgeBox('xmax', 5)} className="px-1 py-0.5 text-[8px] bg-indigo-950/40 text-indigo-300 rounded hover:bg-indigo-900" title="Tăng 5%">+5</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Inline text corrector textarea */}
                <div className="flex-1 flex flex-col space-y-1.5 min-h-[160px]">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Hiệu đính văn bản</label>
                    <span className="text-[9px] text-gray-500">{activeBlock.text.length} ký tự</span>
                  </div>
                  <textarea
                    value={activeBlock.text}
                    onChange={(e) => handleUpdateBlock(activeBlock.id, { text: e.target.value })}
                    className="flex-1 p-3 border border-gray-805 border-gray-800 rounded-xl focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-xs text-gray-200 leading-relaxed font-sans resize-none shadow-md bg-[#0F0F12] placeholder-gray-400 outline-none"
                    placeholder={
                      activeBlock.type === 'image'
                        ? "Nhập chú thích hoặc mô tả của hình vẽ/ảnh tại đây (không bắt buộc)..."
                        : activeBlock.type === 'noise'
                        ? "Khối nhiễu sẽ tự động bị bỏ qua khi xuất bản ebook..."
                        : "Vẽ tay phân vùng thành công! Nhập hoặc hiệu đính nội dung văn bản ở đây. Nếu đây là Sơ đồ/Hình minh họa, hãy chọn Định dạng khối là 'Hình ảnh / Minh họa' ở phía trên."
                    }
                  />
                </div>

                {/* Delete button block */}
                <button
                  onClick={() => handleDeleteBlock(activeBlock.id)}
                  className="w-full py-2.5 border border-rose-900/40 text-rose-400 bg-rose-950/20 hover:bg-rose-900/30 transition-all font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa khối văn bản này
                </button>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 bg-[#121217] text-center text-gray-500 text-xs font-semibold">
                Vui lòng chọn một khối văn bản bằng cách nhấp chuột vào ảnh gốc bên trái hoặc tab danh sách phía trên.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
