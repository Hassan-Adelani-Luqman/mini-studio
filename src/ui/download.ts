/** Saves text as a file through a temporary object URL. */
export function downloadText(filename: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Browsers read the blob asynchronously; revoking too soon can leave an empty download.
  window.setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

/** Reads a user-picked file as text. */
export function readFileText(file: File): Promise<string> {
  return file.text();
}
