import { abidjanDateISO } from "../domain/dates";
import { toXlsx, type Cell } from "../domain/export";
import { downloadFile } from "./download";

/** Downloads `rows()` as a one-sheet Excel file named `<file>-<date>.xlsx`. The rows are built on click, not on every render. */
export function ExcelButton({ rows, sheet, file, disabled, title }: { rows: () => Cell[][]; sheet: string; file: string; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      className="ghost"
      disabled={disabled}
      title={title ?? "Exporter au format Excel"}
      onClick={() => downloadFile(`${file}-${abidjanDateISO()}.xlsx`, new Uint8Array(toXlsx(sheet, rows())), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
    >
      Excel
    </button>
  );
}
