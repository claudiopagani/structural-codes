import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { TableAsset } from "./corpusData";

const tablesAllowedToFit = new Set([
  "2.4.I", "2.4.II", "C2.4.I", "2.6.I",
  "3.1.II", "C.3.2.II", "3.2.IV", "3.3.I", "3.3.II",
  "C3.3.IV", "C3.3.VII", "C3.3.VIII", "C3.3.XI", "C3.3.XII", "C3.3.XVIII",
  "4.1.IV", "4.2.I", "4.2.II", "4.2.III", "4.2.IV", "4.2.V", "4.2.VIII",
  "C4.2.II", "4.2.IX (a)", "C4.2.VI", "C4.2.VIII", "C4.2.IX",
  "4.2.XVI", "4.2.XVII", "4.2.XVIII", "4.3.I", "4.4.IV", "4.4.V", "4.5.III",
  "5.1.IV", "5.1.V", "5.1.VI", "5.1.VIII",
  "5.2.II.b", "5.2.III", "5.2.IV", "5.2.V", "5.2.VI", "5.2.VII",
  "6.2.I", "6.2.II", "6.4.II", "6.4.III", "6.4.IV", "6.4.V", "6.6.III",
  "7.2.I", "7.3.I", "7.3.III", "7.8.II",
  "C8.5.I", "C8.5.II", "C8.5.IV", "C8.7.6.3.I", "C8.7.6.3.II",
  "C11.2.6.I", "11.2.Va", "11.2.VI", "11.2.VII", "11.3.VIII", "11.3.X",
  "11.3.XII", "11.3.XIII.b", "11.3.XIV", "C11.3.4.11.2.I", "11.7.I",
  "11.9.I", "11.9.III", "11.9.IV", "11.10.II", "11.10.V", "11.10.VI", "11.10.VII",
]);

const fitClass = "table-scroll-fit";
const autoFitClass = "table-scroll-fit-auto";

function fitsInWidth(container: HTMLDivElement, width: number) {
  // The table may fit even when a formula or a cell with a fixed width does not.
  return container.scrollWidth <= width && Array.from(container.querySelectorAll("th, td"))
    .every((cell) => cell.scrollWidth <= cell.clientWidth + 1);
}

export function TableScroll({ table, compactTable, children }: {
  table: TableAsset;
  compactTable: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const scroll = ref.current;
    if (!scroll || !table.officialNumber || !tablesAllowedToFit.has(table.officialNumber)) return;

    let previousWidth = 0;
    const refit = () => {
      scroll.classList.remove(fitClass, autoFitClass);
      const width = scroll.clientWidth;
      previousWidth = width;
      if (width === 0 || scroll.scrollWidth <= width) return;

      scroll.classList.add(fitClass);
      if (fitsInWidth(scroll, width)) return;

      const mainTable = scroll.querySelector("table");
      if (mainTable && scroll.ownerDocument.defaultView?.getComputedStyle(mainTable).tableLayout === "fixed") {
        scroll.classList.add(autoFitClass);
        if (fitsInWidth(scroll, width)) return;
      }
      scroll.classList.remove(fitClass, autoFitClass);
    };

    refit();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (scroll.clientWidth !== previousWidth) refit();
    });
    observer?.observe(scroll);
    scroll.ownerDocument.fonts?.addEventListener("loadingdone", refit);
    scroll.addEventListener("load", refit, true);
    return () => {
      observer?.disconnect();
      scroll.ownerDocument.fonts?.removeEventListener("loadingdone", refit);
      scroll.removeEventListener("load", refit, true);
      scroll.classList.remove(fitClass, autoFitClass);
    };
  }, [table]);

  return <div ref={ref} className={`table-scroll ${compactTable ? "table-scroll-compact" : ""}`}>{children}</div>;
}
