const messages = {
  FILE_PATH_INVALID: "Use a local absolute path or file URI, without links or traversal.",
  FILE_NOT_FOUND: "File unavailable or moved. Select the original file.",
  FILE_ACCESS_DENIED: "Local access denied. Check permissions or select the file.",
  FILE_TYPE_UNSUPPORTED: "Use XLSX, CSV or TSV for data, ChiPlot JSON for drawings.",
  FILE_REFERENCE_EXPIRED: "File reference expired. Select the file again.",
  FILE_CHANGED: "File changed. Confirm the new data before selecting it again.",
  FILE_PICKER_UNAVAILABLE: "Local picker unavailable. Provide an absolute path or inline table.",
  FILE_SELECTION_CANCELLED: "File operation cancelled or timed out. Do not retry automatically.",
  FILE_CONFIRMATION_REQUIRED: "Confirmation unavailable. Use a local interactive client or the default output.",
  FILE_PERMISSION_DENIED: "Permission declined. Do not request again automatically.",
  DRAWING_FILE_INVALID: "Select a valid ChiPlot drawing for this chart.",
  OUTPUT_DIRECTORY_INVALID: "Select an existing writable local directory without links.",
  OUTPUT_PATH_INVALID: "Use a safe base name or a single matching absolute outputPath.",
  OUTPUT_WRITE_FAILED: "Could not safely publish files. Check disk space and permissions.",
  OUTPUT_LOCATION_UNAVAILABLE: "Downloads unavailable. Specify an existing local outputDir.",
  TABLE_LIMIT_EXCEEDED: "Total input exceeds 4 MiB."
};
export class FileError extends Error {
  constructor(code) { super(messages[code]); this.code = code; }
}
export function fail(code) { throw new FileError(code); }
export function checkSignal(signal) {
  if (signal?.aborted) fail("FILE_SELECTION_CANCELLED");
}
