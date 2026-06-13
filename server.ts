import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const app = express();
const PORT = 3000;

// Set up large payload limits for scanned pages
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Initialize GoogleGenAI server-side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Help helper to extract raw base64 data and mime type from data URI
function parseDataURI(dataURI: string) {
  const matches = dataURI.match(/^data:([^;]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    throw new Error("Invalid image format. Must be a valid Base64 Data URL.");
  }
  return {
    mimeType: matches[1],
    base64Data: matches[2],
  };
}

// Helper function to call an AI action with retry for transient or demand errors
async function withRetry<T>(action: () => Promise<T>, maxRetries = 4, initialDelayMs = 2500): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await action();
    } catch (error: any) {
      attempt++;
      const errorMessage = error.toString() || error.message || "";
      const isQuotaError = errorMessage.includes("429") || errorMessage.includes("RESOURCE_EXHAUSTED") || errorMessage.includes("quota");
      const isHtmlError = errorMessage.includes("<!DOCTYPE html>");
      const isTransient = 
        isHtmlError ||
        errorMessage.includes("502") ||
        errorMessage.includes("503") || 
        errorMessage.includes("UNAVAILABLE") || 
        errorMessage.includes("429") || 
        errorMessage.includes("RESOURCE_EXHAUSTED") ||
        errorMessage.includes("limit") || 
        errorMessage.includes("demand") ||
        errorMessage.includes("temporary") ||
        errorMessage.includes("overloaded") ||
        errorMessage.includes("experiencing high demand") ||
        errorMessage.includes("Internal error") ||
        errorMessage.includes("Deadline exceeded") ||
        isQuotaError;
      
      // Do not retry quota errors to avoid proxy/gateway timeout (504/502) which masks the real error.
      // Retrying quota errors takes too long and exceeds the standard proxy 30-60s timeout.
      const currentMaxRetries = isQuotaError ? 0 : (isHtmlError ? 1 : maxRetries);

      if (isTransient && attempt <= currentMaxRetries) {
        // Use exponential backoff
        const factor = isHtmlError ? 5.0 : 2.0;
        const delay = initialDelayMs * Math.pow(factor, attempt - 1) * (0.8 + Math.random() * 0.4);
        
        console.warn(`[OCR Retry] ${isQuotaError ? 'Quota/Rate Limit' : (isHtmlError ? 'Proxy/HTML' : 'Transient')} error on attempt ${attempt}/${currentMaxRetries}: "${errorMessage.substring(0, 300)}". Retrying in ${Math.round(delay)}ms...`);
        
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      throw error;
    }
  }
}

// Health Check Endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// OCR API Endpoint (Calls Gemini 1.5 Flash server-side)
app.post("/api/ocr", async (req, res) => {
  try {
    const { image, language = "vi" } = req.body;

    if (!image) {
      return res.status(400).json({ error: "Image data is required" });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY environment variable is not configured. Please add it in Settings > Secrets.",
      });
    }

    console.log(`[OCR] Processing request for language: ${language}`);
    const { mimeType, base64Data } = parseDataURI(image);
    console.log(`[OCR] Image detected: ${mimeType}, size: ${Math.round(base64Data.length / 1024)}KB`);

    const imagePart = {
      inlineData: {
        mimeType: mimeType,
        data: base64Data,
      },
    };

    const promptText = `
Perform high-quality visual OCR and layout analysis in ${language === "vi" ? "Vietnamese" : "English"} on this scanned book page.
Locate all visible blocks of content and structure them in order of natural reading flow. 

CRITICAL VISUAL ANALYSIS DIRECTIONS:
1. Identify all graphical diagrams, scientific sketches, perspective drawings, line arts, illustrations, cartoons, schematic figures, and equations.
2. Ensure you tightly bound every diagram/drawing as an 'image' block. The coordinate boundary must be fitted strictly to the visual boundary of the drawing itself (e.g., ymin: 42, xmin: 15, ymax: 68, xmax: 85).
3. DO NOT set the image's coordinate boundary to cover the entire page (0, 0, 100, 100) if the page has text paragraphs surrounding it. An image block should capture only the visual graphics, NOT surrounding text.
4. If a block is identified as an 'image', write a rich descriptive caption explaining what this schematic or drawing shows (e.g. "Hình vẽ minh họa phối cảnh hình nón" or "Sơ đồ thiết bị đơn giản phát hiện chữ P") inside its 'text' field.
5. All actual text paragraphs must be separated as distinct 'paragraph' blocks (or 'heading1', 'heading2' if they are titles/headers). Do NOT let paragraphs leak or overlap inside image blocks.

Classification Types:
1. 'heading1' (Main major chapter headings or large text titles)
2. 'heading2' (Section sub-headers or medium sized titles)
3. 'paragraph' (Main body paragraphs of text)
4. 'header' (Running headers or chapter tags at the very top edge of the page)
5. 'footer' (In-page footnotes or publication notes at the absolute bottom edge of the page)
6. 'page-number' (Page numbers, usually small numbers centered or on edges)
7. 'image' (Schematic graphs, outline diagrams, geometrical figures, physics/math sketches, illustration figures, or illustrations on the page)

For each block, you MUST:
- Transcribe the exact textual content meticulously. Maintain correct Vietnamese diacritics and spelling. For image blocks, provide a concise Vietnamese or English caption depending on document language.
- Estimate precise percentage-based coordinates of the box bounding bounds on a scale from 0 to 100:
  - ymin (distance from page top, 0 to 100)
  - xmin (distance from page left, 0 to 100)
  - ymax (distance from page top to block bottom, 0 to 100)
  - xmax (distance from page left to block right, 0 to 100)
- Assign a logical reading order index ('order') representing the natural flow. IMPORTANT: For multi-column layouts, read the left column completely before moving to the right column. Do NOT interleave lines between columns.
- Ensure 'order' starts from 1 and is strictly sequential for all detected blocks.
`;

    const systemInstruction = `
You are an expert vision AI, OCR specialist, and high-precision document layout analyzer.
Your task is to accurately transcribe ALL text paragraphs, headings, and page numbers, while ALSO meticulously detecting all non-text graphics, diagrams, line arts, illustrations, equations, and images.

IMPORTANT DIRECTIONS:
1. Extract EVERY single paragraph of text flawlessly. Do NOT skip any text content on the page. Ensure perfect spelling and diacritics.
2. Identify and tightly bound every drawing, diagram, schematic, or perspective figure as an 'image' block. 
3. Do NOT merge nearby text paragraphs or titles inside the 'image' block coordinates. The 'image' box must strictly surround only the drawing/graphic itself.
4. For every 'image' block, look at the visual drawing and write an accurate description in ${language === "vi" ? "Vietnamese" : "English"} detailing what the drawing represents in its 'text' field.
5. Identify headings, paragraphs, headers, footers, and page numbers as their respective types, leaving zero overlap with 'image' bounds.
`;

    const textPart = { text: promptText };

    console.log(`[OCR] Calling Gemini with gemini-3.5-flash...`);
    
    const response = await withRetry(() => ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [{ role: "user", parts: [imagePart, textPart] }],
      config: {
        systemInstruction: systemInstruction,
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            blocks: {
              type: Type.ARRAY,
              description: "Array of detected textual content blocks and graphical image bounding boxes",
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING, description: "Extracted and corrected content or figure descriptive caption" },
                  type: { 
                    type: Type.STRING, 
                    description: "Block type: heading1, heading2, paragraph, header, footer, page-number, or image" 
                  },
                  box: {
                    type: Type.OBJECT,
                    properties: {
                      ymin: { type: Type.NUMBER, description: "Top coordinate 0-100" },
                      xmin: { type: Type.NUMBER, description: "Left coordinate 0-100" },
                      ymax: { type: Type.NUMBER, description: "Bottom coordinate 0-100" },
                      xmax: { type: Type.NUMBER, description: "Right coordinate 0-100" }
                    },
                    required: ["ymin", "xmin", "ymax", "xmax"]
                  },
                  order: { type: Type.INTEGER, description: "Suggested reading order, starting from 1" }
                },
                required: ["text", "type", "box", "order"]
              }
            },
            rawText: { 
              type: Type.STRING, 
              description: "Complete full page transcription formatted nicely" 
            }
          },
          required: ["blocks", "rawText"]
        }
      }
    }));

    // In @google/genai v2.4.0, response.text is a getter that pulls from candidates[0].content.parts[0].text
    // but we can be safer by checking candidates directly if text is missing
    let responseText = "";
    try {
      // @ts-ignore - The SDK type definitions might vary between environments/versions
      responseText = response.text || response.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    } catch (e) {
      console.warn("[OCR] Error accessing response text, attempting manual extraction", e);
      responseText = (response as any).candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    }
    
    console.log(`[OCR] Gemini responded. Length: ${responseText.length}`);
    
    let cleanedText = responseText.trim();
    if (cleanedText.startsWith("```")) {
      cleanedText = cleanedText
        .replace(/^```(?:json)?\n?/i, "")
        .replace(/\n?```$/, "")
        .trim();
    }
    
    const ocrResult = JSON.parse(cleanedText);
    res.json(ocrResult);

  } catch (error: any) {
    console.error("Gemini OCR Server Error (Detailed):", error);
    const errorMessage = error.toString() || error.message || "";
    // More inclusive check for quota/rate limit errors
    const isQuota = 
      errorMessage.includes("429") || 
      errorMessage.includes("quota") || 
      errorMessage.includes("RESOURCE_EXHAUSTED") ||
      errorMessage.includes("limit") ||
      errorMessage.includes("rate");
    
    res.status(isQuota ? 429 : 500).json({ 
      error: isQuota 
        ? "Tài khoản Gemini hiện đang hết hạn ngạch (Quota Exceeded). Vui lòng đợi vài phút hoặc kiểm tra lại giới hạn ngày."
        : "Không thể xử lý OCR. Có lỗi xảy ra trong quá trình nhận dạng.", 
      details: error.message 
    });
  }
});

// Configure Vite middleware or production serving
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    console.log("Setting up development server with Vite middleware...");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log("Serving production files from dist/...");
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[EBOOK-OCR] Backend running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
