/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type BlockType = 'header' | 'footer' | 'heading1' | 'heading2' | 'paragraph' | 'page-number' | 'noise' | 'image';

export interface BoundingBox {
  ymin: number; // 0 to 100 (percentage)
  xmin: number; // 0 to 100 (percentage)
  ymax: number; // 0 to 100 (percentage)
  xmax: number; // 0 to 100 (percentage)
}

export interface OCRBlock {
  id: string;
  text: string;
  type: BlockType;
  box: BoundingBox;
  order: number;
}

export interface DocumentPage {
  id: string;
  name: string;
  image: string; // Base64 data URL
  ocrStatus: 'idle' | 'processing' | 'completed' | 'failed';
  error?: string;
  blocks: OCRBlock[];
  rawText: string;
  width?: number;
  height?: number;
}

export interface ExportSettings {
  title: string;
  author: string;
  subject: string;
  language: 'vi' | 'en';
  format: 'pdf-searchable' | 'pdf-digital' | 'epub' | 'txt' | 'html' | 'docx';
  fontSize: number; // 10 | 12 | 14 | 16
  lineHeight: number; // 1.2 | 1.5 | 1.8
  margins: 'normal' | 'narrow' | 'wide';
}
