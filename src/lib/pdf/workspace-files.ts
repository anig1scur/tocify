import {writable} from 'svelte/store';

type Tool = 'toc' | 'ocr';

export const workspacePdfFiles = writable<{toc: File | null; ocr: File | null}>({
  toc: null,
  ocr: null,
});

let handed: {tool: Tool; file: File} | null = null;

/** Leaves a file chosen on another page for a tool to open as new, in place of whatever it had open. */
export function handPdfTo(tool: Tool, file: File) {
  handed = {tool, file};
}

export function takeHandedPdf(tool: Tool) {
  if (handed?.tool !== tool) return null;
  const {file} = handed;
  handed = null;
  return file;
}
