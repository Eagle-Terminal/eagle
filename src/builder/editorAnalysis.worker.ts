import { analyzeDocument, type EditorDocument } from './editorAnalysis.ts';

self.onmessage = async ({ data }: MessageEvent<EditorDocument>) => {
  try {
    self.postMessage(await analyzeDocument(data));
  } catch {
    // The client must distinguish an incomplete check from a clean revision.
    self.postMessage(null);
  }
};
