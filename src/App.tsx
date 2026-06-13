/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { DocumentPage } from "./types";
import { DocumentManager } from "./components/DocumentManager";
import { LayoutEditor } from "./components/LayoutEditor";
import { ExportPanel } from "./components/ExportPanel";
import { BookOpen, Sparkles, HelpCircle } from "lucide-react";
import { loadPages, savePagesAndOrder, saveSinglePage, deleteSinglePage, clearAllDatabase, addPagesToDB } from "./lib/db";

export default function App() {
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);

  // Load saved book pages on mount
  useEffect(() => {
    async function initAndLoad() {
      try {
        const savedPages = await loadPages();
        if (savedPages && savedPages.length > 0) {
          // Reset any pages that were stuck in 'processing' state
          const sanitizedPages = savedPages.map(page => 
            page.ocrStatus === 'processing' 
              ? { ...page, ocrStatus: 'idle' as const } 
              : page
          );
          setPages(sanitizedPages);
          setSelectedPageId(sanitizedPages[0].id);
        }
      } catch (err) {
        console.error("Lỗi khi phục hồi danh sách trang từ Database:", err);
      }
    }
    initAndLoad();
  }, []);

  const activePage = pages.find((p) => p.id === selectedPageId) || null;

  const handleAddPages = (newPages: DocumentPage[]) => {
    setPages((prev) => {
      const updated = [...prev, ...newPages];
      // Use incremental add instead of clear-and-put-all
      addPagesToDB(newPages, updated);
      return updated;
    });
  };

  const handleSelectPage = (id: string) => {
    setSelectedPageId(id);
  };

  const handleUpdatePage = (id: string, updated: Partial<DocumentPage>) => {
    setPages((prev) => {
      const pageIndex = prev.findIndex((p) => p.id === id);
      if (pageIndex === -1) return prev;

      const updatedPage = { ...prev[pageIndex], ...updated };
      // Save only this single updated page to database (extremely fast)
      saveSinglePage(updatedPage);

      const nextPages = [...prev];
      nextPages[pageIndex] = updatedPage;
      return nextPages;
    });
  };

  const handleDeletePage = (id: string) => {
    setPages((prev) => {
      const remaining = prev.filter((page) => page.id !== id);
      // Delete page and write updated order configuration to database
      deleteSinglePage(id, remaining);
      return remaining;
    });
    
    if (selectedPageId === id) {
      setSelectedPageId(null);
    }
  };

  const handleSplitPage = async (id: string) => {
    const pageToSplit = pages.find((p) => p.id === id);
    if (!pageToSplit) return;

    try {
      const result = await new Promise<{ leftImage: string; rightImage: string }>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          try {
            const canvasLeft = document.createElement("canvas");
            const ctxLeft = canvasLeft.getContext("2d");
            const canvasRight = document.createElement("canvas");
            const ctxRight = canvasRight.getContext("2d");
            
            if (!ctxLeft || !ctxRight) {
              throw new Error("Không thể tạo Canvas 2D để chia tách");
            }

            const midX = img.width / 2;
            const width = img.width;
            const height = img.height;

            // Split visually vertical down the exact center
            canvasLeft.width = Math.floor(midX);
            canvasLeft.height = height;
            canvasRight.width = Math.ceil(width - midX);
            canvasRight.height = height;

            ctxLeft.drawImage(img, 0, 0, midX, height, 0, 0, midX, height);
            ctxRight.drawImage(img, midX, 0, width - midX, height, 0, 0, width - midX, height);

            resolve({
              leftImage: canvasLeft.toDataURL("image/jpeg", 0.95),
              rightImage: canvasRight.toDataURL("image/jpeg", 0.95)
            });
          } catch (err) {
            reject(err);
          }
        };
        img.onerror = () => reject(new Error("Lỗi tải hình ảnh để chia đôi"));
        img.src = pageToSplit.image;
      });

      // Construct two separate pages
      const leftPage: DocumentPage = {
        id: `page_${Date.now()}_left_${Math.random().toString(36).substr(2, 5)}`,
        name: `${pageToSplit.name} (Trái)`,
        image: result.leftImage,
        ocrStatus: 'idle',
        blocks: [],
        rawText: ""
      };

      const rightPage: DocumentPage = {
        id: `page_${Date.now()}_right_${Math.random().toString(36).substr(2, 5)}`,
        name: `${pageToSplit.name} (Phải)`,
        image: result.rightImage,
        ocrStatus: 'idle',
        blocks: [],
        rawText: ""
      };

      setPages((prev) => {
        const idx = prev.findIndex((p) => p.id === id);
        if (idx === -1) return prev;
        
        const nextPages = [...prev];
        // Replace original page with leftPage and rightPage in place!
        nextPages.splice(idx, 1, leftPage, rightPage);
        savePagesAndOrder(nextPages);
        return nextPages;
      });

      setSelectedPageId(leftPage.id);
    } catch (err: any) {
      console.error(err);
      alert("Không thể chia đôi trang sách quét: " + err.message);
    }
  };

  const handleReset = () => {
    if (confirm("Bạn có chắc chắn muốn xóa toàn bộ danh sách trang sách hiện tại và làm sạch cơ sở dữ liệu không?")) {
      clearAllDatabase().then(() => {
        setPages([]);
        setSelectedPageId(null);
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0F0F12] text-gray-200 font-sans">
      {/* Premium Header */}
      <header className="bg-[#16161D] border-b border-gray-800 px-6 py-4.5 shadow-md sticky top-0 z-30 select-none">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600 p-2.5 rounded-2xl text-white shadow-lg flex-shrink-0 animate-pulse">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-white tracking-tight">
                  VietScan OCR Book Creator
                </h1>
                <span className="bg-indigo-900/40 text-indigo-300 text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-indigo-500/30 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5" /> AI Gemini Powered
                </span>
              </div>
              <p className="text-xs text-gray-400 mt-0.5">
                Chuyển đổi sách quét sang PDF tìm kiếm được và EPUB tương thích mọi máy đọc thông qua OCR Việt ngữ thông minh.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleReset}
              disabled={pages.length === 0}
              className="px-3 py-1.5 border border-dashed border-gray-700 hover:border-rose-900 bg-[#121217] rounded-xl text-xs font-semibold text-gray-400 hover:text-rose-450 transition-all cursor-pointer disabled:opacity-40"
              title="Lập lại từ đầu"
            >
              Đặt lại
            </button>
            <a
              href="https://ai.studio/build"
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-1.5 bg-gray-800 border border-gray-750 rounded-xl text-xs font-semibold text-gray-300 hover:bg-gray-700 hover:text-white transition-all flex items-center gap-1.5 shadow-2xs"
            >
              <HelpCircle className="w-3.5 h-3.5" /> Trợ giúp
            </a>
          </div>
        </div>
      </header>

      {/* Main Workspace Split-panel layout */}
      <main className="flex-1 flex flex-col max-w-[1600px] w-full mx-auto p-4 lg:p-6 space-y-6 min-h-0">
        <div className="flex-1 bg-[#121217] border border-gray-800 rounded-2xl shadow-xl overflow-hidden flex flex-col md:flex-row min-h-[500px]">
          {/* Side Document panel */}
          <div className="w-full md:w-[320px] lg:w-[350px] flex-shrink-0 h-full">
            <DocumentManager
              pages={pages}
              selectedPageId={selectedPageId}
              onSelectPage={handleSelectPage}
              onAddPages={handleAddPages}
              onUpdatePage={handleUpdatePage}
              onDeletePage={handleDeletePage}
              onSplitPage={handleSplitPage}
            />
          </div>

          {/* Central Canvas layout area */}
          <div className="flex-1 min-w-0 h-full">
            <LayoutEditor 
              page={activePage} 
              onUpdatePage={handleUpdatePage} 
              onSplitPage={handleSplitPage}
            />
          </div>
        </div>

        {/* Ebook Publisher Settings & Download */}
        <ExportPanel pages={pages} />
      </main>

      {/* Aesthetic Footer */}
      <footer className="py-4 border-t border-gray-800 text-center select-none bg-[#0F0F12]">
        <span className="text-[11px] text-gray-500 font-mono tracking-wide">
          © 2026 VietScan OCR Studio &mdash; Phục vụ số hóa bảo tồn sách quốc văn Việt Nam.
        </span>
      </footer>
    </div>
  );
}
