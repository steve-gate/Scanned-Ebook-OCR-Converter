import { DocumentPage } from "../types";

const DB_NAME = "VietScanDB";
const PAGES_STORE = "pages";
const METADATA_STORE = "metadata";
const DB_VERSION = 1;

// Initialize the IndexedDB
export function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: any) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(PAGES_STORE)) {
        db.createObjectStore(PAGES_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(METADATA_STORE)) {
        db.createObjectStore(METADATA_STORE);
      }
    };

    request.onsuccess = (event: any) => {
      resolve(event.target.result);
    };

    request.onerror = (event: any) => {
      reject(event.target.error || new Error("Failed to open IndexedDB"));
    };
  });
}

// Load all pages, maintaining the original order from metadata
export async function loadPages(): Promise<DocumentPage[]> {
  try {
    const db = await openDB();
    
    // Get ordered ID sequence
    const orderedIds: string[] = await new Promise((resolve, reject) => {
      const transaction = db.transaction(METADATA_STORE, "readonly");
      const store = transaction.objectStore(METADATA_STORE);
      const request = store.get("page_order");
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("Error loading page order"));
    });

    // Get all page elements
    const allPages: DocumentPage[] = await new Promise((resolve, reject) => {
      const transaction = db.transaction(PAGES_STORE, "readonly");
      const store = transaction.objectStore(PAGES_STORE);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error || new Error("Error loading pages"));
    });

    // Reconstruct the ordered array
    const pageMap = new Map<string, DocumentPage>();
    allPages.forEach(p => pageMap.set(p.id, p));

    const sortedPages: DocumentPage[] = [];
    // First, align by ordered IDs
    orderedIds.forEach(id => {
      const page = pageMap.get(id);
      if (page) {
        sortedPages.push(page);
        pageMap.delete(id); // Remove matched
      }
    });

    // Append any pages that might have been saved but not recorded in the order list for safety
    pageMap.forEach(page => {
      sortedPages.push(page);
    });

    return sortedPages;
  } catch (error) {
    console.error("Failed to load pages from IndexedDB:", error);
    return [];
  }
}

// Save all pages and their specific display sequence
export async function savePagesAndOrder(pages: DocumentPage[]): Promise<void> {
  try {
    const db = await openDB();

    await new Promise<void>((resolve, reject) => {
      // Use both stores in one transaction
      const transaction = db.transaction([PAGES_STORE, METADATA_STORE], "readwrite");
      const pStore = transaction.objectStore(PAGES_STORE);
      const mStore = transaction.objectStore(METADATA_STORE);
      
      pStore.clear();
      
      pages.forEach(page => {
        pStore.put(page);
      });

      const orderedIds = pages.map(p => p.id);
      mStore.put(orderedIds, "page_order");

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Failed to save pages and order"));
    });

  } catch (error) {
    console.error("Failed to save all pages to IndexedDB:", error);
  }
}

// Efficiently add multiple pages without clearing the store
export async function addPagesToDB(newPages: DocumentPage[], allPages: DocumentPage[]): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([PAGES_STORE, METADATA_STORE], "readwrite");
      const pStore = transaction.objectStore(PAGES_STORE);
      const mStore = transaction.objectStore(METADATA_STORE);

      newPages.forEach(page => {
        pStore.put(page);
      });

      const orderedIds = allPages.map(p => p.id);
      mStore.put(orderedIds, "page_order");

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Failed to add pages"));
    });
  } catch (error) {
    console.error("Failed to add pages to DB:", error);
  }
}

// Quick action to save/update a single page's metadata (avoids writing other giant base64 image strings)
export async function saveSinglePage(page: DocumentPage): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(PAGES_STORE, "readwrite");
      const store = transaction.objectStore(PAGES_STORE);
      const request = store.put(page);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error("Failed to update page"));
    });
  } catch (error) {
    console.error("Failed to save single page:", page.id, error);
  }
}

// Quick action to delete a single page and update order
export async function deleteSinglePage(id: string, remainingPages: DocumentPage[]): Promise<void> {
  try {
    const db = await openDB();
    
    // 1. Delete from pages store
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(PAGES_STORE, "readwrite");
      const store = transaction.objectStore(PAGES_STORE);
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error("Failed to delete page"));
    });

    // 2. Save remaining order
    const orderedIds = remainingPages.map(p => p.id);
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(METADATA_STORE, "readwrite");
      const store = transaction.objectStore(METADATA_STORE);
      const request = store.put(orderedIds, "page_order");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error("Failed to update order after delete"));
    });
  } catch (error) {
    console.error("Failed to delete page:", id, error);
  }
}

// Reset database completely
export async function clearAllDatabase(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([PAGES_STORE, METADATA_STORE], "readwrite");
      const pStore = transaction.objectStore(PAGES_STORE);
      const mStore = transaction.objectStore(METADATA_STORE);
      pStore.clear();
      mStore.clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Failed to clear stores"));
    });
  } catch (error) {
    console.error("Failed to clear database:", error);
  }
}
